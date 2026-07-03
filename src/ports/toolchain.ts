import type { Language } from '../domain/types.js';
import type { Workspace } from './repos.js';

export interface TestRunOutcome {
  passed: boolean;
  output: string;
}

/**
 * Build/test tooling. When the toolchain supports a repo's language the
 * engine runs a real TDD red→green loop; otherwise it writes code plus unit
 * tests and defers execution to CI.
 */
export interface ToolchainPort {
  supports(language: Language): Promise<boolean>;
  runTests(workspace: Workspace): Promise<TestRunOutcome>;
}
