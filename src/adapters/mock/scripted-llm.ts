/**
 * Deterministic LLM stand-in. Routes on request.tag and derives plausible
 * outputs from the machine-readable <context> block that the engine embeds
 * in every prompt, so tests exercise real data flow end-to-end.
 *
 * Individual tags can be overridden per test to script alternative behaviors
 * (e.g. an implementation that never turns the tests green).
 */
import type { LlmPort, LlmRequest, LlmResponse } from '../../ports/llm.js';
import { extractContext } from '../../engine/prompts.js';

export type TagHandler = (request: LlmRequest) => string;

interface TicketCtx {
  id: string;
  title: string;
  description: string;
  comments: { body: string }[];
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Marker token linking a generated test to its implementation (see MockToolchain). */
export function implToken(repoName: string, taskTitle: string): string {
  return slugify(`${repoName}-${taskTitle}`);
}

const TEST_EXTENSIONS: Record<string, (slug: string) => string> = {
  typescript: (slug) => `tests/${slug}.test.ts`,
  javascript: (slug) => `tests/${slug}.test.js`,
  python: (slug) => `tests/test_${slug.replace(/-/g, '_')}.py`,
  csharp: (slug) => `Tests/${slug}.Tests.cs`,
  java: (slug) => `src/test/java/${slug}.java`,
  go: (slug) => `${slug}_test.go`,
};

const IMPL_EXTENSIONS: Record<string, (slug: string) => string> = {
  typescript: (slug) => `src/${slug}.ts`,
  javascript: (slug) => `src/${slug}.js`,
  python: (slug) => `${slug.replace(/-/g, '_')}.py`,
  csharp: (slug) => `${slug}.cs`,
  java: (slug) => `src/main/java/${slug}.java`,
  go: (slug) => `${slug}.go`,
};

export class ScriptedLlmClient implements LlmPort {
  readonly calls: LlmRequest[] = [];
  private readonly handlers: Map<string, TagHandler>;

  constructor(overrides: Record<string, TagHandler> = {}) {
    this.handlers = new Map(Object.entries({ ...defaultHandlers(), ...overrides }));
  }

  override(tag: string, handler: TagHandler): void {
    this.handlers.set(tag, handler);
  }

  callsFor(tag: string): LlmRequest[] {
    return this.calls.filter((c) => c.tag === tag);
  }

