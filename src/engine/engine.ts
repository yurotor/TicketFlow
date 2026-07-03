/**
 * TicketFlowEngine — orchestrates the ticket→PR pipeline:
 *
 *   grill  → analyze the ticket against the repos, auto-resolve every design
 *            question, persist the decision trail (accepted + alternatives)
 *   spec   → write a PRD, save to the state store
 *   tasks  → break the PRD into tracer-bullet slices, save to the state store
 *   code   → implement each task (TDD when tooling exists, else CI-verified)
 *   enrich → reviewer enrichment per changeset (external service, mocked)
 *   pr     → one pull request per touched repo
 *   notify → email the reviewers
 *
 * Reverting: every grilling decision keeps its unaccepted alternatives.
 * resumeFromDecision(runId, decisionId, optionId) starts a new linked run
 * that replays all decisions before that point verbatim, applies the chosen
 * alternative at the target decision, and re-executes the flow from there.
 */
import { resolveConfig, type EngineConfig } from '../config.js';
import type { EngineRun, PinnedDecision, RunResult, Ticket } from '../domain/types.js';
import type { EnginePorts } from '../ports/index.js';
import { newId, nowIso, type EngineLogger, type RunContext } from './context.js';
import { codeStage } from './stages/code.js';
import { enrichStage } from './stages/enrich.js';
import { grillStage } from './stages/grill.js';
import { notifyStage } from './stages/notify.js';
import { prStage } from './stages/pr.js';
import { specStage } from './stages/spec.js';
import { tasksStage } from './stages/tasks.js';

export interface EngineHooks {
  log?: EngineLogger;
}

export interface RunOptions {
  parentRunId?: string;
  /** Decisions replayed verbatim instead of asking the LLM. */
  pinnedDecisions?: PinnedDecision[];
}

export interface ResumeInput {
  runId: string;
  decisionId: string;
  /** The alternative option to accept at that decision. */
  optionId: string;
}

export class TicketFlowEngine {
  private readonly config: EngineConfig;
  private readonly log: EngineLogger;

  constructor(
    private readonly ports: EnginePorts,
    config: Partial<EngineConfig> = {},
    hooks: EngineHooks = {},
  ) {
    this.config = resolveConfig(config);
    this.log = hooks.log ?? (() => {});
  }

  /**
   * Pull the next ticket from the board and process it. Returns null when
   * the board has nothing to process (queue-drain semantics: call in a loop
   * until null to work off a backlog).
   */
  async run(options: RunOptions = {}): Promise<RunResult | null> {
    await this.ports.state.init();
    const ticket = await this.ports.tickets.getNextTicket();
    if (!ticket) return null;
    return this.execute(ticket, options);
  }

  private async execute(ticket: Ticket, options: RunOptions = {}): Promise<RunResult> {
    await this.ports.state.init();

    const run: EngineRun = {
      id: newId(),
      ticketId: ticket.id,
      ticket,
      parentRunId: options.parentRunId,
      status: 'running',
      stage: 'init',
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    await this.ports.state.createRun(run);

    const ctx: RunContext = {
      runId: run.id,
      ticket,
      ports: this.ports,
      config: this.config,
      log: this.log,
      pinned: new Map((options.pinnedDecisions ?? []).map((p) => [p.seq, p])),
      decisions: [],
      selectedRepos: [],
      workspaces: new Map(),
      repoContexts: [],
      tasks: [],
      changeSets: new Map(),
      enrichments: new Map(),
      pullRequests: [],
    };

    try {
      await this.stage(ctx, 'grill', grillStage);
      await this.stage(ctx, 'spec', specStage);
      await this.stage(ctx, 'tasks', tasksStage);
      await this.stage(ctx, 'code', codeStage);
      await this.stage(ctx, 'enrich', enrichStage);
      await this.stage(ctx, 'pr', prStage);
      await this.ports.state.updateRun(run.id, { stage: 'notify' });
      const email = await notifyStage(ctx);
      await this.ports.state.updateRun(run.id, { stage: 'done', status: 'completed' });

      return {
        runId: run.id,
        status: 'completed',
        ticket,
        selectedRepos: ctx.selectedRepos,
        decisions: ctx.decisions,
        spec: ctx.spec!,
        tasks: ctx.tasks,
        changeSets: [...ctx.changeSets.values()],
        enrichments: [...ctx.enrichments.values()],
        pullRequests: ctx.pullRequests,
        email,
      };
    } catch (err) {
      await this.ports.state.updateRun(run.id, { status: 'failed' });
      throw err;
    }
  }

  /**
   * Revert the flow of a previous run to one of its decisions, accept a
   * different alternative there, and re-run the flow from that point in a
   * new run linked via parentRunId. Decisions before the target are replayed
   * verbatim; everything downstream (later questions, spec, tasks, code,
   * PRs) is recomputed under the new answer.
   */
  async resumeFromDecision(input: ResumeInput): Promise<RunResult> {
    await this.ports.state.init();
    const parent = await this.ports.state.getRun(input.runId);
    if (!parent) throw new Error(`Run not found: ${input.runId}`);

    const decisions = await this.ports.state.listDecisions(input.runId);
    const target = decisions.find((d) => d.id === input.decisionId);
    if (!target) throw new Error(`Decision not found in run ${input.runId}: ${input.decisionId}`);
    if (!target.options.some((o) => o.id === input.optionId)) {
      throw new Error(`Decision ${input.decisionId} has no option '${input.optionId}'`);
    }

    const pinnedDecisions: PinnedDecision[] = decisions
      .filter((d) => d.seq < target.seq)
      .map((d) => ({
        seq: d.seq,
        question: d.question,
        options: d.options,
        acceptedOptionId: d.acceptedOptionId,
        acceptedBy: d.acceptedBy,
      }));
    pinnedDecisions.push({
      seq: target.seq,
      question: target.question,
      options: target.options,
      acceptedOptionId: input.optionId,
      acceptedBy: 'human',
    });

    this.log('resume', `Reverting run ${input.runId} to decision seq ${target.seq} with option '${input.optionId}'`);
    // Replay the ticket snapshot stored on the parent run — not the live
    // board — so the revert is faithful even if the ticket changed since.
    return this.execute(parent.ticket, { parentRunId: input.runId, pinnedDecisions });
  }

  private async stage(
    ctx: RunContext,
    name: EngineRun['stage'],
    fn: (ctx: RunContext) => Promise<void>,
  ): Promise<void> {
    await this.ports.state.updateRun(ctx.runId, { stage: name });
    this.log(name, 'stage started');
    await fn(ctx);
  }
}
