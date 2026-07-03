/**
 * AWS Bedrock adapter for LlmPort, targeting Anthropic Claude models
 * (Claude Opus 4.8 by default via EngineConfig.modelId).
 *
 * The AWS SDK is not a dependency of this package: the adapter takes a
 * `BedrockInvoker` function, so the production environment supplies the real
 * SDK call (see createAwsSdkInvoker) and tests can supply a fake.
 */
import type { LlmPort, LlmRequest, LlmResponse } from '../../ports/llm.js';

/** Sends a raw Anthropic-messages request body to Bedrock and returns the raw response body. */
export type BedrockInvoker = (input: { modelId: string; body: string }) => Promise<string>;

export interface BedrockLlmOptions {
  modelId: string;
  defaultMaxTokens?: number;
  defaultTemperature?: number;
  anthropicVersion?: string;
}

export class BedrockLlmClient implements LlmPort {
  constructor(
    private readonly invoker: BedrockInvoker,
    private readonly options: BedrockLlmOptions,
  ) {}

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const body = JSON.stringify({
      anthropic_version: this.options.anthropicVersion ?? 'bedrock-2023-05-31',
      max_tokens: request.maxTokens ?? this.options.defaultMaxTokens ?? 8192,
      temperature: request.temperature ?? this.options.defaultTemperature ?? 0,
      ...(request.system ? { system: request.system } : {}),
      messages: [{ role: 'user', content: request.prompt }],
      metadata: { user_id: `ticketflow:${request.tag}` },
    });
    const raw = await this.invoker({ modelId: this.options.modelId, body });
    const parsed = JSON.parse(raw) as { content?: { type: string; text?: string }[] };
    const text = (parsed.content ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('');
    return { text };
  }
}

/**
 * Builds an invoker backed by @aws-sdk/client-bedrock-runtime. The SDK is
 * imported dynamically so this package has no hard AWS dependency; install
 * the SDK in the target environment before using this.
 */
export async function createAwsSdkInvoker(clientConfig: Record<string, unknown> = {}): Promise<BedrockInvoker> {
  let sdk: {
    BedrockRuntimeClient: new (config: Record<string, unknown>) => {
      send: (command: unknown) => Promise<{ body: Uint8Array }>;
    };
    InvokeModelCommand: new (input: { modelId: string; body: string; contentType: string; accept: string }) => unknown;
  };
  try {
    sdk = (await import('@aws-sdk/client-bedrock-runtime' as string)) as typeof sdk;
  } catch {
    throw new Error(
      'createAwsSdkInvoker requires @aws-sdk/client-bedrock-runtime — install it in the target environment, or provide your own BedrockInvoker.',
    );
  }
  const client = new sdk.BedrockRuntimeClient(clientConfig);
  return async ({ modelId, body }) => {
    const response = await client.send(
      new sdk.InvokeModelCommand({ modelId, body, contentType: 'application/json', accept: 'application/json' }),
    );
    return new TextDecoder().decode(response.body);
  };
}
