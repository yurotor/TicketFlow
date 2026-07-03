/**
 * Knowledge Base access. The KB is pre-built from the repos by a separate
 * artifact (see docs/knowledge-base.md and the build-kb skill); the engine
 * only reads it. All methods may return null when the KB has no answer —
 * the engine degrades gracefully to raw repo context.
 */
export interface ServiceMapEntry {
  repoName: string;
  role: string;
  dependsOn: string[];
}

export interface KnowledgeBasePort {
  isAvailable(): Promise<boolean>;
  /** 2-3 paragraph system overview. */
  systemOverview(): Promise<string | null>;
  /** Which repos exist, their roles, and who talks to whom. */
  serviceMap(): Promise<ServiceMapEntry[] | null>;
  /** Deep summary of one repo (purpose, APIs, entities, conventions). */
  repoSummary(repoName: string): Promise<string | null>;
}
