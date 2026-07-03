/**
 * Prompt builders for each pipeline stage. Prompts embed the essence of the
 * corresponding skills (grill-me, write-a-prd, prd-to-issues, tdd) adapted
 * for autonomous execution, plus a machine-readable <context> JSON block that
 * both real models and scripted mocks can consume.
 */
import type {
  DecisionRecord,
  RepoRef,
  Spec,
  TaskItem,
  Ticket,
} from '../domain/types.js';

export interface RepoContext {
  repo: RepoRef;
  files: string[];
  excerpts: { path: string; content: string }[];
  kbSummary?: string;
}

export function contextBlock(data: unknown): string {
  return `\n<context>\n${JSON.stringify(data)}\n</context>\n`;
}

export function extractContext<T>(prompt: string): T {
  const match = prompt.match(/<context>\s*([\s\S]*?)\s*<\/context>/);
  if (!match || match[1] === undefined) {
    throw new Error('Prompt has no <context> block');
  }
  return JSON.parse(match[1]) as T;
}

function ticketSummary(ticket: Ticket): Record<string, unknown> {
  return {
    id: ticket.id,
    title: ticket.title,
    description: ticket.description,
    comments: ticket.comments,
    labels: ticket.labels,
    metadata: ticket.metadata,
  };
}

function decisionSummaries(decisions: DecisionRecord[]) {
  return decisions.map((d) => ({
    seq: d.seq,
    question: d.question,
    accepted: d.options.find((o) => o.id === d.acceptedOptionId)?.answer ?? '',
  }));
}

export function selectReposPrompt(input: {
  ticket: Ticket;
  candidates: RepoRef[];
  kbOverview?: string;
  serviceMap?: unknown;
}): string {
  return [
    'You are analyzing a board ticket to decide which repositories are impacted.',
    'Return JSON: {"question": string, "options": [{"id": string, "answer": string, "reasoning": string, "recommended": boolean, "repos": string[]}]}.',
    'Exactly one option must be recommended. Include at least one plausible alternative repo set so a reviewer can revert this decision later.',
    contextBlock({
      ticket: ticketSummary(input.ticket),
      candidateRepos: input.candidates.map((r) => r.name),
      kbOverview: input.kbOverview ?? null,
      serviceMap: input.serviceMap ?? null,
    }),
  ].join('\n');
}

export function grillPrompt(input: {
  ticket: Ticket;
  repoContexts: RepoContext[];
  priorDecisions: DecisionRecord[];
  maxQuestions: number;
}): string {
  return [
    'Interview mode (grill-me skill, autonomous variant): interrogate this ticket relentlessly against the actual code,',
    'walking down each branch of the design tree and resolving dependencies between decisions one by one.',
    'Only ask questions that CANNOT be answered by the repository context below — if the code answers it, do not ask.',
    'For each question provide 2-4 answer options with reasoning, and mark exactly one option as recommended.',
    `Ask at most ${input.maxQuestions} questions, ordered so earlier answers unlock later questions.`,
    'Return JSON: {"questions": [{"question": string, "options": [{"id": string, "answer": string, "reasoning": string, "recommended": boolean}]}]}.',
    contextBlock({
      ticket: ticketSummary(input.ticket),
      repos: input.repoContexts.map((rc) => ({
        name: rc.repo.name,
        files: rc.files,
        excerpts: rc.excerpts,
        kbSummary: rc.kbSummary ?? null,
      })),
      alreadyDecided: decisionSummaries(input.priorDecisions),
      maxQuestions: input.maxQuestions,
    }),
  ].join('\n');
}

export function prdPrompt(input: {
  ticket: Ticket;
  decisions: DecisionRecord[];
  repoContexts: RepoContext[];
}): string {
  return [
    'Write a PRD (write-a-prd skill) for this ticket. The interview already happened: the accepted decisions below are binding.',
    'Use exactly this markdown template with these headings:',
    '## Problem Statement / ## Solution / ## User Stories (long numbered list, "As a <actor>, I want <feature>, so that <benefit>")',
    '/ ## Implementation Decisions / ## Testing Decisions / ## Out of Scope / ## Further Notes.',
    'Do NOT include specific file paths or code snippets. Return only the markdown document.',
    contextBlock({
      ticket: ticketSummary(input.ticket),
      decisions: decisionSummaries(input.decisions),
      repos: input.repoContexts.map((rc) => ({ name: rc.repo.name, kbSummary: rc.kbSummary ?? null })),
    }),
  ].join('\n');
}

export function tasksPrompt(input: {
  ticket: Ticket;
  spec: Spec;
  selectedRepos: RepoRef[];
}): string {
  return [
    'Break this PRD into independently-grabbable work items (prd-to-issues skill) using tracer-bullet vertical slices.',
    'Each slice must cut through ALL integration layers end-to-end and be demoable/verifiable on its own. Prefer many thin slices.',
    'Mark slices AFK (no human needed) or HITL (needs human decision); prefer AFK. List blockers by slice number (1-based).',
    'Return JSON: {"tasks": [{"title": string, "description": string, "type": "AFK"|"HITL", "blockedBy": number[],',
    '"acceptanceCriteria": string[], "userStories": number[], "repoNames": string[]}]}.',
    'repoNames must be a subset of the selected repos.',
    contextBlock({
      ticket: ticketSummary(input.ticket),
      prd: input.spec.markdown,
      selectedRepos: input.selectedRepos.map((r) => r.name),
    }),
  ].join('\n');
}

export interface CodeGenContext {
  ticket: Ticket;
  task: TaskItem;
  repo: RepoRef;
  language: string;
  files: string[];
  excerpts: { path: string; content: string }[];
  decisions: DecisionRecord[];
}

function codeContext(input: CodeGenContext) {
  return {
    ticket: ticketSummary(input.ticket),
    task: {
      title: input.task.title,
      description: input.task.description,
      acceptanceCriteria: input.task.acceptanceCriteria,
    },
    repo: input.repo.name,
    language: input.language,
    files: input.files,
    excerpts: input.excerpts,
    decisions: decisionSummaries(input.decisions),
  };
}

export function tddWriteTestPrompt(input: CodeGenContext): string {
  return [
    'TDD RED step (tdd skill): write ONE failing test for the next behavior of this task — a tracer bullet through the public interface.',
    'Test observable behavior, not implementation details. Do not write the implementation yet.',
    'Return JSON: {"files": [{"path": string, "content": string}]}.',
    contextBlock(codeContext(input)),
  ].join('\n');
}

export function tddImplementPrompt(input: CodeGenContext): string {
  return [
    'TDD GREEN step (tdd skill): write the MINIMAL implementation to make the failing test pass. No speculative features.',
    'Return JSON: {"files": [{"path": string, "content": string}], "notes": string[]}.',
    contextBlock(codeContext(input)),
  ].join('\n');
}

export function tddFixPrompt(input: CodeGenContext & { failureOutput: string }): string {
  return [
    'TDD: tests are still failing. Analyze the failure output and fix the implementation (never weaken the test).',
    'Return JSON: {"files": [{"path": string, "content": string}], "notes": string[]}.',
    contextBlock({ ...codeContext(input), failureOutput: input.failureOutput }),
  ].join('\n');
}

export function writeCodePrompt(input: CodeGenContext): string {
  return [
    'No local toolchain is available for this language, so CI will run the tests.',
    'Write the implementation AND thorough unit tests for this task in one pass.',
    'Tests must verify behavior through public interfaces only.',
    'Return JSON: {"files": [{"path": string, "content": string}], "notes": string[]}.',
    contextBlock(codeContext(input)),
  ].join('\n');
}
