import type { Language, PullRequestInfo, RepoRef } from '../../domain/types.js';
import type { CreatePullRequestInput, RepoHostPort, Workspace } from '../../ports/repos.js';

export interface FakeRepo {
  ref: RepoRef;
  files: Record<string, string>;
}

const EXTENSION_LANGUAGES: Record<string, Language> = {
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.py': 'python',
  '.cs': 'csharp',
  '.java': 'java',
  '.go': 'go',
};

export class InMemoryWorkspace implements Workspace {
  readonly root: string;
  branch: string | null = null;
  pushed = false;
  readonly commits: { message: string }[] = [];
  private readonly files: Map<string, string>;

  constructor(
    readonly repo: RepoRef,
    files: Record<string, string>,
  ) {
    this.root = `/repos/${repo.name}`;
    this.files = new Map(Object.entries(files));
  }

  async listFiles(): Promise<string[]> {
    return [...this.files.keys()].sort();
  }

  async readFile(path: string): Promise<string> {
    const content = this.files.get(path);
    if (content === undefined) throw new Error(`File not found in ${this.repo.name}: ${path}`);
    return content;
  }

  async writeFile(path: string, content: string): Promise<void> {
    this.files.set(path, content);
  }

  async deleteFile(path: string): Promise<void> {
    this.files.delete(path);
  }

  async detectLanguage(): Promise<Language> {
    const counts = new Map<Language, number>();
    for (const path of this.files.keys()) {
      const ext = path.slice(path.lastIndexOf('.'));
      const language = EXTENSION_LANGUAGES[ext];
      if (language) counts.set(language, (counts.get(language) ?? 0) + 1);
    }
    let best: Language = 'unknown';
    let bestCount = 0;
    for (const [language, count] of counts) {
      if (count > bestCount) {
        best = language;
        bestCount = count;
      }
    }
    return best;
  }

  async createBranch(name: string): Promise<void> {
    this.branch = name;
  }

  async commit(message: string): Promise<void> {
    this.commits.push({ message });
  }

  async push(): Promise<void> {
    if (!this.branch) throw new Error(`push() before createBranch() in ${this.repo.name}`);
    this.pushed = true;
  }
}

/** In-memory Azure DevOps stand-in: repos, clones and pull requests. */
export class InMemoryRepoHost implements RepoHostPort {
  readonly workspaces = new Map<string, InMemoryWorkspace>();
  readonly createdPullRequests: PullRequestInfo[] = [];
  private readonly repos: FakeRepo[];
  private prCounter = 0;

  constructor(repos: FakeRepo[]) {
    this.repos = repos;
  }

  async listRepos(): Promise<RepoRef[]> {
    return this.repos.map((r) => r.ref);
  }

  async cloneOrUpdate(repo: RepoRef): Promise<Workspace> {
    const existing = this.workspaces.get(repo.name);
    if (existing) return existing; // "update" is a no-op for the in-memory copy
    const source = this.repos.find((r) => r.ref.name === repo.name);
    if (!source) throw new Error(`Unknown repo: ${repo.name}`);
    const workspace = new InMemoryWorkspace(repo, { ...source.files });
    this.workspaces.set(repo.name, workspace);
    return workspace;
  }

  async createPullRequest(input: CreatePullRequestInput): Promise<PullRequestInfo> {
    const id = `${++this.prCounter}`;
    const pr: PullRequestInfo = {
      id,
      repoName: input.repo.name,
      url: `${input.repo.remoteUrl}/pullrequest/${id}`,
      title: input.title,
      description: input.description,
      branch: input.branch,
      baseBranch: input.baseBranch,
      reviewers: input.reviewers,
    };
    this.createdPullRequests.push(pr);
    return pr;
  }
}
