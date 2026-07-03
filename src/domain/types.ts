/**
 * Core domain types for the TicketFlow engine.
 *
 * These types are provider-agnostic: a Ticket may come from Jira, a RepoRef
 * from Azure DevOps, etc. Provider specifics live in adapters.
 */

// ---------------------------------------------------------------------------
// Tickets
// ---------------------------------------------------------------------------

export interface TicketComment {
  author: string;
  body: string;
  createdAt: string; // ISO timestamp
}

export interface Ticket {
  /** Board-native id, e.g. Jira issue key "PAY-1234". */
  id: string;
  title: string;
  description: string;
  comments: TicketComment[];
  /** People who should review the resulting PRs (emails). */
  reviewers: string[];
  labels: string[];
  /** Any extra board-specific fields (priority, sprint, components...). */
  metadata: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Repositories
// ---------------------------------------------------------------------------

export interface RepoRef {
  name: string;
  /** Clone URL (e.g. Azure DevOps https URL). Informational for mocks. */
  remoteUrl: string;
  defaultBranch: string;
}

export type Language =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'csharp'
  | 'java'
  | 'go'
  | 'unknown';

export interface FileChange {
  path: string;
  action: 'create' | 'update' | 'delete';
  /** New file content (absent for delete). */
  content?: string;
}

export interface TestRunRecord {
  attempt: number;
  /** 'red' = expected-to-fail run before implementation, 'green' = verification run. */
  phase: 'red' | 'green';
  passed: boolean;
  output: string;
}

/** All changes the engine made to one repo for one ticket (becomes one PR). */
export interface ChangeSet {
  repoName: string;
  branch: string;
  baseBranch: string;
  changes: FileChange[];
  commits: { message: string }[];
  /** 'tdd' = tests were executed locally; 'ci-only' = tests written, CI will run them. */
  testStrategy: 'tdd' | 'ci-only';
  testRuns: TestRunRecord[];
  notes: string[];
}

// ---------------------------------------------------------------------------
// Decisions (grill-me trail)
// ---------------------------------------------------------------------------

export interface DecisionOption {
  id: string;
  answer: string;
  reasoning: string;
  recommended: boolean;
  /** Optional structured payload (e.g. the repo list for the repo-selection decision). */
  data?: unknown;
}

/**
 * One resolved grilling question. The engine auto-accepts the recommended
 * option but keeps every alternative so a reviewer can revert the flow to this
 * decision and restart from here with a different answer
 * (see TicketFlowEngine.resumeFromDecision).
 */
export interface DecisionRecord {
  id: string;
  runId: string;
  /** Position in the decision sequence. seq 0 is always the repo-selection decision. */
  seq: number;
  question: string;
  options: DecisionOption[];
  acceptedOptionId: string;
  acceptedBy: 'auto' | 'human';
  createdAt: string;
}

/** A decision replayed verbatim when resuming a run from a checkpoint. */
export interface PinnedDecision {
  seq: number;
  question: string;
  options: DecisionOption[];
  acceptedOptionId: string;
  acceptedBy: 'auto' | 'human';
}

// ---------------------------------------------------------------------------
// Spec (PRD) and tasks
// ---------------------------------------------------------------------------

export interface Spec {
  id: string;
  runId: string;
  title: string;
  /** Full PRD following the write-a-prd template. */
  markdown: string;
  createdAt: string;
}

export type TaskStatus = 'pending' | 'in-progress' | 'done' | 'needs-attention';

/** One tracer-bullet vertical slice produced by the prd-to-issues breakdown. */
export interface TaskItem {
  id: string;
  runId: string;
  seq: number;
  title: string;
  description: string;
  /** AFK = no human interaction needed; HITL = requires a human decision/review. */
  type: 'AFK' | 'HITL';
  /** seq numbers of tasks that must complete first. */
  blockedBy: number[];
  acceptanceCriteria: string[];
  /** User-story numbers from the PRD that this slice addresses. */
  userStories: number[];
  /** Repos this slice touches. */
  repoNames: string[];
  status: TaskStatus;
}

// ---------------------------------------------------------------------------
// Enrichment, PRs, email
// ---------------------------------------------------------------------------

export interface EnrichmentVideo {
  url: string;
  narrationScript: string;
  durationSeconds: number;
}

/** Reviewer-facing enrichment attached to each PR (produced externally; mocked here). */
export interface Enrichment {
  repoName: string;
  decisionList: { question: string; accepted: string; alternatives: string[] }[];
  aiSuggestions: string[];
  /** Graph view of the change (e.g. mermaid source). */
  graphView: string;
  /** Summary of changes with reasonings. */
  summary: string;
  video: EnrichmentVideo;
}

export interface PullRequestInfo {
  id: string;
  repoName: string;
  url: string;
  title: string;
  description: string;
  branch: string;
  baseBranch: string;
  reviewers: string[];
}

export interface EmailMessage {
  from: string;
  to: string[];
  subject: string;
  body: string;
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

export type StageName =
  | 'init'
  | 'grill'
  | 'spec'
  | 'tasks'
  | 'code'
  | 'enrich'
  | 'pr'
  | 'notify'
  | 'done';

export type RunStatus = 'running' | 'completed' | 'failed';

export interface EngineRun {
  id: string;
  ticketId: string;
  /**
   * Snapshot of the ticket as it was when the run started. Resuming a run
   * replays this snapshot instead of re-reading the board, so a revert is
   * faithful even if the ticket changed since.
   */
  ticket: Ticket;
  /** Set when this run was created by reverting a decision of another run. */
  parentRunId?: string;
  status: RunStatus;
  stage: StageName;
  createdAt: string;
  updatedAt: string;
}

export interface RunResult {
  runId: string;
  status: RunStatus;
  ticket: Ticket;
  selectedRepos: RepoRef[];
  decisions: DecisionRecord[];
  spec: Spec;
  tasks: TaskItem[];
  changeSets: ChangeSet[];
  enrichments: Enrichment[];
  pullRequests: PullRequestInfo[];
  email: EmailMessage;
}
