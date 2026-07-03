/**
 * LLM access port. The engine talks to a plain completion interface; the
 * production adapter targets AWS Bedrock (Claude Opus 4.8), tests use a
 * scripted mock.
 */
export interface LlmRequest {
  /**
   * Stable identifier of the engine stage issuing the request
   * (e.g. 'grill-me', 'write-a-prd'). Useful for routing in mocks,
   * observability and prompt caching. Never affects correctness.
   */
  tag: string;
  system?: string;
  prompt: string;
  maxTokens?: number;
  temperature?: number;
}

export interface LlmResponse {
  text: string;
}

export interface LlmPort {
  complete(request: LlmRequest): Promise<LlmResponse>;
}

/**
 * Complete a request and parse the response as JSON, tolerating markdown
 * code fences and surrounding prose.
 */
export async function completeJson<T>(llm: LlmPort, request: LlmRequest): Promise<T> {
  const response = await llm.complete(request);
  return parseJsonResponse<T>(response.text, request.tag);
}

export function parseJsonResponse<T>(text: string, tag: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced?.[1] ?? extractBracketed(text) ?? text;
  try {
    return JSON.parse(candidate.trim()) as T;
  } catch (err) {
    throw new Error(`LLM response for '${tag}' is not valid JSON: ${(err as Error).message}\n${text.slice(0, 500)}`);
  }
}

function extractBracketed(text: string): string | null {
  const start = text.search(/[[{]/);
  if (start === -1) return null;
  const open = text[start];
  const close = open === '{' ? '}' : ']';
  const end = text.lastIndexOf(close);
  if (end <= start) return null;
  return text.slice(start, end + 1);
}
