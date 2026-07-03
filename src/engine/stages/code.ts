/**
 * Stage 4 — write the code. For each task (in dependency order) and each repo
 * it touches:
 *   - if the toolchain supports the repo's language, run a real TDD
 *     red→green loop (tdd skill): write one failing test, run it, write the
 *     minimal implementation, re-run until green (bounded by maxTddAttempts);
 *   - otherwise write the implementation plus unit tests in one pass and
 *     let CI run them ('ci-only').
 * All changes accumulate into one ChangeSet (→ one PR) per touched repo.
 */
import type { ChangeSet, TaskItem } from '../../domain/types.js';
import { completeJson } from '../../ports/llm.js';
import type { Workspace } from '../../ports/repos.js';
import type { RunContext } from '../context.js';
import { newId, nowIso } from '../context.js';
import {
  tddFixPrompt,
  tddImplementPrompt,
  tddWriteTestPrompt,
  writeCodePrompt,
  type CodeGenContext,
} from '../prompts.js';

interface CodeGenResponse {
  files: { path: string; content: string; action?: 'create' | 'update' | 'delete' }[];
  notes?: string[];
}

export async function codeStage(ctx: RunContext): Promise<void> {
  const branch = `${ctx.config.branchPrefix}${sanitizeRef(ctx.ticket.id)}`;

  for (const task of orderTasks(ctx.tasks)) {
    await ctx.ports.state.updateTaskStatus(task.id, 'in-progress');
    task.status = 'in-progress';
    let taskOk = true;

    for (const repoName of task.repoNames) {
      const ws = ctx.workspaces.get(repoName);
      if (!ws) throw new Error(`No workspace for repo '${repoName}' (task ${task.seq})`);
      const changeSet = await ensureChangeSet(ctx, ws, branch);
      const ok =
        changeSet.testStrategy === 'tdd'
          ? await tddLoop(ctx, task, ws, changeSet)
          : await writeWithCiTests(ctx, task, ws, changeSet);
      taskOk = taskOk && ok;

      const message = `[${ctx.ticket.id}] ${task.title}`;
      await ws.commit(message);
      changeSet.commits.push({ message });
    }

    const status = taskOk ? 'done' : 'needs-attention';
    await ctx.ports.state.updateTaskStatus(task.id, status);
    task.status = status;
  }

  for (const changeSet of ctx.changeSets.values()) {
    await ctx.ports.state.saveArtifact({
      id: newId(),
      runId: ctx.runId,
      kind: 'changeset',
      name: changeSet.repoName,
      data: changeSet,
      createdAt: nowIso(),
    });
  }
  ctx.log('code', `Wrote code for ${ctx.tasks.length} tasks across ${ctx.changeSets.size} repos`);
}

/** Dependency order: seq order with a check that blockers come first. */
function orderTasks(tasks: TaskItem[]): TaskItem[] {
  const sorted = [...tasks].sort((a, b) => a.seq - b.seq);
  for (const task of sorted) {
    for (const dep of task.blockedBy) {
      if (dep >= task.seq) {
        throw new Error(`Task ${task.seq} is blocked by a later task ${dep}`);
      }
    }
  }
  return sorted;
}

async function ensureChangeSet(ctx: RunContext, ws: Workspace, branch: string): Promise<ChangeSet> {
  const existing = ctx.changeSets.get(ws.repo.name);
  if (existing) return existing;

  await ws.createBranch(branch);
  const language = await ws.detectLanguage();
  const supported = await ctx.ports.toolchain.supports(language);
  const changeSet: ChangeSet = {
    repoName: ws.repo.name,
    branch,
    baseBranch: ws.repo.defaultBranch || ctx.config.baseBranch,
    changes: [],
    commits: [],
    testStrategy: supported ? 'tdd' : 'ci-only',
    testRuns: [],
    notes: supported
      ? []
      : [`No local toolchain for '${language}': unit tests were written but will be executed by CI.`],
  };
  ctx.changeSets.set(ws.repo.name, changeSet);
  return changeSet;
}

