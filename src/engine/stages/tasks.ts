/**
 * Stage 3 — prd-to-issues: break the PRD into tracer-bullet vertical slices
 * and persist them as tasks in the state store (no GitHub involved).
 */
import type { TaskItem } from '../../domain/types.js';
import { completeJson } from '../../ports/llm.js';
import type { RunContext } from '../context.js';
import { newId } from '../context.js';
import { tasksPrompt } from '../prompts.js';

interface TasksResponse {
  tasks: {
    title: string;
    description: string;
    type?: 'AFK' | 'HITL';
    blockedBy?: number[];
    acceptanceCriteria?: string[];
    userStories?: number[];
    repoNames?: string[];
  }[];
}

export async function tasksStage(ctx: RunContext): Promise<void> {
  if (!ctx.spec) throw new Error('tasks stage requires a spec');

  const response = await completeJson<TasksResponse>(ctx.ports.llm, {
    tag: 'prd-to-issues',
    prompt: tasksPrompt({
      ticket: ctx.ticket,
      spec: ctx.spec,
      selectedRepos: ctx.selectedRepos,
    }),
    maxTokens: ctx.config.maxLlmTokens,
  });
  if (response.tasks.length === 0) {
    throw new Error('PRD breakdown produced no tasks');
  }

  const selectedNames = new Set(ctx.selectedRepos.map((r) => r.name));
  const fallbackRepo = ctx.selectedRepos[0]!.name;

  ctx.tasks = response.tasks.map((t, i): TaskItem => {
    const seq = i + 1;
    const repoNames = (t.repoNames ?? []).filter((name) => selectedNames.has(name));
    return {
      id: newId(),
      runId: ctx.runId,
      seq,
      title: t.title,
      description: t.description,
      type: t.type ?? 'AFK',
      blockedBy: (t.blockedBy ?? []).filter((b) => b >= 1 && b < seq),
      acceptanceCriteria: t.acceptanceCriteria ?? [],
      userStories: t.userStories ?? [],
      repoNames: repoNames.length > 0 ? repoNames : [fallbackRepo],
      status: 'pending',
    };
  });

  await ctx.ports.state.saveTasks(ctx.tasks);
  ctx.log('tasks', `PRD broken into ${ctx.tasks.length} vertical slices`);
}
