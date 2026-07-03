import { describe, expect, it } from 'vitest';
import { BedrockLlmClient, defaultConfig, parseJsonResponse, resolveConfig } from '../src/index.js';

describe('resolveConfig', () => {
  it('applies defaults and honors overrides', () => {
    expect(resolveConfig()).toEqual(defaultConfig);
    const custom = resolveConfig({ maxTddAttempts: 5, branchPrefix: 'ai/' });
    expect(custom.maxTddAttempts).toBe(5);
    expect(custom.branchPrefix).toBe('ai/');
    expect(custom.maxGrillQuestions).toBe(defaultConfig.maxGrillQuestions);
  });
});

describe('parseJsonResponse', () => {
  it('parses plain JSON, fenced JSON, and JSON wrapped in prose', () => {
    expect(parseJsonResponse<{ a: number }>('{"a":1}', 't').a).toBe(1);
    expect(parseJsonResponse<{ a: number }>('```json\n{"a":2}\n```', 't').a).toBe(2);
    expect(parseJsonResponse<{ a: number }>('Sure! Here it is: {"a":3} Hope that helps.', 't').a).toBe(3);
  });

  it('throws a tagged error on garbage', () => {
    expect(() => parseJsonResponse('not json at all', 'grill-me')).toThrow(/grill-me/);
  });
});

describe('BedrockLlmClient', () => {
  it('builds an Anthropic messages body and extracts the text blocks', async () => {
    const seen: { modelId: string; body: string }[] = [];
    const client = new BedrockLlmClient(
      async (input) => {
        seen.push(input);
        return JSON.stringify({ content: [{ type: 'text', text: 'hello from bedrock' }] });
      },
      { modelId: 'anthropic.claude-opus-4-8' },
    );

    const response = await client.complete({ tag: 'grill-me', prompt: 'ping', maxTokens: 42 });
    expect(response.text).toBe('hello from bedrock');
    expect(seen).toHaveLength(1);
    expect(seen[0]!.modelId).toBe('anthropic.claude-opus-4-8');
    const body = JSON.parse(seen[0]!.body);
    expect(body.max_tokens).toBe(42);
    expect(body.messages).toEqual([{ role: 'user', content: 'ping' }]);
    expect(body.anthropic_version).toBe('bedrock-2023-05-31');
  });
});
