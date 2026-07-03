# Knowledge Base — decision and specification

## Decision: yes, the KB adds value — but it is optional, not required

The engine works with raw repo access alone (`KnowledgeBasePort` is optional and every
method may return `null`), and for a *single small repo* the KB adds little: the engine
can read the code directly. The KB earns its place in exactly the situations this engine
targets — multiple repos, one ticket, limited context:

1. **Repo selection (the seq-0 decision).** The single highest-leverage input. A ticket
   says "billing must process refund jobs"; nothing in any one repo says which of 40 repos
   that is. The KB's **service map** answers "which repos exist, what is each one's role,
   who depends on whom" without cloning anything. Without it the engine must guess from
   repo names — exactly what our mock does, and exactly what fails on real estates where
   repos are named `cos-lending-selling-webapi`.

2. **Cross-repo impact during grilling.** Grill-me questions like "will changing this
   contract break a consumer?" require knowing the callers. That information lives in *other*
   repos and is expensive to re-derive per ticket. Pre-computed **data flows** and
   **integration points** make these questions answerable instead of hallucinatable.

3. **Context economy.** A repo summary is a few hundred tokens; the repo is millions.
   Feeding PRD and grilling prompts with distilled summaries instead of raw file dumps is
   cheaper, faster, and less noisy.

4. **Things that are not in the code.** Business meaning of magic values, manual
   processes, deprecated-vs-planned features — captured once during the KB interview
   phase, reused by every future ticket.

What the KB does **not** need to duplicate: file trees, function signatures, anything the
engine can read directly from the cloned repo at code-writing time. The KB is for
*cross-repo* and *semantic* knowledge; the working copy is the source of truth for code.

## What the KB should include (and why the engine needs each piece)

| KB content | Consumed by | Why |
|---|---|---|
| **System overview** (2-3 paragraphs) | grill stage prompt | Orients every LLM call; cheap, high signal. |
| **Service map** (repo → role, dependencies) | repo-selection decision (seq 0) | Picks the right repos without cloning all of them. |
| **Per-repo summary** (purpose, key APIs, entities, conventions, test framework/commands) | grill, PRD, code stages | Distilled context per selected repo; conventions steer generated code; test commands steer the toolchain. |
| **Data flows / business flows** (end-to-end paths across repos) | grilling questions | Impact analysis: what breaks downstream. |
| **Integration points** (queues, topics, HTTP contracts, external systems) | grilling + PRD | Contract-compatibility decisions (the "additive vs breaking" question). |
| **Entity model** (shared entities and where they live) | PRD, task breakdown | Slicing tasks along entity boundaries across repos. |
| **Resolved ambiguities** (from the KB interview) | all prompts | Human knowledge that exists nowhere in the code. |

## The pre-processor artifact

The KB must be **pre-built** (not derived per-ticket) — that requires a second artifact
that runs over the repos ahead of time. That artifact already exists in this project as
the **`build-kb` skill** (`.claude/skills/build-kb/SKILL.md`). It:

- clones/updates each repo (Azure DevOps clone-URL pattern supported),
- deeply analyzes each repo one at a time (purpose, APIs, entities, messaging, findings, ambiguities),
- synthesizes cross-repo clusters, business flows, and a system synthesis,
- interviews a human to resolve ambiguities (the part no static analysis can do),
- compiles a linked wiki: `kb/wiki/architecture/{system-overview,service-map,data-flows,patterns}.md`,
  `kb/wiki/repos/{repo}.md`, plus `manifest.json` and raw JSON under `kb/raw/`,
- supports incremental refresh by comparing each repo's git HEAD hash.

**Contract with the engine:** the engine's `KnowledgeBasePort` maps 1:1 onto that output —

| Port method | build-kb output |
|---|---|
| `systemOverview()` | `wiki/architecture/system-overview.md` |
| `serviceMap()` | `wiki/architecture/service-map.md` / `raw/system-synthesis.json → serviceMap` |
| `repoSummary(name)` | `wiki/repos/{name}.md` (or `raw/{name}/analysis.md`) |

A production adapter is therefore a thin file/DB reader over the compiled KB. Tests use
`MockKnowledgeBase` with an equivalent in-memory fixture (`fakeKb()`).

**Operational cadence:** re-run build-kb incrementally on main-branch merges (or nightly).
A stale KB degrades gracefully — it only feeds prompts; the engine always writes code
against a freshly cloned working copy.
