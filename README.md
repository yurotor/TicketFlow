# @ticketflow/engine

An engine that pulls the next ticket from a board (Jira), clones/updates the relevant repos
(Azure DevOps), analyzes it, writes a spec, breaks it into tasks, writes the code and
unit tests (TDD when local tooling exists, CI-verified otherwise), enriches the changeset
for reviewers (decision list, AI suggestions, graph view, reasoned summary, narrated
video), opens one PR per touched repo, and emails the reviewers.

Every external resource sits behind a port, so the whole engine is a portable TypeScript
module with **zero runtime dependencies** — this repo ships mock adapters and fake data
for every port, a SQLite state store (Node's built-in `node:sqlite`), and a Bedrock LLM
adapter targeting Claude Opus 4.8.

## Quick start

```bash
npm install     # dev deps only (typescript, vitest)
npm test        # 24 behavioral tests over the fully mocked world
npm run demo    # end-to-end run + decision revert, printed to the console
```

Requires Node >= 22.5 (for `node:sqlite`).

## Using the engine

```ts
import { TicketFlowEngine, SqliteStateStore /*, ...mocks or your adapters */ } from '@ticketflow/engine';

const engine = new TicketFlowEngine(
  {
    tickets,      // TicketBoardPort      (Jira; pull model — getNextTicket())
    repos,        // RepoHostPort         (Azure DevOps: clone/update, push, PRs)
    llm,          // LlmPort              (BedrockLlmClient → Claude Opus 4.8)
    state,        // StateStorePort       (SqliteStateStore, Postgres-swappable)
    toolchain,    // ToolchainPort        (build & run tests per language)
    enrichment,   // EnrichmentPort       (existing enrichment service; mocked here)
    email,        // EmailPort            (any mail API)
    kb,           // KnowledgeBasePort    (optional — see docs/knowledge-base.md)
  },
  { maxTddAttempts: 3, branchPrefix: 'ticketflow/' }, // all optional, see src/config.ts
);

// Pulls the next ticket from the board; null when there is nothing to process.
// Call in a loop until null to drain a backlog.
const result = await engine.run();
// result: decisions (with alternatives), spec, tasks, changeSets, enrichments,
//         pullRequests (one per touched repo), email
```

### Reverting the flow to a decision point

The engine auto-accepts the recommended answer of every grilling question but records all
alternatives. A reviewer can revert the flow to any decision and restart from there:

```ts
const target = result.decisions.find((d) => d.seq === 2)!;
const alt = target.options.find((o) => o.id !== target.acceptedOptionId)!;

const rerun = await engine.resumeFromDecision({
  runId: result.runId,
  decisionId: target.id,
  optionId: alt.id,
});
// New run linked via parentRunId: earlier decisions replayed verbatim,
// the target decision now human-accepted, everything downstream recomputed.
```

Resuming replays the ticket **snapshot stored on the original run** — not the live
board — so the revert is faithful even if the ticket was edited since.

## Flow

`grill` (analyze ticket against repos, resolve all design questions, persist decision
trail) → `spec` (PRD → DB) → `tasks` (tracer-bullet slices → DB) → `code` (TDD red→green
where tooling exists, otherwise code + unit tests for CI) → `enrich` (reviewer enrichment,
mocked) → `pr` (one PR per repo) → `notify` (email reviewers).

Details in [docs/architecture.md](docs/architecture.md). The Knowledge Base decision —
what it should include, why it adds value, and the pre-processor artifact that builds it —
is in [docs/knowledge-base.md](docs/knowledge-base.md).

## Project layout

```
src/
  config.ts            engine parameters + defaults
  domain/types.ts      Ticket, DecisionRecord, Spec, TaskItem, ChangeSet, ...
  ports/               TicketBoard, RepoHost/Workspace, Llm, StateStore,
                       Toolchain, Enrichment, Email, KnowledgeBase
  engine/              orchestrator + pipeline stages + prompt builders
  adapters/
    sqlite/            SqliteStateStore (node:sqlite; Postgres-swappable)
    bedrock/           BedrockLlmClient (no AWS SDK dependency)
    mock/              full mocked world + fake data (Jira/AzDO/KB/LLM/email/toolchain)
  examples/demo.ts     npm run demo
test/                  engine input→output tests, revert/resume, state store contract
docs/                  architecture + knowledge-base decision
```

## Swapping SQLite for Postgres

The state schema uses only portable column types and ANSI SQL, and `StateStorePort` is
fully async. Implement the same interface over `pg` and pass it to the engine —
`test/state-store.test.ts` is the behavioral contract. See docs/architecture.md.
