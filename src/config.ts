/**
 * Engine configuration. Everything that reasonably varies between
 * environments is parametrized here with sensible defaults.
 */
export interface EngineConfig {
  /**
   * Bedrock model id used by the LLM adapter. Placeholder default —
   * replace with your environment's Claude Opus 4.8 Bedrock model id.
   */
  modelId: string;
  /** Max grilling questions asked per run (beyond the repo-selection decision). */
  maxGrillQuestions: number;
  /** Max red→green attempts per task before marking it needs-attention. */
  maxTddAttempts: number;
  /** PR branches are named `${branchPrefix}${ticketId}`. */
  branchPrefix: string;
  /** Fallback base branch when a repo doesn't declare one. */
  baseBranch: string;
  /**
   * When true (default), the recommended answer of each grilling question is
   * accepted automatically, leaving the alternatives as a trail. When false
   * the engine still records decisions the same way but callers are expected
   * to drive resumeFromDecision for overrides.
   */
  autoAcceptDecisions: boolean;
  /** Used when a ticket carries no reviewers. */
  defaultReviewers: string[];
  emailFrom: string;
  /** Consult the Knowledge Base (if a KB port is provided and available). */
  useKnowledgeBase: boolean;
  /** Max files sampled from each repo when building LLM context. */
  maxContextFilesPerRepo: number;
  /** Max tokens requested per LLM completion. */
  maxLlmTokens: number;
}

export const defaultConfig: EngineConfig = {
  modelId: 'anthropic.claude-opus-4-8', // replace with the real Bedrock model id in your env
  maxGrillQuestions: 8,
  maxTddAttempts: 3,
  branchPrefix: 'ticketflow/',
  baseBranch: 'main',
  autoAcceptDecisions: true,
  defaultReviewers: [],
  emailFrom: 'ticketflow@noreply.local',
  useKnowledgeBase: true,
  maxContextFilesPerRepo: 30,
  maxLlmTokens: 8192,
};

export function resolveConfig(overrides: Partial<EngineConfig> = {}): EngineConfig {
  return { ...defaultConfig, ...overrides };
}