async function codeGenContext(ctx: RunContext, task: TaskItem, ws: Workspace): Promise<CodeGenContext> {
  const files = await ws.listFiles();
  const sample = files.slice(0, ctx.config.maxContextFilesPerRepo);
  const excerpts = [];
  for (const path of sample.slice(0, 5)) {
    const content = await ws.readFile(path);
    excerpts.push({ path, content: content.split('\n').slice(0, 40).join('\n') });
  }
  return {
    ticket: ctx.ticket,
    task,
    repo: ws.repo,
    language: await ws.detectLanguage(),
    files: sample,
    excerpts,
    decisions: ctx.decisions,
  };
}

async function applyFiles(
  ws: Workspace,
  changeSet: ChangeSet,
  files: CodeGenResponse['files'],
): Promise<void> {
  const existing = new Set(await ws.listFiles());
  for (const file of files) {
    if (file.action === 'delete') {
      await ws.deleteFile(file.path);
      changeSet.changes.push({ path: file.path, action: 'delete' });
      continue;
    }
    const action = existing.has(file.path) ? 'update' : 'create';
    await ws.writeFile(file.path, file.content);
    changeSet.changes.push({ path: file.path, action, content: file.content });
  }
}

/** Red→green loop. Returns true when tests ended green. */
async function tddLoop(
  ctx: RunContext,
  task: TaskItem,
  ws: Workspace,
  changeSet: ChangeSet,
): Promise<boolean> {
  const { llm } = ctx.ports;
  const gen = await codeGenContext(ctx, task, ws);

  // RED: write one failing test and prove it fails.
  const testGen = await completeJson<CodeGenResponse>(llm, {
    tag: 'tdd-write-test',
    prompt: tddWriteTestPrompt(gen),
    maxTokens: ctx.config.maxLlmTokens,
  });
  await applyFiles(ws, changeSet, testGen.files);
  const red = await ctx.ports.toolchain.runTests(ws);
  changeSet.testRuns.push({ attempt: 0, phase: 'red', passed: red.passed, output: red.output });
  if (red.passed) {
    changeSet.notes.push(`Task ${task.seq}: new test passed before implementation (behavior may already exist).`);
  }

  // GREEN: implement minimally, retry with failure feedback up to maxTddAttempts.
  let lastOutput = red.output;
  for (let attempt = 1; attempt <= ctx.config.maxTddAttempts; attempt++) {
    const genNow = await codeGenContext(ctx, task, ws);
    const impl = await completeJson<CodeGenResponse>(llm, {
      tag: attempt === 1 ? 'tdd-implement' : 'tdd-fix',
      prompt:
        attempt === 1
          ? tddImplementPrompt(genNow)
          : tddFixPrompt({ ...genNow, failureOutput: lastOutput }),
      maxTokens: ctx.config.maxLlmTokens,
    });
    await applyFiles(ws, changeSet, impl.files);
    if (impl.notes) changeSet.notes.push(...impl.notes);

    const result = await ctx.ports.toolchain.runTests(ws);
    changeSet.testRuns.push({ attempt, phase: 'green', passed: result.passed, output: result.output });
    if (result.passed) return true;
    lastOutput = result.output;
  }

  changeSet.notes.push(
    `Task ${task.seq} ('${task.title}'): tests still failing after ${ctx.config.maxTddAttempts} attempts — needs human attention.`,
  );
  return false;
}

/** No local toolchain: implementation + unit tests in one pass, CI verifies. */
async function writeWithCiTests(
  ctx: RunContext,
  task: TaskItem,
  ws: Workspace,
  changeSet: ChangeSet,
): Promise<boolean> {
  const gen = await codeGenContext(ctx, task, ws);
  const result = await completeJson<CodeGenResponse>(ctx.ports.llm, {
    tag: 'write-code',
    prompt: writeCodePrompt(gen),
    maxTokens: ctx.config.maxLlmTokens,
  });
  await applyFiles(ws, changeSet, result.files);
  if (result.notes) changeSet.notes.push(...result.notes);
  return true;
}

function sanitizeRef(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, '-');
}
