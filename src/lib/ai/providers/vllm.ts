import type { ProviderAdapter } from './adapter';
import type {
  GenerateOptions,
  GenerateResult,
  EmbedOptions,
  EmbedResult,
  HealthStatus,
  ProviderConfig,
  ModelCapability,
} from './types';

const VLLM_SUPPORTED_CAPABILITIES: ModelCapability[] = [
  'text-generation',
  'chat-completion',
  'streaming',
  'function-calling',
];

export class VLLMProvider implements ProviderAdapter {
  readonly name = 'vllm';
  readonly supportedCapabilities = VLLM_SUPPORTED_CAPABILITIES;

  private apiKey: string;
  private baseUrl: string;
  private defaultModel: string;
  private timeout: number;
  private maxRetries: number;

  constructor() {
    this.apiKey = '';
    this.baseUrl = process.env.VLLM_HOST || 'http://localhost:8000/v1';
    this.defaultModel = '';
    this.timeout = 120000;
    this.maxRetries = 3;
  }

  async initialize(config: ProviderConfig): Promise<void> {
    this.apiKey = config.apiKey || process.env.VLLM_API_KEY || 'dummy';
    this.baseUrl = config.baseUrl || process.env.VLLM_HOST || 'http://localhost:8000/v1';
    this.defaultModel = config.defaultModel || '';
    this.timeout = config.timeout || 120000;
    this.maxRetries = config.maxRetries || 3;
  }

  supports(capability: ModelCapability): boolean {
    return this.supportedCapabilities.includes(capability);
  }

  async healthcheck(): Promise<HealthStatus> {
    const start = Date.now();
    try {
      const response = await fetch(`${this.baseUrl}/models`, {
        headers: this.getHeaders(),
        signal: AbortSignal.timeout(this.timeout),
      });

      if (!response.ok) {
        return {
          available: false,
          latency: Date.now() - start,
          error: `HTTP ${response.status}: ${response.statusText}`,
        };
      }

      const data = await response.json() as { model?: string };
      return {
        available: true,
        latency: Date.now() - start,
        version: data.model,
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

    if (!model) {
      throw new Error('Model is required for vLLM');
    }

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
    }

    const response = await this.requestWithRetry(
      `${this.baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(requestBody),
      }
    );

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

    if (!model) {
      throw new Error('Model is required for vLLM');
    }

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

    const response = await this.requestWithRetry(
      `${this.baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(requestBody),
      }
    );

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
    const model = options.model || 'embedder';
    const input = Array.isArray(options.input) ? options.input : [options.input];

    const embeddings: number[][] = [];

    for (const text of input) {
      const response = await this.requestWithRetry(
        `${this.baseUrl}/embeddings`,
        {
          method: 'POST',
          headers: this.getHeaders(),
          body: JSON.stringify({
            model,
            input: text,
          }),
        }
      );

      const data = await response.json() as {
        data?: Array<{ embedding: number[] }>;
      };

      if (data.data && data.data.length > 0) {
        embeddings.push(data.data[0].embedding);
      }
    }

    return {
      embeddings,
      model,
    };
  }

  async listModels(): Promise<string[]> {
    const response = await fetch(`${this.baseUrl}/models`, {
      headers: this.getHeaders(),
      signal: AbortSignal.timeout(this.timeout),
    });

    if (!response.ok) {
      throw new Error(`vLLM API error: ${response.status}`);
    }

    const data = await response.json() as { data?: Array<{ id: string }> };
    return data.data?.map((m) => m.id) || [];
  }

  private getHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (this.apiKey) {
      headers['Authorization'] = `Bearer ${this.apiKey}`;
    }

    return headers;
  }

  private async requestWithRetry(
    url: string,
    options: RequestInit,
    retries = this.maxRetries
  ): Promise<Response> {
    let lastError: Error | null = null;

    for (let i = 0; i < retries; i++) {
      try {
        const response = await fetch(url, {
          ...options,
          signal: AbortSignal.timeout(this.timeout),
        });

        if (response.ok || response.status !== 500) {
          return response;
        }

        lastError = new Error(`HTTP ${response.status}`);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error('Unknown error');
      }

      if (i < retries - 1) {
        await new Promise((resolve) => setTimeout(resolve, Math.pow(2, i) * 100));
      }
    }

    throw lastError || new Error('Max retries exceeded');
  }
}
