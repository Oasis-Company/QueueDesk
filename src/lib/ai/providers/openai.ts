import type { ProviderAdapter } from './adapter';
import type {
  GenerateOptions,
  GenerateResult,
  EmbedOptions,
  EmbedResult,
  RerankOptions,
  RerankResult,
  HealthStatus,
  ProviderConfig,
  ModelCapability,
} from './types';

const OPENAI_SUPPORTED_CAPABILITIES: ModelCapability[] = [
  'text-generation',
  'chat-completion',
  'streaming',
  'function-calling',
  'vision',
  'embedding',
];

export class OpenAIProvider implements ProviderAdapter {
  readonly name = 'openai';
  readonly supportedCapabilities = OPENAI_SUPPORTED_CAPABILITIES;

  private apiKey: string;
  private baseUrl: string;
  private organization?: string;
  private defaultModel: string;
  private timeout: number;

  constructor() {
    this.apiKey = '';
    this.baseUrl = 'https://api.openai.com/v1';
    this.defaultModel = 'gpt-4o';
    this.timeout = 60000;
  }

  async initialize(config: ProviderConfig): Promise<void> {
    this.apiKey = config.apiKey || process.env.OPENAI_API_KEY || '';
    this.baseUrl = config.baseUrl || 'https://api.openai.com/v1';
    this.organization = config.organization;
    this.defaultModel = config.defaultModel || 'gpt-4o';
    this.timeout = config.timeout || 60000;

    if (!this.apiKey) {
      throw new Error('OpenAI API key is required');
    }
  }

  supports(capability: ModelCapability): boolean {
    return this.supportedCapabilities.includes(capability);
  }