  async complete(request: LlmRequest): Promise<LlmResponse> {
    this.calls.push(request);
    const handler = this.handlers.get(request.tag);
    if (!handler) throw new Error(`ScriptedLlmClient has no handler for tag '${request.tag}'`);
    return { text: handler(request) };
  }
}

function ticketText(ticket: TicketCtx): string {
  return [ticket.title, ticket.description, ...ticket.comments.map((c) => c.body)]
    .join(' ')
    .toLowerCase();
}

function defaultHandlers(): Record<string, TagHandler> {
  return {
    'select-repos': (request) => {
      const ctx = extractContext<{ ticket: TicketCtx; candidateRepos: string[] }>(request.prompt);
      const text = ticketText(ctx.ticket);
      const matched = ctx.candidateRepos.filter((name) =>
        name
          .toLowerCase()
          .split(/[-_.]/)
          .some((token) => token.length > 2 && text.includes(token)),
      );
      const recommended = matched.length > 0 ? matched : ctx.candidateRepos.slice(0, 1);
      const alternative =
        recommended.length === ctx.candidateRepos.length
          ? recommended.slice(0, 1)
          : [...ctx.candidateRepos];
      return JSON.stringify({
        question: 'Which repositories are impacted by this ticket?',
        options: [
          {
            id: 'repos-recommended',
            answer: recommended.join(', '),
            reasoning: 'These repos are named or implied by the ticket text and service map.',
            recommended: true,
            repos: recommended,
          },
          {
            id: 'repos-alternative',
            answer: alternative.join(', '),
            reasoning: 'Broader/narrower blast radius in case the ticket text is misleading.',
            recommended: false,
            repos: alternative,
          },
        ],
      });
    },

    'grill-me': (request) => {
      const ctx = extractContext<{ ticket: TicketCtx; maxQuestions: number }>(request.prompt);
      const questions = [
        {
          question: `How should failures in "${ctx.ticket.title}" be surfaced to callers?`,
          options: [
            {
              id: 'q1-typed-errors',
              answer: 'Fail fast with typed errors propagated to the caller',
              reasoning: 'Callers already handle typed errors; silent fallbacks hide corruption.',
              recommended: true,
            },
            {
              id: 'q1-log-continue',
              answer: 'Log the failure and continue with a fallback value',
              reasoning: 'Maximizes availability at the cost of correctness guarantees.',
              recommended: false,
            },
          ],
        },
        {
          question: 'Must existing consumers keep working unchanged?',
          options: [
            {
              id: 'q2-additive',
              answer: 'Yes — additive, backward-compatible change only',
              reasoning: 'No coordinated release is scheduled for downstream consumers.',
              recommended: true,
            },
            {
              id: 'q2-breaking',
              answer: 'No — breaking change with a version bump',
              reasoning: 'Cleaner API surface if consumers can migrate now.',
              recommended: false,
            },
          ],
        },
        {
          question: 'What should the tests focus on?',
          options: [
            {
              id: 'q3-behavioral',
              answer: 'Behavioral tests through public interfaces',
              reasoning: 'Survive refactors; test what the system does, not how.',
              recommended: true,
            },
            {
              id: 'q3-e2e-only',
              answer: 'End-to-end integration tests only',
              reasoning: 'Highest fidelity but slow and brittle in CI.',
              recommended: false,
            },
          ],
        },
      ];
      return JSON.stringify({ questions: questions.slice(0, ctx.maxQuestions) });
    },

    'write-a-prd': (request) => {
      const ctx = extractContext<{
        ticket: TicketCtx;
        decisions: { seq: number; question: string; accepted: string }[];
      }>(request.prompt);
      return [
        '## Problem Statement',
        `${ctx.ticket.description}`,
        '',
        '## Solution',
        `Implement "${ctx.ticket.title}" as described, honoring every accepted decision below.`,
        '',
        '## User Stories',
        `1. As a customer, I want ${ctx.ticket.title.toLowerCase()}, so that my problem is solved end-to-end.`,
        '2. As a support engineer, I want the new behavior to be observable, so that I can diagnose issues quickly.',
        '3. As a reviewer, I want the change documented with reasoning, so that I can approve it confidently.',
        '',
        '## Implementation Decisions',
        ...ctx.decisions.map((d) => `- ${d.question} → **${d.accepted}**`),
        '',
        '## Testing Decisions',
        '- Good tests verify external behavior through public interfaces, not implementation details.',
        '- Every task ships with unit tests; TDD is used where local tooling exists.',
        '',
        '## Out of Scope',
        '- Anything not required by the ticket or the accepted decisions.',
        '',
        '## Further Notes',
        `- Generated by TicketFlow for ticket ${ctx.ticket.id}.`,
      ].join('\n');
    },

    'prd-to-issues': (request) => {
      const ctx = extractContext<{ ticket: TicketCtx; selectedRepos: string[] }>(request.prompt);
      const tasks = ctx.selectedRepos.map((repo, i) => ({
        title: `Implement ${ctx.ticket.title} in ${repo}`,
        description: `Tracer-bullet slice delivering the end-to-end behavior of "${ctx.ticket.title}" inside ${repo}.`,
        type: 'AFK',
        blockedBy: i === 0 ? [] : [i],
        acceptanceCriteria: [
          `The behavior described in the PRD is reachable end-to-end in ${repo}`,
          'Unit tests cover the new behavior through public interfaces',
        ],
        userStories: [1, 3],
        repoNames: [repo],
      }));
      return JSON.stringify({ tasks });
    },

    'tdd-write-test': (request) => {
      const ctx = extractContext<{ task: { title: string }; repo: string; language: string }>(request.prompt);
      const token = implToken(ctx.repo, ctx.task.title);
      const path = (TEST_EXTENSIONS[ctx.language] ?? TEST_EXTENSIONS['typescript']!)(token);
      return JSON.stringify({
        files: [
          {
            path,
            content: `// Behavioral test for: ${ctx.task.title}\n// REQUIRE_BEHAVIOR:${token}\n`,
          },
        ],
      });
    },

    'tdd-implement': implementHandler,
    'tdd-fix': implementHandler,

    'write-code': (request) => {
      const ctx = extractContext<{ task: { title: string }; repo: string; language: string }>(request.prompt);
      const token = implToken(ctx.repo, ctx.task.title);
      const implPath = (IMPL_EXTENSIONS[ctx.language] ?? IMPL_EXTENSIONS['typescript']!)(token);
      const testPath = (TEST_EXTENSIONS[ctx.language] ?? TEST_EXTENSIONS['typescript']!)(token);
      return JSON.stringify({
        files: [
          { path: implPath, content: `# Implementation of: ${ctx.task.title}\n# PROVIDE_BEHAVIOR:${token}\n` },
          { path: testPath, content: `# Unit tests for: ${ctx.task.title}\n# REQUIRE_BEHAVIOR:${token}\n` },
        ],
        notes: [`Unit tests written for '${ctx.task.title}'; CI will execute them.`],
      });
    },
  };
}

function implementHandler(request: LlmRequest): string {
  const ctx = extractContext<{ task: { title: string }; repo: string; language: string }>(request.prompt);
  const token = implToken(ctx.repo, ctx.task.title);
  const path = (IMPL_EXTENSIONS[ctx.language] ?? IMPL_EXTENSIONS['typescript']!)(token);
  return JSON.stringify({
    files: [
      { path, content: `// Minimal implementation for: ${ctx.task.title}\n// PROVIDE_BEHAVIOR:${token}\n` },
    ],
    notes: [],
  });
}
