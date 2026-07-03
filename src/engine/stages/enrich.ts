/**
 * Stage 5 — enrich each upcoming PR for reviewers: decision list, AI
 * suggestions, graph view, reasoned summary and a narrated video. The real
 * enrichment service exists outside this engine; here it sits behind
 * EnrichmentPort (mocked in tests).
 */
import type { RunContext } from '../context.js';
import { newId, nowIso } from '../context.js';

export async function enrichStage(ctx: RunContext): Promise<void> {
  if (!ctx.spec) throw new Error('enrich stage requires a spec');

  for (const changeSet of ctx.changeSets.values()) {
    const enrichment = await ctx.ports.enrichment.enrich({
      ticket: ctx.ticket,
      spec: ctx.spec,
      decisions: ctx.decisions,
      tasks: ctx.tasks,
      changeSet,
    });
    ctx.enrichments.set(changeSet.repoName, enrichment);
    await ctx.ports.state.saveArtifact({
      id: newId(),
      runId: ctx.runId,
      kind: 'enrichment',
      name: changeSet.repoName,
      data: enrichment,
      createdAt: nowIso(),
    });
  }
  ctx.log('enrich', `Enriched ${ctx.enrichments.size} changesets`);
}
