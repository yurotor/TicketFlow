/**
 * Stage 7 — email the reviewers a digest of the PRs.
 */
import type { EmailMessage } from '../../domain/types.js';
import type { RunContext } from '../context.js';
import { newId, nowIso } from '../context.js';
import { resolveReviewers } from './pr.js';

export async function notifyStage(ctx: RunContext): Promise<EmailMessage> {
  const to = resolveReviewers(ctx);
  const lines: string[] = [
    `TicketFlow finished processing ticket ${ctx.ticket.id} — "${ctx.ticket.title}".`,
    '',
    `Pull request${ctx.pullRequests.length === 1 ? '' : 's'} ready for review:`,
  ];
  for (const pr of ctx.pullRequests) {
    lines.push(`- [${pr.repoName}] ${pr.title}: ${pr.url}`);
    const video = ctx.enrichments.get(pr.repoName)?.video;
    if (video) lines.push(`  Video walkthrough: ${video.url}`);
  }
  lines.push(
    '',
    `Decisions were auto-accepted (${ctx.decisions.length} recorded, alternatives preserved).`,
    'You can revert the flow to any decision point and rerun it with a different answer.',
  );

  const email: EmailMessage = {
    from: ctx.config.emailFrom,
    to,
    subject: `[TicketFlow] ${ctx.ticket.id}: ${ctx.pullRequests.length} PR(s) ready for review`,
    body: lines.join('\n'),
  };
  await ctx.ports.email.send(email);
  await ctx.ports.state.saveArtifact({
    id: newId(),
    runId: ctx.runId,
    kind: 'email',
    name: 'reviewer-notification',
    data: email,
    createdAt: nowIso(),
  });
  ctx.log('notify', `Emailed ${to.join(', ') || '(no reviewers configured)'}`);
  return email;
}
