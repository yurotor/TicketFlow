import type { Language, PullRequestInfo, RepoRef } from '../domain/types.js';

/**
 * A local working copy of one repo. Provides file access plus the minimal
 * git-shaped operations the engine needs. The production adapter wraps a real
 * clone on disk; tests use an in-memory filesystem.
 */
export interface Workspace {
  readonly repo: RepoRef;
  /** Logical root path of the working copy. */
  readonly root: string;
  listFiles(): Promise<string[]>;
  readFile(path: string): Promise<string>;
  writeFile(path: string, content: string): Promise<void>;
  deleteFile(path: string): Promise<void>;
  /** Best-effort dominant language of the repo (drives toolchain selection). */
  detectLanguage(): Promise<Language>;
  createBranch(name: string): Promise<void>;
  commit(message: string): Promise<void>;
  push(): Promise<void>;
}

export interface CreatePullRequestInput {
  repo: RepoRef;
  branch: string;
  baseBranch: string;
  title: string;
  description: string;
  reviewers: string[];
}

/**
 * Repo hosting access (Azure DevOps in production): enumerate candidate
 * repos, clone/update working copies, open pull requests.
 */
export interface RepoHostPort {
  /** All repos the engine may consider relevant for a ticket. */
  listRepos(): Promise<RepoRef[]>;
  /** Clone the repo into the local root, or update it if already present. */
  cloneOrUpdate(repo: RepoRef): Promise<Workspace>;
  createPullRequest(input: CreatePullRequestInput): Promise<PullRequestInfo>;
}
