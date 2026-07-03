/**
 * Stage 6 — push each branch and open one PR per touched repo, with the
 * enrichment content baked into the PR description.
 */
import type { ChangeSet, Enrichment } from '../../domain/types.js';
import type { RunContext } from '../context.js';
import { newId, nowIso } from '../context.js';

export async function prStage(ctx: RunContext): Promise<void> {
  const reviewers = resolveReviewers(ctx);

  for (const changeSet of ctx.changeSets.values()) {
    const ws = ctx.workspaces.get(changeSet.repoName)!;
    await ws.push();

    const enrichment = ctx.enrichments.get(changeSet.repoName);
    const pr = await ctx.ports.repos.createPullRequest({
      repo: ws.repo,
      branch: changeSet.branch,
      baseBranch: changeSet.baseBranch,
      title: `[${ctx.ticket.id}] ${ctx.ticket.title}`,
      description: buildPrDescription(ctx, changeSet, enrichment),
      reviewers,
    });
    ctx.pullRequests.push(pr);
    await ctx.ports.state.saveArtifact({
      id: newId(),
      runId: ctx.runId,
      kind: 'pull-request',
      name: changeSet.repoName,
      data: pr,
      createdAt: nowIso(),
    });
  }
  ctx.log('pr', `Opened ${ctx.pullRequests.length} pull request(s)`);
}

export function resolveReviewers(ctx: RunContext): string[] {
  return ctx.ticket.reviewers.length > 0 ? ctx.ticket.reviewers : ctx.config.defaultReviewers;
}

function buildPrDescription(
  ctx: RunContext,
  changeSet: ChangeSet,
  enrichment: Enrichment | undefined,
): string {
  const lines: string[] = [];
  lines.push(`Resolves ticket **${ctx.ticket.id}** — ${ctx.ticket.title}`, '');

  if (enrichment) {
    lines.push('## Summary of changes', enrichment.summary, '');
    lines.push('## Decision trail');
    lines.push(
      'Each decision was auto-accepted from the recommended answer; alternatives are kept so the flow can be reverted to any decision point.',
    );
    for (const d of enrichment.decisionList) {
      lines.push(`- **${d.question}** → ${d.accepted}`);
      if (d.alternatives.length > 0) {
        lines.push(`  - alternatives: ${d.alternatives.join(' | ')}`);
      }
    }
    lines.push('');
    if (enrichment.aiSuggestions.length > 0) {
      lines.push('## AI suggestions for reviewers');
      for (const s of enrichment.aiSuggestions) lines.push(`- ${s}`);
      lines.push('');
    }
    lines.push('## Change graph', '```mermaid', enrichment.graphView, '```', '');
    lines.push(
      '## Video walkthrough',
      `Narrated walkthrough (${enrichment.video.durationSeconds}s): ${enrichment.video.url}`,
      '',
    );
  }

  lines.push('## Tasks in this PR');
  for (const task of ctx.tasks.filter((t) => t.repoNames.includes(changeSet.repoName))) {
    const marker = task.status === 'done' ? 'x' : ' ';
    lines.push(`- [${marker}] ${task.seq}. ${task.title} (${task.type})`);
  }
  lines.push('');

  lines.push('## Testing');
  lines.push(
    changeSet.testStrategy === 'tdd'
      ? `TDD red→green loop executed locally (${changeSet.testRuns.length} test runs).`
      : 'Unit tests included; execution deferred to CI (no local toolchain for this language).',
  );
  if (changeSet.notes.length > 0) {
    lines.push('', '## Notes');
    for (const note of changeSet.notes) lines.push(`- ${note}`);
  }
  return lines.join('\n');
}
