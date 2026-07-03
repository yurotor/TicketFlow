import type { Language } from '../../domain/types.js';
import type { Workspace } from '../../ports/repos.js';
import type { TestRunOutcome, ToolchainPort } from '../../ports/toolchain.js';

/**
 * Fake build/test tooling with real red→green semantics, driven by content
 * markers that the scripted LLM emits:
 *   - a test file containing  `REQUIRE_BEHAVIOR:<token>` requires
 *   - some file containing    `PROVIDE_BEHAVIOR:<token>`.
 * Tests fail while an expected implementation is missing and pass once it
 * exists, so the engine's TDD loop is exercised for real.
 */
export class MockToolchain implements ToolchainPort {
  constructor(private readonly supportedLanguages: Language[] = ['typescript', 'javascript']) {}

  async supports(language: Language): Promise<boolean> {
    return this.supportedLanguages.includes(language);
  }

  async runTests(workspace: Workspace): Promise<TestRunOutcome> {
    const contents: string[] = [];
    for (const path of await workspace.listFiles()) {
      contents.push(await workspace.readFile(path));
    }
    const all = contents.join('\n');
    const expected = [...all.matchAll(/REQUIRE_BEHAVIOR:([A-Za-z0-9_-]+)/g)].map((m) => m[1]!);
    if (expected.length === 0) {
      return { passed: true, output: 'No tests detected.' };
    }
    const missing = [...new Set(expected)].filter((token) => !all.includes(`PROVIDE_BEHAVIOR:${token}`));
    return missing.length === 0
      ? { passed: true, output: `${expected.length} test(s) passed.` }
      : { passed: false, output: `FAIL: missing implementation for: ${missing.join(', ')}` };
  }
}
