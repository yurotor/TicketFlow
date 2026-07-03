# Architecture

## Shape

Ports-and-adapters (hexagonal). The engine (`src/engine/`) contains all orchestration
logic and depends only on the port interfaces in `src/ports/`. Every external resource
is an adapter behind a port:

| Port | Production adapter (to be wired in the real env) | Adapter in this repo |
|---|---|---|
| `TicketBoardPort` (pull: `getNextTicket()`) | Jira REST (filtered queue/board column) | `MockTicketBoard` (FIFO queue) |
| `RepoHostPort` / `Workspace` | Azure DevOps (git clone/push, PR API) | `InMemoryRepoHost` / `InMemoryWorkspace` |
| `LlmPort` | AWS Bedrock, Claude Opus 4.8 | `BedrockLlmClient` (SDK-free, invoker-injected) + `ScriptedLlmClient` |
| `StateStorePort` | Postgres | `SqliteStateStore` (node:sqlite) |
| `ToolchainPort` | Real build/test runners per language | `MockToolchain` (marker-based red/green) |
| `EnrichmentPort` | Existing enrichment service | `MockEnrichmentService` |
| `EmailPort` | Any mail API | `MockEmailService` |
| `KnowledgeBasePort` (optional) | Reader over build-kb output (docs/knowledge-base.md) | `MockKnowledgeBase` |

```
ticket ──▶ grill ──▶ spec ──▶ tasks ──▶ code ──▶ enrich ──▶ pr ──▶ notify
            │          │        │         │         │        │       │
            ▼          ▼        ▼         ▼         ▼        ▼       ▼
        decisions    specs    tasks   changesets  enrich-  PR      email
        (trail)                       artifacts   ments  artifacts artifact
        └──────────────────────── state store ────────────────────────┘
```

## Pipeline stages

1. **grill** (`grill-me` skill, autonomous variant). Gathers KB context, asks the LLM
   which repos are impacted (**decision seq 0**), clones/updates them, then generates the
   grilling questions in one batch — each with 2-4 options, reasoning, and exactly one
   recommended. The engine auto-accepts the recommendation and persists *every* option.
2. **spec** (`write-a-prd` skill). The accepted decisions are binding input; the PRD uses
   the standard template and is saved to the state store (no GitHub).
3. **tasks** (`prd-to-issues` skill). Tracer-bullet vertical slices, AFK/HITL typed,
   `blockedBy` references earlier slices only. Saved to the state store (no GitHub).
4. **code**. Per task (dependency order) and per touched repo:
   - toolchain supports the repo's language → **TDD** (`tdd` skill): write ONE failing
     test, run it (red recorded), minimal implementation, re-run; on failure the model
     gets the failure output and retries up to `maxTddAttempts`. Never green → task is
     `needs-attention` and the PR carries a note (the flow still completes; CI + reviewer
     take over).
   - otherwise → implementation + unit tests in one pass, `ci-only` strategy.
   One branch (`branchPrefix + ticketId`) and one accumulated `ChangeSet` per repo;
   one commit per task per repo.
5. **enrich**. Per changeset, the `EnrichmentPort` produces decision list, AI
   suggestions, mermaid graph view, reasoned summary, narrated video (real service
   exists elsewhere; mocked here).
6. **pr**. Push + one PR per touched repo; enrichment is baked into the description.
7. **notify**. One digest email to the reviewers (ticket reviewers, falling back to
   `defaultReviewers`).

Every stage transition is persisted on the run row, and all outputs land in the state
store, so an operator UI can inspect a run at any point.

## Decision trail and revert ("time travel")

Every question the engine answered for itself is a `DecisionRecord`: all options (answer +
reasoning + recommended flag), which one was accepted, and by whom (`auto` | `human`).

`resumeFromDecision({runId, decisionId, optionId})`:

1. loads the parent run's decisions,
2. pins every decision with `seq <` target verbatim,
3. pins the target with the human-chosen option (`acceptedBy: 'human'`),
4. starts a **new run** with `parentRunId` set; the grill stage consumes pinned decisions
   by seq instead of re-asking, and everything downstream (later questions, PRD, tasks,
   code, PRs, email) is recomputed under the new answer.

Runs are immutable; reverting always forks. The `parentRunId` chain gives the full audit
tree of human interventions.

## State schema (SQLite ⇄ Postgres)

Tables: `runs`, `decisions`, `specs`, `tasks`, `artifacts` (generic JSON artifacts:
changesets, enrichments, PRs, emails). Portability rules observed:

- only `TEXT`/`INTEGER` columns; JSON stored as `TEXT`; ISO-8601 timestamps as `TEXT`;
- ANSI SQL only (no upserts, no sqlite-specific pragmas in queries);
- `StateStorePort` is fully async even though node:sqlite is sync.

A Postgres adapter re-implements `StateStorePort` with `pg`, `$1..$n` placeholders, and
(optionally) `JSONB` for the `*_json` columns. The `state-store.test.ts` suite defines the
behavioral contract any replacement must satisfy.

## LLM usage

Each stage sends one tagged request (`select-repos`, `grill-me`, `write-a-prd`,
`prd-to-issues`, `tdd-write-test`, `tdd-implement`, `tdd-fix`, `write-code`). Prompts
embed a machine-readable `<context>` JSON block; `ScriptedLlmClient` derives deterministic
outputs from it, so tests exercise real data flow rather than canned strings.
`BedrockLlmClient` speaks the Anthropic messages format over an injected invoker — the
AWS SDK is not a dependency of this package (`createAwsSdkInvoker` dynamically imports it
in the target environment).

## Portability checklist (migrating to the real dev env)

1. `npm run build` → publish/copy the package (zero runtime dependencies).
2. Implement: Jira `TicketBoardPort`, Azure DevOps `RepoHostPort`/`Workspace` (real git +
   PR REST), Postgres `StateStorePort`, real `ToolchainPort` per language, your email API,
   your enrichment service client.
3. `new BedrockLlmClient(await createAwsSdkInvoker({region}), {modelId: <opus-4.8 id>})`.
4. Run build-kb over the repo estate; point a `KnowledgeBasePort` adapter at its output.
5. `new TicketFlowEngine(ports, config).run()` — pulls the next ticket from the board;
   loop until it returns null to drain a backlog.
