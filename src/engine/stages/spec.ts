/**
 * Stage 2 — write-a-prd: turn the ticket plus the accepted decision trail
 * into a PRD and persist it to the state store (no GitHub involved).
 */
import type { RunContext } from '../context.js';
import { newId, nowIso } from '../context.js';
import { prdPrompt } from '../prompts.js';

export async function specStage(ctx: RunContext): Promise<void> {
  const response = await ctx.ports.llm.complete({
    tag: 'write-a-prd',
    prompt: prdPrompt({
      ticket: ctx.ticket,
      decisions: ctx.decisions,
      repoContexts: ctx.repoContexts,
    }),
    maxTokens: ctx.config.maxLlmTokens,
  });

  ctx.spec = {
    id: newId(),
    runId: ctx.runId,
    title: `PRD: ${ctx.ticket.title}`,
    markdown: response.text.trim(),
    createdAt: nowIso(),
  };
  await ctx.ports.state.saveSpec(ctx.spec);
  ctx.log('spec', `PRD saved (${ctx.spec.markdown.length} chars)`);
}
