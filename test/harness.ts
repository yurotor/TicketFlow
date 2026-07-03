/** Shared test harness: a fully mocked world wired into the engine. */
import type { EngineConfig } from '../src/config.js';
import type { Ticket } from '../src/domain/types.js';
import {
  fakeKb,
  fakeRepos,
  fakeTicket,
  InMemoryRepoHost,
  MockEmailService,
  MockEnrichmentService,
  MockKnowledgeBase,
  MockTicketBoard,
  MockToolchain,
  ScriptedLlmClient,
  SqliteStateStore,
  TicketFlowEngine,
  type TagHandler,
} from '../src/index.js';

export interface HarnessOptions {
  ticket?: Ticket;
  config?: Partial<EngineConfig>;
  llmOverrides?: Record<string, TagHandler>;
  withKb?: boolean;
  statePath?: string;
}

export function buildHarness(options: HarnessOptions = {}) {
  const ticket = options.ticket ?? fakeTicket();
  const board = new MockTicketBoard([ticket]);
  const host = new InMemoryRepoHost(fakeRepos());
  const llm = new ScriptedLlmClient(options.llmOverrides ?? {});
  const state = new SqliteStateStore(options.statePath ?? ':memory:');
  const toolchain = new MockToolchain();
  const email = new MockEmailService();
  const enrichment = new MockEnrichmentService();
  const kb = options.withKb === false ? undefined : new MockKnowledgeBase(fakeKb());

  const engine = new TicketFlowEngine(
    { tickets: board, repos: host, llm, state, toolchain, email, enrichment, kb },
    options.config ?? {},
  );

  return { engine, ticket, board, host, llm, state, toolchain, email, enrichment };
}
