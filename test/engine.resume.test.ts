/**
 * Reverting the flow: a reviewer picks an unaccepted alternative at any
 * recorded decision and the engine restarts the flow from that point in a
 * new run linked to the original.
 */
import { describe, expect, it } from 'vitest';
import { buildHarness } from './harness.js';

describe('TicketFlowEngine.resumeFromDecision', () => {
  it('replays earlier decisions verbatim and applies the chosen alternative', async () => {
    const h = buildHarness();
    const first = (await h.engine.run())!;

    // Revert the backward-compatibility decision (seq 2) to its alternative.
    const target = first.decisions.find((d) => d.seq === 2)!;
    const alternative = target.options.find((o) => o.id !== target.acceptedOptionId)!;

    const second = await h.engine.resumeFromDecision({
      runId: first.runId,
      decisionId: target.id,
      optionId: alternative.id,
    });

    expect(second.status).toBe('completed');
    expect(second.runId).not.toBe(first.runId);

    // The new run is linked to the original.
    const run = await h.state.getRun(second.runId);
    expect(run?.parentRunId).toBe(first.runId);

    // Decisions before the revert point are identical and keep their original acceptance.
    for (const seq of [0, 1]) {
      const before = first.decisions.find((d) => d.seq === seq)!;
      const after = second.decisions.find((d) => d.seq === seq)!;
      expect(after.question).toBe(before.question);
      expect(after.acceptedOptionId).toBe(before.acceptedOptionId);
      expect(after.acceptedBy).toBe('auto');
    }

    // The reverted decision now carries the human-chosen alternative.
    const reverted = second.decisions.find((d) => d.seq === 2)!;
    expect(reverted.acceptedOptionId).toBe(alternative.id);
    expect(reverted.acceptedBy).toBe('human');
    // The trail still preserves all options, including the originally accepted one.
    expect(reverted.options.map((o) => o.id)).toEqual(target.options.map((o) => o.id));
  });

  it('propagates the new answer into the downstream PRD and PRs', async () => {
    const h = buildHarness();
    const first = (await h.engine.run())!;

    const target = first.decisions.find((d) => d.seq === 2)!;
    const alternative = target.options.find((o) => o.id !== target.acceptedOptionId)!;
    const second = await h.engine.resumeFromDecision({
      runId: first.runId,
      decisionId: target.id,
      optionId: alternative.id,
    });

    // The regenerated PRD is built from the new decision trail.
    expect(first.spec.markdown).toContain(target.options.find((o) => o.recommended)!.answer);
    expect(second.spec.markdown).toContain(alternative.answer);

    // Downstream outputs are re-created for the new run.
    expect(second.pullRequests).toHaveLength(2);
    expect(second.pullRequests.map((pr) => pr.id)).not.toEqual(first.pullRequests.map((pr) => pr.id));
    for (const pr of second.pullRequests) {
      expect(pr.description).toContain(alternative.answer);
    }
  });

  it('can revert the repo-selection decision itself (seq 0)', async () => {
    const h = buildHarness();
    const first = (await h.engine.run())!;

    const repoDecision = first.decisions.find((d) => d.seq === 0)!;
    const alternative = repoDecision.options.find((o) => o.id !== repoDecision.acceptedOptionId)!;
    const altRepos = (alternative.data as { repos: string[] }).repos;

    const second = await h.engine.resumeFromDecision({
      runId: first.runId,
      decisionId: repoDecision.id,
      optionId: alternative.id,
    });

    expect(second.selectedRepos.map((r) => r.name).sort()).toEqual([...altRepos].sort());
    expect(second.pullRequests).toHaveLength(altRepos.length);
  });

  it('rejects unknown runs, decisions and options', async () => {
    const h = buildHarness();
    const first = (await h.engine.run())!;
    const decision = first.decisions[0]!;

    await expect(
      h.engine.resumeFromDecision({ runId: 'nope', decisionId: decision.id, optionId: 'x' }),
    ).rejects.toThrow('Run not found');
    await expect(
      h.engine.resumeFromDecision({ runId: first.runId, decisionId: 'nope', optionId: 'x' }),
    ).rejects.toThrow('Decision not found');
    await expect(
      h.engine.resumeFromDecision({ runId: first.runId, decisionId: decision.id, optionId: 'nope' }),
    ).rejects.toThrow("no option 'nope'");
  });
});
