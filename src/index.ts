/**
 * @ticketflow/engine — public module surface.
 *
 * Portable by construction: the engine depends only on the ports in
 * ./ports; wire your own adapters (Jira, Azure DevOps, Bedrock, Postgres,
 * your email API) to run it in a real environment. See README.md.
 */
export { TicketFlowEngine, type EngineHooks, type RunOptions, type ResumeInput } from './engine/engine.js';
export { defaultConfig, resolveConfig, type EngineConfig } from './config.js';

export * from './domain/types.js';
export * from './ports/index.js';

export { SqliteStateStore } from './adapters/sqlite/sqlite-state-store.js';
export {
  BedrockLlmClient,
  createAwsSdkInvoker,
  type BedrockInvoker,
  type BedrockLlmOptions,
} from './adapters/bedrock/bedrock-llm.js';

export * from './adapters/mock/index.js';
