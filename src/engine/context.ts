import type { EngineConfig } from '../config.js';
import type {
  ChangeSet,
  DecisionRecord,
  Enrichment,
  PinnedDecision,
  PullRequestInfo,
  RepoRef,
  Spec,
  TaskItem,
  Ticket,
} from '../domain/types.js';
import type { EnginePorts, Workspace } from '../ports/index.js';
import type { RepoContext } from './prompts.js';

export type EngineLogger = (stage: string, message: string) => void;

/** Mutable state threaded through the pipeline stages of a single run. */
export interface RunContext {
  runId: string;
  ticket: Ticket;
  ports: EnginePorts;
  config: EngineConfig;
  log: EngineLogger;
  /** Decisions replayed verbatim (resume-from-decision), keyed by seq. */
  pinned: Map<number, PinnedDecision>;

  decisions: DecisionRecord[];
  selectedRepos: RepoRef[];
  workspaces: Map<string, Workspace>;
  repoContexts: RepoContext[];
  spec?: Spec;
  tasks: TaskItem[];
  changeSets: Map<string, ChangeSet>;
  enrichments: Map<string, Enrichment>;
  pullRequests: PullRequestInfo[];
}

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}
