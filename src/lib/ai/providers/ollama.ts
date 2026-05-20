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

const OLLAMA_SUPPORTED_CAPABILITIES: ModelCapability[] = [
  'text-generation',
  'chat-completion',
  'streaming',
];

export class OllamaProvider implements ProviderAdapter {
  readonly name = 'ollama';
  readonly supportedCapabilities = OLLAMA_SUPPORTED_CAPABILITIES;

  private baseUrl: string;
  private defaultModel: string;
  private timeout: number;

  constructor() {
    this.baseUrl = process.env.OLLAMA_HOST || 'http://localhost:11434';
    this.defaultModel = 'llama3';
    this.timeout = 120000;
  }

  async initialize(config: ProviderConfig): Promise<void> {
    this.baseUrl = config.baseUrl || process.env.OLLAMA_HOST || 'http://localhost:11434';
    this.defaultModel = config.defaultModel || 'llama3';
    this.timeout = config.timeout || 120000;
  }

  supports(capability: ModelCapability): boolean {
    return this.supportedCapabilities.includes(capability);
  }

  async healthcheck(): Promise<HealthStatus> {
    const start = Date.now();
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(this.timeout),
      });

      if (!response.ok) {
        return {
          available: false,
          latency: Date.now() - start,
          error: `HTTP ${response.status}: ${response.statusText}`,
        };
      }

      const data = await response.json() as { version?: string };
      return {
        available: true,
        latency: Date.now() - start,
        version: data.version,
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

    const systemPrompt = messages.find((m) => m.role === 'system')?.content;

    const requestBody: Record<string, unknown> = {
      model,
      messages: messages.filter((m) => m.role !== 'system'),
      stream: false,
      options: {
        temperature: options.temperature ?? 0.7,
        top_p: options.topP,
        top_k: options.topK,
        num_predict: options.maxTokens,
        stop: options.stop,
      },
    };

    if (systemPrompt) {
      requestBody.system = systemPrompt;
    }

    const response = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(this.timeout),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: { message: response.statusText } }));
      throw new Error(error.error || `Ollama API error: ${response.status}`);
    }

    const data = await response.json() as {
      message: { content: string; role: string };
      done: boolean;
      total_duration?: number;
      prompt_eval_count?: number;
      eval_count?: number;
      model: string;
    };

    return {
      content: data.message?.content || '',
      finishReason: data.done ? 'stop' : 'error',
      usage: data.total_duration ? {
        promptTokens: data.prompt_eval_count || 0,
        completionTokens: data.eval_count || 0,
        totalTokens: (data.prompt_eval_count || 0) + (data.eval_count || 0),
      } : undefined,
      model: data.model,
    };
  }

  async *generateStream(
    options: GenerateOptions
  ): AsyncGenerator<{ content: string; done: boolean }> {
    const model = options.model || this.defaultModel;
    const messages = options.messages || [
      { role: 'user', content: options.prompt || '' },
    ];

    const systemPrompt = messages.find((m) => m.role === 'system')?.content;

    const requestBody: Record<string, unknown> = {
      model,
      messages: messages.filter((m) => m.role !== 'system'),
      stream: true,
      options: {
        temperature: options.temperature ?? 0.7,
        top_p: options.topP,
        top_k: options.topK,
        num_predict: options.maxTokens,
        stop: options.stop,
      },
    };

    if (systemPrompt) {
      requestBody.system = systemPrompt;
    }

    const response = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(this.timeout),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: { message: response.statusText } }));
      throw new Error(error.error || `Ollama API error: ${response.status}`);
    }

    if (!response.body) {
      throw new Error('Response body is null');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split('\n').filter(Boolean);

        for (const line of lines) {
          try {
            const parsed = JSON.parse(line) as {
              message?: { content?: string };
              done?: boolean;
            };
            const content = parsed.message?.content;
            if (content) {
              yield { content, done: parsed.done || false };
            }
            if (parsed.done) {
              return;
            }
          } catch {
            // Skip invalid JSON lines
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    yield { content: '', done: true };
  }

  async embed(options: EmbedOptions): Promise<EmbedResult> {
    const model = options.model || 'nomic-embed-text';
    const inputs = Array.isArray(options.input) ? options.input : [options.input];

    const embeddings: number[][] = [];

    for (const inputText of inputs) {
      const response = await fetch(`${this.baseUrl}/api/embeddings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          prompt: inputText,
        }),
        signal: AbortSignal.timeout(this.timeout),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: { message: response.statusText } }));
        throw new Error(error.error || `Ollama API error: ${response.status}`);
      }

      const data = await response.json() as { embedding: number[] };
      embeddings.push(data.embedding);
    }

    return {
      embeddings,
      model,
    };
  }

  async listModels(): Promise<string[]> {
    const response = await fetch(`${this.baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(this.timeout),
    });

    if (!response.ok) {
      throw new Error(`Ollama API error: ${response.status}`);
    }

    const data = await response.json() as { models?: Array<{ name: string }> };
    return data.models?.map((m) => m.name) || [];
  }
}
