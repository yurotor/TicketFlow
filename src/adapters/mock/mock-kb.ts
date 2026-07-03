import type { KnowledgeBasePort, ServiceMapEntry } from '../../ports/kb.js';

export interface KbFixture {
  systemOverview: string;
  serviceMap: ServiceMapEntry[];
  repoSummaries: Record<string, string>;
}

/**
 * In-memory Knowledge Base stand-in. In production the KB is generated from
 * the repos by the build-kb pre-processor (see docs/knowledge-base.md) and an
 * adapter reads its wiki/manifest files.
 */
export class MockKnowledgeBase implements KnowledgeBasePort {
  constructor(private readonly fixture: KbFixture | null = null) {}

  async isAvailable(): Promise<boolean> {
    return this.fixture !== null;
  }

  async systemOverview(): Promise<string | null> {
    return this.fixture?.systemOverview ?? null;
  }

  async serviceMap(): Promise<ServiceMapEntry[] | null> {
    return this.fixture?.serviceMap ?? null;
  }

  async repoSummary(repoName: string): Promise<string | null> {
    return this.fixture?.repoSummaries[repoName] ?? null;
  }
}