  async healthcheck(): Promise<HealthStatus> {
    const start = Date.now();
    try {
      const response = await fetch(`${this.baseUrl}/models`, {
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          ...(this.organization && { 'OpenAI-Organization': this.organization }),
        },
        signal: AbortSignal.timeout(this.timeout),
      });

      if (!response.ok) {
        return {
          available: false,
          latency: Date.now() - start,
          error: `HTTP ${response.status}: ${response.statusText}`,
        };
      }

      return {
        available: true,
        latency: Date.now() - start,
      };
    } catch (error) {
      return {
        available: false,
        latency: Date.now() - start,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  async generate(options: GenerateOptions): Promise<GenerateResult> {
    const model = options.model || this.defaultModel;
    const messages = options.messages || [
      { role: 'user', content: options.prompt || '' },
    ];

    const requestBody: Record<string, unknown> = {
      model,
      messages,
      temperature: options.temperature ?? 0.7,
      max_tokens: options.maxTokens,
      top_p: options.topP,
      frequency_penalty: options.frequencyPenalty,
      presence_penalty: options.presencePenalty,
      stop: options.stop,
    };

    if (options.functions && options.functions.length > 0) {
      requestBody.functions = options.functions;
      if (options.responseFormat?.type === 'json_object') {
        requestBody.response_format = { type: 'json_object' };
      }
    }

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
        ...(this.organization && { 'OpenAI-Organization': this.organization }),
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(this.timeout),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: { message: response.statusText } }));
      throw new Error(error.error?.message || `OpenAI API error: ${response.status}`);
    }

    const data = await response.json() as {
      choices: Array<{
        message: { content: string | null; function_call?: { name: string; arguments: string } };
        finish_reason: string;
      }>;
      usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
      model: string;
    };

    const choice = data.choices[0];
    return {
      content: choice.message.content || '',
      finishReason: (choice.finish_reason as GenerateResult['finishReason']) || 'stop',
      usage: data.usage ? {
        promptTokens: data.usage.prompt_tokens,
        completionTokens: data.usage.completion_tokens,
        totalTokens: data.usage.total_tokens,
      } : undefined,
      model: data.model,
      functionCall: choice.message.function_call ? {
        name: choice.message.function_call.name,
        arguments: choice.message.function_call.arguments,
      } : undefined,
    };
  }

  async *generateStream(
    options: GenerateOptions
  ): AsyncGenerator<{ content: string; done: boolean }> {
    const model = options.model || this.defaultModel;
    const messages = options.messages || [
      { role: 'user', content: options.prompt || '' },
    ];

    const requestBody: Record<string, unknown> = {
      model,
      messages,
      temperature: options.temperature ?? 0.7,
      max_tokens: options.maxTokens,
      top_p: options.topP,
      stream: true,
    };

    if (options.functions && options.functions.length > 0) {
      requestBody.functions = options.functions;
    }

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
        ...(this.organization && { 'OpenAI-Organization': this.organization }),
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(this.timeout),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: { message: response.statusText } }));
      throw new Error(error.error?.message || `OpenAI API error: ${response.status}`);
    }

    if (!response.body) {
      throw new Error('Response body is null');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = line.slice(6);
            if (data === '[DONE]') {
              yield { content: '', done: true };
              return;
            }

            try {
              const parsed = JSON.parse(data) as {
                choices?: Array<{ delta?: { content?: string }; finish_reason?: string }>;
              };
              const content = parsed.choices?.[0]?.delta?.content;
              if (content) {
                yield { content, done: false };
              }
            } catch {
              // Skip invalid JSON lines
            }
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    yield { content: '', done: true };
  }

  async embed(options: EmbedOptions): Promise<EmbedResult> {
    const model = options.model || 'text-embedding-3-large';
    const input = Array.isArray(options.input) ? options.input : [options.input];

    const requestBody: Record<string, unknown> = {
      model,
      input,
    };

    if (options.encodingFormat) {
      requestBody.encoding_format = options.encodingFormat;
    }
    if (options.dimensions) {
      requestBody.dimensions = options.dimensions;
    }

    const response = await fetch(`${this.baseUrl}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
        ...(this.organization && { 'OpenAI-Organization': this.organization }),
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(this.timeout),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: { message: response.statusText } }));
      throw new Error(error.error?.message || `OpenAI API error: ${response.status}`);
    }

    const data = await response.json() as {
      data: Array<{ embedding: number[] }>;
      model: string;
      usage?: { prompt_tokens: number; total_tokens: number };
    };

    return {
      embeddings: data.data.map((d) => d.embedding),
      model: data.model,
      usage: data.usage ? {
        promptTokens: data.usage.prompt_tokens,
        totalTokens: data.usage.total_tokens,
      } : undefined,
    };
  }

  async rerank(options: RerankOptions): Promise<RerankResult> {
    const model = options.model || 'rerank-3';

    const requestBody: Record<string, unknown> = {
      model,
      query: options.query,
      documents: options.documents,
      top_n: options.topN || 10,
      return_documents: options.returnDocuments ?? true,
    };

    const response = await fetch(`${this.baseUrl}/rerank`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
        ...(this.organization && { 'OpenAI-Organization': this.organization }),
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(this.timeout),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: { message: response.statusText } }));
      throw new Error(error.error?.message || `OpenAI API error: ${response.status}`);
    }

    const data = await response.json() as {
      results: Array<{
        index: number;
        document?: string;
        relevance_score: number;
      }>;
      model: string;
    };

    return {
      results: data.results.map((r) => ({
        index: r.index,
        document: r.document,
        relevanceScore: r.relevance_score,
      })),
      model: data.model,
    };
  }

  async listModels(): Promise<string[]> {
    const response = await fetch(`${this.baseUrl}/models`, {
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        ...(this.organization && { 'OpenAI-Organization': this.organization }),
      },
      signal: AbortSignal.timeout(this.timeout),
    });

    if (!response.ok) {
      throw new Error(`OpenAI API error: ${response.status}`);
    }

    const data = await response.json() as { data: Array<{ id: string }> };
    return data.data.map((m) => m.id);
  }
}
