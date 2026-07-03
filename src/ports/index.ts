import type { EmailPort } from './email.js';
import type { EnrichmentPort } from './enrichment.js';
import type { KnowledgeBasePort } from './kb.js';
import type { LlmPort } from './llm.js';
import type { RepoHostPort } from './repos.js';
import type { StateStorePort } from './state.js';
import type { TicketBoardPort } from './tickets.js';
import type { ToolchainPort } from './toolchain.js';

/** Everything the engine needs from the outside world. */
export interface EnginePorts {
  tickets: TicketBoardPort;
  repos: RepoHostPort;
  llm: LlmPort;
  state: StateStorePort;
  toolchain: ToolchainPort;
  enrichment: EnrichmentPort;
  email: EmailPort;
  /** Optional: the engine works without a KB, just with less context. */
  kb?: KnowledgeBasePort;
}

export type { EmailPort } from './email.js';
export type { EnrichmentPort, EnrichmentInput } from './enrichment.js';
export type { KnowledgeBasePort, ServiceMapEntry } from './kb.js';
export type { LlmPort, LlmRequest, LlmResponse } from './llm.js';
export { completeJson, parseJsonResponse } from './llm.js';
export type { RepoHostPort, Workspace, CreatePullRequestInput } from './repos.js';
export type { StateStorePort, ArtifactRecord } from './state.js';
export type { TicketBoardPort } from './tickets.js';
export type { ToolchainPort, TestRunOutcome } from './toolchain.js';
