import type {
  DecisionRecord,
  EngineRun,
  Spec,
  TaskItem,
  TaskStatus,
} from '../domain/types.js';

/**
 * A generic JSON artifact produced during a run (changesets, enrichments,
 * PR records, emails). Keeps the relational schema small while remaining
 * queryable by kind.
 */
export interface ArtifactRecord {
  id: string;
  runId: string;
  kind: 'changeset' | 'enrichment' | 'pull-request' | 'email';
  name: string;
  data: unknown;
  createdAt: string;
}

/**
 * State management port. The reference adapter is SQLite (node:sqlite);
 * the interface is fully async and the schema uses only portable column
 * types so a Postgres adapter is a drop-in replacement.
 */
export interface StateStorePort {
  init(): Promise<void>;
  close(): Promise<void>;

  createRun(run: EngineRun): Promise<void>;
  getRun(runId: string): Promise<EngineRun | null>;
  /** All runs, newest first; optionally filtered by ticket. */
  listRuns(ticketId?: string): Promise<EngineRun[]>;
  updateRun(runId: string, patch: Partial<Pick<EngineRun, 'status' | 'stage'>>): Promise<void>;

  saveDecision(decision: DecisionRecord): Promise<void>;
  /** Ordered by seq ascending. */
  listDecisions(runId: string): Promise<DecisionRecord[]>;

  saveSpec(spec: Spec): Promise<void>;
  getSpec(runId: string): Promise<Spec | null>;

  saveTasks(tasks: TaskItem[]): Promise<void>;
  /** Ordered by seq ascending. */
  listTasks(runId: string): Promise<TaskItem[]>;
  updateTaskStatus(taskId: string, status: TaskStatus): Promise<void>;

  saveArtifact(artifact: ArtifactRecord): Promise<void>;
  listArtifacts(runId: string, kind?: ArtifactRecord['kind']): Promise<ArtifactRecord[]>;
}
