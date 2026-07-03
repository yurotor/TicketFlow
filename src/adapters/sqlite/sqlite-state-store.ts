/**
 * SQLite implementation of StateStorePort, using Node's built-in node:sqlite
 * driver (no native dependencies).
 *
 * Postgres portability: the schema uses only TEXT/INTEGER columns, JSON is
 * stored as TEXT, all SQL is ANSI-compatible, and the port interface is fully
 * async. A Postgres adapter is the same class with node:sqlite swapped for
 * `pg` and `?` placeholders swapped for `$1..$n` (see docs/architecture.md).
 */
import { DatabaseSync } from 'node:sqlite';
import type {
  DecisionRecord,
  EngineRun,
  Spec,
  TaskItem,
  TaskStatus,
} from '../../domain/types.js';
import type { ArtifactRecord, StateStorePort } from '../../ports/state.js';

function rowToRun(row: Record<string, unknown>): EngineRun {
  return {
    id: row.id as string,
    ticketId: row.ticket_id as string,
    ticket: JSON.parse(row.ticket_json as string),
    parentRunId: (row.parent_run_id as string | null) ?? undefined,
    status: row.status as EngineRun['status'],
    stage: row.stage as EngineRun['stage'],
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL,
  ticket_json TEXT NOT NULL,
  parent_run_id TEXT,
  status TEXT NOT NULL,
  stage TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS decisions (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  question TEXT NOT NULL,
  options_json TEXT NOT NULL,
  accepted_option_id TEXT NOT NULL,
  accepted_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS specs (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  title TEXT NOT NULL,
  markdown TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  title TEXT NOT NULL,
  data_json TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS artifacts (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_decisions_run ON decisions(run_id, seq);
CREATE INDEX IF NOT EXISTS idx_tasks_run ON tasks(run_id, seq);
CREATE INDEX IF NOT EXISTS idx_artifacts_run ON artifacts(run_id, kind);
`;

export class SqliteStateStore implements StateStorePort {
  private db: DatabaseSync | null = null;

  /** @param path file path, or ':memory:' (default) for an in-memory DB. */
  constructor(private readonly path: string = ':memory:') {}

  async init(): Promise<void> {
    if (this.db) return;
    this.db = new DatabaseSync(this.path);
    this.db.exec(SCHEMA);
  }

  async close(): Promise<void> {
    this.db?.close();
    this.db = null;
  }

  private conn(): DatabaseSync {
    if (!this.db) throw new Error('SqliteStateStore not initialized — call init() first');
    return this.db;
  }

  // --- runs ------------------------------------------------------------

  async createRun(run: EngineRun): Promise<void> {
    this.conn()
      .prepare(
        'INSERT INTO runs (id, ticket_id, ticket_json, parent_run_id, status, stage, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        run.id,
        run.ticketId,
        JSON.stringify(run.ticket),
        run.parentRunId ?? null,
        run.status,
        run.stage,
        run.createdAt,
        run.updatedAt,
      );
  }

  async getRun(runId: string): Promise<EngineRun | null> {
    const row = this.conn().prepare('SELECT * FROM runs WHERE id = ?').get(runId) as
      | Record<string, unknown>
      | undefined;
    return row ? rowToRun(row) : null;
  }

  async listRuns(ticketId?: string): Promise<EngineRun[]> {
    const rows = (
      ticketId
        ? this.conn()
            .prepare('SELECT * FROM runs WHERE ticket_id = ? ORDER BY created_at DESC, id DESC')
            .all(ticketId)
        : this.conn().prepare('SELECT * FROM runs ORDER BY created_at DESC, id DESC').all()
    ) as Record<string, unknown>[];
    return rows.map(rowToRun);
  }

  async updateRun(
    runId: string,
    patch: Partial<Pick<EngineRun, 'status' | 'stage'>>,
  ): Promise<void> {
    const existing = await this.getRun(runId);
    if (!existing) throw new Error(`Run not found: ${runId}`);
    this.conn()
      .prepare('UPDATE runs SET status = ?, stage = ?, updated_at = ? WHERE id = ?')
      .run(patch.status ?? existing.status, patch.stage ?? existing.stage, new Date().toISOString(), runId);
  }

  // --- decisions --------------------------------------------------------

  async saveDecision(decision: DecisionRecord): Promise<void> {
    this.conn()
      .prepare(
        'INSERT INTO decisions (id, run_id, seq, question, options_json, accepted_option_id, accepted_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        decision.id,
        decision.runId,
        decision.seq,
        decision.question,
        JSON.stringify(decision.options),
        decision.acceptedOptionId,
        decision.acceptedBy,
        decision.createdAt,
      );
  }

  async listDecisions(runId: string): Promise<DecisionRecord[]> {
    const rows = this.conn()
      .prepare('SELECT * FROM decisions WHERE run_id = ? ORDER BY seq ASC')
      .all(runId) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: row.id as string,
      runId: row.run_id as string,
      seq: row.seq as number,
      question: row.question as string,
      options: JSON.parse(row.options_json as string),
      acceptedOptionId: row.accepted_option_id as string,
      acceptedBy: row.accepted_by as DecisionRecord['acceptedBy'],
      createdAt: row.created_at as string,
    }));
  }

  // --- specs -------------------------------------------------------------

  async saveSpec(spec: Spec): Promise<void> {
    this.conn()
      .prepare('INSERT INTO specs (id, run_id, title, markdown, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(spec.id, spec.runId, spec.title, spec.markdown, spec.createdAt);
  }

  async getSpec(runId: string): Promise<Spec | null> {
    const row = this.conn().prepare('SELECT * FROM specs WHERE run_id = ?').get(runId) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      id: row.id as string,
      runId: row.run_id as string,
      title: row.title as string,
      markdown: row.markdown as string,
      createdAt: row.created_at as string,
    };
  }

  // --- tasks --------------------------------------------------------------

  async saveTasks(tasks: TaskItem[]): Promise<void> {
    const stmt = this.conn().prepare(
      'INSERT INTO tasks (id, run_id, seq, title, data_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    const now = new Date().toISOString();
    for (const task of tasks) {
      stmt.run(task.id, task.runId, task.seq, task.title, JSON.stringify(task), task.status, now, now);
    }
  }

  async listTasks(runId: string): Promise<TaskItem[]> {
    const rows = this.conn()
      .prepare('SELECT * FROM tasks WHERE run_id = ? ORDER BY seq ASC')
      .all(runId) as Record<string, unknown>[];
    return rows.map((row) => ({
      ...(JSON.parse(row.data_json as string) as TaskItem),
      status: row.status as TaskStatus,
    }));
  }

  async updateTaskStatus(taskId: string, status: TaskStatus): Promise<void> {
    this.conn()
      .prepare('UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, new Date().toISOString(), taskId);
  }

  // --- artifacts -----------------------------------------------------------

  async saveArtifact(artifact: ArtifactRecord): Promise<void> {
    this.conn()
      .prepare('INSERT INTO artifacts (id, run_id, kind, name, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(artifact.id, artifact.runId, artifact.kind, artifact.name, JSON.stringify(artifact.data), artifact.createdAt);
  }

  async listArtifacts(runId: string, kind?: ArtifactRecord['kind']): Promise<ArtifactRecord[]> {
    const rows = (
      kind
        ? this.conn()
            .prepare('SELECT * FROM artifacts WHERE run_id = ? AND kind = ? ORDER BY created_at ASC')
            .all(runId, kind)
        : this.conn().prepare('SELECT * FROM artifacts WHERE run_id = ? ORDER BY created_at ASC').all(runId)
    ) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: row.id as string,
      runId: row.run_id as string,
      kind: row.kind as ArtifactRecord['kind'],
      name: row.name as string,
      data: JSON.parse(row.data_json as string),
      createdAt: row.created_at as string,
    }));
  }
}
