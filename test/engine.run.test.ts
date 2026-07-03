/** End-to-end behavior of a full engine run over the mocked world. */
import { describe, expect, it } from 'vitest';
import { fakeTicket } from '../src/index.js';
import { buildHarness } from './harness.js';

describe('TicketFlowEngine.run — happy path', () => {
  it('takes a ticket to reviewer-ready PRs end-to-end', async () => {
    const h = buildHarness();
    const result = (await h.engine.run())!;

    expect(result.status).toBe('completed');
    expect(result.ticket.id).toBe('PAY-1234');

    // Repo selection: only the repos implied by the ticket, not the unrelated one.
    expect(result.selectedRepos.map((r) => r.name).sort()).toEqual(['billing-worker', 'payments-api']);

    // One PR per touched repo.
    expect(result.pullRequests).toHaveLength(2);
    expect(new Set(result.pullRequests.map((pr) => pr.repoName))).toEqual(
      new Set(['billing-worker', 'payments-api']),
    );
    expect(h.host.createdPullRequests).toHaveLength(2);
  });

  it('records the full decision trail with auto-accepted recommendations and preserved alternatives', async () => {
    const h = buildHarness();
    const result = (await h.engine.run())!;

    // seq 0 = repo selection, then the grilling questions.
    expect(result.decisions.length).toBeGreaterThanOrEqual(2);
    expect(result.decisions[0]!.seq).toBe(0);

    for (const decision of result.decisions) {
      expect(decision.acceptedBy).toBe('auto');
      expect(decision.options.length).toBeGreaterThanOrEqual(2);
      const accepted = decision.options.find((o) => o.id === decision.acceptedOptionId);
      expect(accepted?.recommended).toBe(true);
      // Unaccepted alternatives remain on record.
      expect(decision.options.some((o) => o.id !== decision.acceptedOptionId)).toBe(true);
    }

    // Trail is persisted, ordered by seq.
    const stored = await h.state.listDecisions(result.runId);
    expect(stored.map((d) => d.seq)).toEqual(result.decisions.map((d) => d.seq));
  });

  it('writes a PRD spec and a task breakdown to the state store (no GitHub)', async () => {
    const h = buildHarness();
    const result = (await h.engine.run())!;

    const spec = await h.state.getSpec(result.runId);
    expect(spec).not.toBeNull();
    for (const heading of [
      '## Problem Statement',
      '## Solution',
      '## User Stories',
      '## Implementation Decisions',
      '## Testing Decisions',
      '## Out of Scope',
    ]) {
      expect(spec!.markdown).toContain(heading);
    }

    const tasks = await h.state.listTasks(result.runId);
    expect(tasks.length).toBeGreaterThanOrEqual(2);
    expect(tasks.every((t) => t.status === 'done')).toBe(true);
    // Dependency ordering: blockers reference earlier slices only.
    for (const task of tasks) {
      for (const dep of task.blockedBy) expect(dep).toBeLessThan(task.seq);
    }
  });

  it('runs a real TDD red→green loop where tooling exists and falls back to CI-only elsewhere', async () => {
    const h = buildHarness();
    const result = (await h.engine.run())!;

    const tddSet = result.changeSets.find((c) => c.repoName === 'payments-api')!;
    expect(tddSet.testStrategy).toBe('tdd');
    expect(tddSet.testRuns[0]).toMatchObject({ phase: 'red', passed: false });
    expect(tddSet.testRuns.at(-1)).toMatchObject({ phase: 'green', passed: true });

    const ciSet = result.changeSets.find((c) => c.repoName === 'billing-worker')!;
    expect(ciSet.testStrategy).toBe('ci-only');
    expect(ciSet.testRuns).toHaveLength(0);
    // Unit tests are still written even without a local toolchain.
    expect(ciSet.changes.some((c) => c.path.includes('test'))).toBe(true);
    expect(ciSet.notes.join('\n')).toMatch(/CI/);
  });

  it('commits to a ticket branch and pushes it before opening the PR', async () => {
    const h = buildHarness();
    await h.engine.run();

    for (const name of ['payments-api', 'billing-worker']) {
      const ws = h.host.workspaces.get(name)!;
      expect(ws.branch).toBe('ticketflow/PAY-1234');
      expect(ws.pushed).toBe(true);
      expect(ws.commits.length).toBeGreaterThanOrEqual(1);
      expect(ws.commits[0]!.message).toContain('[PAY-1234]');
    }
  });

  it('embeds the enrichment (summary, decisions, graph, video) into each PR description', async () => {
    const h = buildHarness();
    const result = (await h.engine.run())!;

    expect(result.enrichments).toHaveLength(2);
    for (const pr of result.pullRequests) {
      expect(pr.description).toContain('## Summary of changes');
      expect(pr.description).toContain('## Decision trail');
      expect(pr.description).toContain('alternatives:');
      expect(pr.description).toContain('mermaid');
      expect(pr.description).toContain('## Video walkthrough');
      expect(pr.reviewers).toEqual(['alice@example.com', 'bob@example.com']);
    }
  });

  it('emails the reviewers a digest with every PR link', async () => {
    const h = buildHarness();
    const result = (await h.engine.run())!;

    expect(h.email.sent).toHaveLength(1);
    const mail = h.email.sent[0]!;
    expect(mail.to).toEqual(['alice@example.com', 'bob@example.com']);
    expect(mail.subject).toContain('PAY-1234');
    for (const pr of result.pullRequests) {
      expect(mail.body).toContain(pr.url);
    }
    expect(result.email).toEqual(mail);
  });

  it('persists changesets, enrichments, PRs and the email as queryable artifacts', async () => {
    const h = buildHarness();
    const result = (await h.engine.run())!;

    expect(await h.state.listArtifacts(result.runId, 'changeset')).toHaveLength(2);
    expect(await h.state.listArtifacts(result.runId, 'enrichment')).toHaveLength(2);
    expect(await h.state.listArtifacts(result.runId, 'pull-request')).toHaveLength(2);
    expect(await h.state.listArtifacts(result.runId, 'email')).toHaveLength(1);

    const run = await h.state.getRun(result.runId);
    expect(run).toMatchObject({ status: 'completed', stage: 'done', ticketId: 'PAY-1234' });
  });
});

