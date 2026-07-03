/** SqliteStateStore behavior, including persistence across reopen. */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DecisionRecord, EngineRun, Spec, TaskItem } from '../src/index.js';
import { SqliteStateStore } from '../src/index.js';

const run: EngineRun = {
  id: 'run-1',
  ticketId: 'PAY-1',
  ticket: {
    id: 'PAY-1',
    title: 'Test ticket',
    description: 'A ticket snapshot stored on the run',
    comments: [],
    reviewers: ['alice@example.com'],
    labels: [],
    metadata: { priority: 'Low' },
  },
  status: 'running',
  stage: 'init',
  createdAt: '2026-07-03T00:00:00.000Z',
  updatedAt: '2026-07-03T00:00:00.000Z',
};

const decision: DecisionRecord = {
  id: 'dec-1',
  runId: 'run-1',
  seq: 0,
  question: 'Which repos?',
  options: [
    { id: 'a', answer: 'repo-a', reasoning: 'named in ticket', recommended: true, data: { repos: ['repo-a'] } },
    { id: 'b', answer: 'all', reasoning: 'broader blast radius', recommended: false, data: { repos: ['repo-a', 'repo-b'] } },
  ],
  acceptedOptionId: 'a',
  acceptedBy: 'auto',
  createdAt: '2026-07-03T00:00:01.000Z',
};

const spec: Spec = {
  id: 'spec-1',
  runId: 'run-1',
  title: 'PRD: test',
  markdown: '## Problem Statement\n...',
  createdAt: '2026-07-03T00:00:02.000Z',
};

const task: TaskItem = {
  id: 'task-1',
  runId: 'run-1',
  seq: 1,
  title: 'Slice 1',
  description: 'First tracer bullet',
  type: 'AFK',
  blockedBy: [],
  acceptanceCriteria: ['works'],
  userStories: [1],
  repoNames: ['repo-a'],
  status: 'pending',
};

describe('SqliteStateStore', () => {
  it('round-trips runs, decisions, specs, tasks and artifacts', async () => {
    const store = new SqliteStateStore();
    await store.init();

    await store.createRun(run);
    expect(await store.getRun('run-1')).toEqual(run);
    expect(await store.getRun('missing')).toBeNull();

    await store.updateRun('run-1', { stage: 'grill' });
    expect((await store.getRun('run-1'))?.stage).toBe('grill');

    await store.saveDecision(decision);
    const decisions = await store.listDecisions('run-1');
    expect(decisions).toHaveLength(1);
    expect(decisions[0]!.options).toEqual(decision.options);

    await store.saveSpec(spec);
    expect((await store.getSpec('run-1'))?.markdown).toBe(spec.markdown);

    await store.saveTasks([task]);
    await store.updateTaskStatus('task-1', 'done');
    expect((await store.listTasks('run-1'))[0]!.status).toBe('done');

    await store.saveArtifact({
      id: 'art-1',
      runId: 'run-1',
      kind: 'changeset',
      name: 'repo-a',
      data: { changes: 3 },
      createdAt: '2026-07-03T00:00:03.000Z',
    });
    expect(await store.listArtifacts('run-1', 'changeset')).toHaveLength(1);
    expect(await store.listArtifacts('run-1', 'email')).toHaveLength(0);

    await store.close();
  });

  it('persists to disk across close/reopen (same behavior a Postgres adapter must satisfy)', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'ticketflow-')), 'state.sqlite');

    const first = new SqliteStateStore(path);
    await first.init();
    await first.createRun(run);
    await first.saveDecision(decision);
    await first.close();

    const second = new SqliteStateStore(path);
    await second.init();
    expect(await second.getRun('run-1')).toEqual(run);
    expect(await second.listDecisions('run-1')).toHaveLength(1);
    await second.close();
  });

  it('filters runs by ticket and orders decisions by seq', async () => {
    const store = new SqliteStateStore();
    await store.init();

    await store.createRun(run);
    await store.createRun({ ...run, id: 'run-2', ticketId: 'OTHER-9' });
    expect(await store.listRuns('PAY-1')).toHaveLength(1);
    expect((await store.listRuns()).length).toBe(2);

    await store.saveDecision({ ...decision, id: 'dec-2', seq: 2 });
    await store.saveDecision({ ...decision, id: 'dec-1b', seq: 1 });
    await store.saveDecision(decision); // seq 0
    expect((await store.listDecisions('run-1')).map((d) => d.seq)).toEqual([0, 1, 2]);

    await store.close();
  });
});
