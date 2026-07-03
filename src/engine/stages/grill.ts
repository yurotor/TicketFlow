/**
 * Stage 1 — grill-me: analyze the ticket against the repos, resolve every
 * design question, auto-accept the recommended answer of each, and persist
 * the full decision trail (accepted + alternatives) so reviewers can revert
 * the flow to any decision point.
 */
import type { DecisionOption, DecisionRecord, RepoRef } from '../../domain/types.js';
import { completeJson } from '../../ports/llm.js';
import type { RunContext } from '../context.js';
import { newId, nowIso } from '../context.js';
import { grillPrompt, selectReposPrompt, type RepoContext } from '../prompts.js';

interface SelectReposResponse {
  question: string;
  options: {
    id: string;
    answer: string;
    reasoning: string;
    recommended: boolean;
    repos: string[];
  }[];
}

interface GrillResponse {
  questions: {
    question: string;
    options: { id: string; answer: string; reasoning: string; recommended: boolean }[];
  }[];
}

export async function grillStage(ctx: RunContext): Promise<void> {
  const { ports, config, ticket } = ctx;

  const kbAvailable =
    config.useKnowledgeBase && ports.kb ? await ports.kb.isAvailable() : false;
  const kbOverview = kbAvailable ? await ports.kb!.systemOverview() : null;
  const serviceMap = kbAvailable ? await ports.kb!.serviceMap() : null;

  // --- Decision seq 0: which repos are impacted -----------------------------
  const candidates = await ports.repos.listRepos();
  const repoDecision = await resolveRepoSelection(ctx, candidates, kbOverview, serviceMap);
  ctx.decisions.push(repoDecision);
  await ports.state.saveDecision(repoDecision);

  const accepted = repoDecision.options.find((o) => o.id === repoDecision.acceptedOptionId);
  const repoNames = (accepted?.data as { repos?: string[] } | undefined)?.repos ?? [];
  ctx.selectedRepos = candidates.filter((r) => repoNames.includes(r.name));
  if (ctx.selectedRepos.length === 0) {
    throw new Error(`Repo selection produced no known repos (got: ${repoNames.join(', ') || 'none'})`);
  }
  ctx.log('grill', `Selected repos: ${ctx.selectedRepos.map((r) => r.name).join(', ')}`);

  // --- Clone/update working copies and build repo context -------------------
  for (const repo of ctx.selectedRepos) {
    const ws = await ports.repos.cloneOrUpdate(repo);
    ctx.workspaces.set(repo.name, ws);
    ctx.repoContexts.push(await buildRepoContext(ctx, repo));
  }

  // --- Grilling questions (seq 1..n) ----------------------------------------
  const response = await completeJson<GrillResponse>(ports.llm, {
    tag: 'grill-me',
    prompt: grillPrompt({
      ticket,
      repoContexts: ctx.repoContexts,
      priorDecisions: ctx.decisions,
      maxQuestions: config.maxGrillQuestions,
    }),
    maxTokens: config.maxLlmTokens,
  });

  const questions = response.questions.slice(0, config.maxGrillQuestions);
  for (let i = 0; i < questions.length; i++) {
    const seq = i + 1;
    const decision = buildDecision(ctx, seq, questions[i]!.question, questions[i]!.options);
    ctx.decisions.push(decision);
    await ports.state.saveDecision(decision);
  }
  ctx.log('grill', `Resolved ${ctx.decisions.length} decisions (repo selection + ${questions.length} questions)`);
}

async function resolveRepoSelection(
  ctx: RunContext,
  candidates: RepoRef[],
  kbOverview: string | null,
  serviceMap: unknown,
): Promise<DecisionRecord> {
  const pinned = ctx.pinned.get(0);
  if (pinned) {
    return pinnedToRecord(ctx, pinned);
  }
  const response = await completeJson<SelectReposResponse>(ctx.ports.llm, {
    tag: 'select-repos',
    prompt: selectReposPrompt({
      ticket: ctx.ticket,
      candidates,
      kbOverview: kbOverview ?? undefined,
      serviceMap: serviceMap ?? undefined,
    }),
    maxTokens: ctx.config.maxLlmTokens,
  });
  const options: DecisionOption[] = response.options.map((o) => ({
    id: o.id,
    answer: o.answer,
    reasoning: o.reasoning,
    recommended: o.recommended,
    data: { repos: o.repos },
  }));
  return acceptRecommended(ctx, 0, response.question, options);
}

function buildDecision(
  ctx: RunContext,
  seq: number,
  question: string,
  options: DecisionOption[],
): DecisionRecord {
  const pinned = ctx.pinned.get(seq);
  if (pinned) {
    return pinnedToRecord(ctx, pinned);
  }
  return acceptRecommended(ctx, seq, question, options);
}

function acceptRecommended(
  ctx: RunContext,
  seq: number,
  question: string,
  options: DecisionOption[],
): DecisionRecord {
  const recommended = options.find((o) => o.recommended) ?? options[0];
  if (!recommended) {
    throw new Error(`Grill question ${seq} has no options: ${question}`);
  }
  return {
    id: newId(),
    runId: ctx.runId,
    seq,
    question,
    options,
    acceptedOptionId: recommended.id,
    acceptedBy: 'auto',
    createdAt: nowIso(),
  };
}

function pinnedToRecord(ctx: RunContext, pinned: import('../../domain/types.js').PinnedDecision): DecisionRecord {
  return {
    id: newId(),
    runId: ctx.runId,
    seq: pinned.seq,
    question: pinned.question,
    options: pinned.options,
    acceptedOptionId: pinned.acceptedOptionId,
    acceptedBy: pinned.acceptedBy,
    createdAt: nowIso(),
  };
}

async function buildRepoContext(ctx: RunContext, repo: RepoRef): Promise<RepoContext> {
  const ws = ctx.workspaces.get(repo.name)!;
  const allFiles = await ws.listFiles();
  const files = allFiles.slice(0, ctx.config.maxContextFilesPerRepo);
  const excerpts = [];
  for (const path of files.slice(0, 5)) {
    const content = await ws.readFile(path);
    excerpts.push({ path, content: content.split('\n').slice(0, 40).join('\n') });
  }
  const kbSummary =
    ctx.config.useKnowledgeBase && ctx.ports.kb
      ? (await ctx.ports.kb.repoSummary(repo.name)) ?? undefined
      : undefined;
  return { repo, files, excerpts, kbSummary };
}