describe('TicketFlowEngine.run — variations', () => {
  it('returns null when the board has no ticket to process', async () => {
    const h = buildHarness();
    expect(await h.engine.run()).not.toBeNull(); // drains the only queued ticket
    expect(await h.engine.run()).toBeNull();
    expect(h.email.sent).toHaveLength(1);
  });

  it('works without a knowledge base (degrades to raw repo context)', async () => {
    const h = buildHarness({ withKb: false });
    const result = (await h.engine.run())!;
    expect(result.status).toBe('completed');
    expect(result.pullRequests).toHaveLength(2);
  });

  it('falls back to configured default reviewers when the ticket has none', async () => {
    const ticket = { ...fakeTicket(), reviewers: [] };
    const h = buildHarness({
      ticket,
      config: { defaultReviewers: ['fallback@example.com'] },
    });
    const result = (await h.engine.run())!;
    expect(result.email.to).toEqual(['fallback@example.com']);
    expect(result.pullRequests[0]!.reviewers).toEqual(['fallback@example.com']);
  });

  it('marks the run failed and rethrows when a stage blows up', async () => {
    const h = buildHarness({
      llmOverrides: {
        'write-a-prd': () => {
          throw new Error('model unavailable');
        },
      },
    });
    await expect(h.engine.run()).rejects.toThrow('model unavailable');

    // The run record reflects the failure.
    const runs = await h.state.listRuns('PAY-1234');
    expect(runs).toHaveLength(1);
    expect(runs[0]!.status).toBe('failed');
  });

  it('marks a task needs-attention (and still ships the PR) when TDD never turns green', async () => {
    const broken = () =>
      JSON.stringify({ files: [{ path: 'src/broken.ts', content: '// TODO: no impl marker' }], notes: [] });
    const h = buildHarness({
      config: { maxTddAttempts: 2 },
      llmOverrides: { 'tdd-implement': broken, 'tdd-fix': broken },
    });
    const result = (await h.engine.run())!;

    expect(result.status).toBe('completed');
    const tddSet = result.changeSets.find((c) => c.repoName === 'payments-api')!;
    // 1 red run + maxTddAttempts failed green runs.
    expect(tddSet.testRuns).toHaveLength(3);
    expect(tddSet.testRuns.every((r) => !r.passed)).toBe(true);
    expect(tddSet.notes.join('\n')).toContain('needs human attention');

    const tasks = await h.state.listTasks(result.runId);
    const failed = tasks.find((t) => t.repoNames.includes('payments-api'));
    expect(failed?.status).toBe('needs-attention');
    // The other repo is unaffected and the PRs still open for review.
    expect(result.pullRequests).toHaveLength(2);
  });
});
