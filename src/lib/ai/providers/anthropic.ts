import type { ProviderAdapter } from './adapter';
import type {
  GenerateOptions,
  GenerateResult,
  HealthStatus,
  ProviderConfig,
  ModelCapability,
} from './types';

const ANTHROPIC_SUPPORTED_CAPABILITIES: ModelCapability[] = [
  'text-generation',
  'chat-completion',
  'streaming',
  'function-calling',
  'vision',
];

export class AnthropicProvider implements ProviderAdapter {
  readonly name = 'anthropic';
  readonly supportedCapabilities = ANTHROPIC_SUPPORTED_CAPABILITIES;

  private apiKey: string;
  private baseUrl: string;
  private defaultModel: string;
  private timeout: number;

  constructor() {
    this.apiKey = '';
    this.baseUrl = 'https://api.anthropic.com/v1';
    this.defaultModel = 'claude-sonnet-4-20250514';
    this.timeout = 120000;
  }

  async initialize(config: ProviderConfig): Promise<void> {
    this.apiKey = config.apiKey || process.env.ANTHROPIC_API_KEY || '';
    this.baseUrl = config.baseUrl || 'https://api.anthropic.com/v1';
    this.defaultModel = config.defaultModel || 'claude-sonnet-4-20250514';
    this.timeout = config.timeout || 120000;

    if (!this.apiKey) {
      throw new Error('Anthropic API key is required');
    }
  }

  supports(capability: ModelCapability): boolean {
    return this.supportedCapabilities.includes(capability);
  }

  async healthcheck(): Promise<HealthStatus> {
    const start = Date.now();
    try {
      const response = await fetch(`${this.baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model: this.defaultModel,
          max_tokens: 1,
          messages: [{ role: 'user', content: 'ping' }],
        }),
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

    const systemPrompt = options.messages?.[0]?.role === 'system'
      ? messages[0].content
      : undefined;

    const anthropicMessages = systemPrompt
      ? messages.slice(1)
      : messages;

    const requestBody: Record<string, unknown> = {
      model,
      messages: anthropicMessages.map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      })),
      temperature: options.temperature ?? 1.0,
      max_tokens: options.maxTokens || 4096,
    };

    if (systemPrompt) {
      requestBody.system = systemPrompt;
    }

    if (options.topP) {
      requestBody.top_p = options.topP;
    }

    if (options.stop) {
      requestBody.stop_sequences = Array.isArray(options.stop) ? options.stop : [options.stop];
    }

    if (options.functions && options.functions.length > 0) {
      requestBody.tools = options.functions.map((f) => ({
        name: f.name,
        description: f.description,
        input_schema: f.parameters,
      }));
    }

    const response = await fetch(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(this.timeout),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: { message: response.statusText } }));
      throw new Error(error.error?.message || `Anthropic API error: ${response.status}`);
    }

    const data = await response.json() as {
      content: Array<{ type: string; text?: string; name?: string; input?: Record<string, unknown> }>;
      stop_reason: string;
      usage: { input_tokens: number; output_tokens: number };
      model: string;
    };

    const textContent = data.content.find((c) => c.type === 'text');
    const toolUseContent = data.content.find((c) => c.type === 'tool_use');

    return {
      content: textContent?.text || '',
      finishReason: this.mapStopReason(data.stop_reason),
      usage: {
        promptTokens: data.usage.input_tokens,
        completionTokens: data.usage.output_tokens,
        totalTokens: data.usage.input_tokens + data.usage.output_tokens,
      },
      model: data.model,
      functionCall: toolUseContent ? {
        name: toolUseContent.name || '',
        arguments: JSON.stringify(toolUseContent.input || {}),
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

    const systemPrompt = options.messages?.[0]?.role === 'system'
      ? messages[0].content
      : undefined;

    const anthropicMessages = systemPrompt
      ? messages.slice(1)
      : messages;

    const requestBody: Record<string, unknown> = {
      model,
      messages: anthropicMessages.map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      })),
      temperature: options.temperature ?? 1.0,
      max_tokens: options.maxTokens || 4096,
      stream: true,
    };

    if (systemPrompt) {
      requestBody.system = systemPrompt;
    }

    if (options.topP) {
      requestBody.top_p = options.topP;
    }

    if (options.stop) {
      requestBody.stop_sequences = Array.isArray(options.stop) ? options.stop : [options.stop];
    }

    const response = await fetch(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(this.timeout),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: { message: response.statusText } }));
      throw new Error(error.error?.message || `Anthropic API error: ${response.status}`);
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

            try {
              const parsed = JSON.parse(data) as {
                type: string;
                content_block?: { type: string; text?: string };
                delta?: { text?: string; type?: string };
              };

              if (parsed.type === 'content_block_delta') {
                const text = parsed.delta?.text;
                if (text) {
                  yield { content: text, done: false };
                }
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

  private mapStopReason(reason: string): GenerateResult['finishReason'] {
    switch (reason) {
      case 'end_turn':
      case 'stop_sequence':
        return 'stop';
      case 'max_tokens':
        return 'length';
      case 'content_filter':
        return 'content_filter';
      default:
        return 'error';
    }
  }
}
