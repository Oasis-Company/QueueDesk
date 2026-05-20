import type {
  ProviderAdapter,
  ProviderAdapterClass,
  GenerateOptions,
  GenerateResult,
  EmbedOptions,
  EmbedResult,
  RerankOptions,
  RerankResult,
  ModelCapability,
  ProviderConfig,
  HealthStatus,
} from './providers/types';

export interface AIGatewayConfig {
  providers: Array<{
    class: ProviderAdapterClass;
    config: ProviderConfig;
    priority: number;
  }>;
  defaultProvider?: string;
  fallbackProviders?: string[];
  maxRetries?: number;
  retryDelay?: number;
  requestTimeout?: number;
}

export interface ProviderInfo {
  adapter: ProviderAdapter;
  priority: number;
  healthy: boolean;
}

export interface RequestMetadata {
  requestId: string;
  provider: string;
  capability: ModelCapability;
  timestamp: number;
  retries: number;
}

export class AIGatewayError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly provider?: string,
    public readonly retryable?: boolean
  ) {
    super(message);
    this.name = 'AIGatewayError';
  }
}

export class AllProvidersFailedError extends AIGatewayError {
  constructor(
    message: string,
    public readonly attempts: Array<{ provider: string; error: string }>
  ) {
    super(message, 'ALL_PROVIDERS_FAILED');
  }
}

export class NoProviderAvailableError extends AIGatewayError {
  constructor(capability: ModelCapability) {
    super(`No provider available for capability: ${capability}`, 'NO_PROVIDER_AVAILABLE');
  }
}

export class AIGateway {
  private providers: Map<string, ProviderInfo> = new Map();
  private config: AIGatewayConfig;
  private pendingRequests: Map<string, Promise<unknown>> = new Map();
  private requestDeduplicationWindow = 5000;

  constructor(config: AIGatewayConfig) {
    this.config = {
      maxRetries: 3,
      retryDelay: 1000,
      requestTimeout: 60000,
      ...config,
    };
  }

  async initialize(): Promise<void> {
    const initPromises = this.config.providers.map(async ({ class: ProviderClass, config, priority }) => {
      const adapter = new ProviderClass();
      await adapter.initialize(config);
      const healthStatus = await this.checkHealthWithTimeout(adapter);
      this.providers.set(adapter.name, {
        adapter,
        priority,
        healthy: healthStatus.available,
      });
    });

    await Promise.all(initPromises);
  }

  private async checkHealthWithTimeout(adapter: ProviderAdapter): Promise<HealthStatus> {
    const timeout = this.config.requestTimeout || 60000;
    return Promise.race([
      adapter.healthcheck(),
      new Promise<HealthStatus>((resolve) =>
        setTimeout(() => resolve({ available: false, error: 'Healthcheck timeout' }), timeout)
      ),
    ]);
  }

  async generate(options: GenerateOptions & { capability?: ModelCapability }): Promise<GenerateResult & { metadata: RequestMetadata }> {
    const capability = options.capability || 'chat-completion';
    const requestId = this.generateRequestId(options);
    const deduplicationKey = this.getDeduplicationKey('generate', options);

    const existingRequest = this.getPendingRequest(deduplicationKey);
    if (existingRequest) {
      return existingRequest as Promise<GenerateResult & { metadata: RequestMetadata }>;
    }

    const requestPromise = this.executeWithFallback<GenerateResult>(
      capability,
      async (provider, retries) => {
        const result = await this.executeWithRetry(
          () => provider.generate(options),
          retries
        );
        return result;
      },
      requestId,
      capability
    );

    this.setPendingRequest(deduplicationKey, requestPromise);

    try {
      const result = await requestPromise;
      return {
        ...result,
        metadata: {
          requestId,
          provider: (await this.getMetadata(result)).provider,
          capability,
          timestamp: Date.now(),
          retries: 0,
        },
      };
    } finally {
      this.clearPendingRequest(deduplicationKey);
    }
  }

  async embed(options: EmbedOptions): Promise<EmbedResult & { metadata: RequestMetadata }> {
    const requestId = this.generateRequestId(options);
    const deduplicationKey = this.getDeduplicationKey('embed', options);

    const existingRequest = this.getPendingRequest(deduplicationKey);
    if (existingRequest) {
      return existingRequest as Promise<EmbedResult & { metadata: RequestMetadata }>;
    }

    const requestPromise = this.executeWithFallback<EmbedResult>(
      'embedding',
      async (provider) => {
        if (!provider.embed) {
          throw new AIGatewayError(
            `Provider ${provider.name} does not support embedding`,
            'CAPABILITY_NOT_SUPPORTED',
            provider.name
          );
        }
        return provider.embed(options);
      },
      requestId,
      'embedding'
    );

    this.setPendingRequest(deduplicationKey, requestPromise);

    try {
      const result = await requestPromise;
      return {
        ...result,
        metadata: {
          requestId,
          provider: (await this.getMetadata(result)).provider,
          capability: 'embedding',
          timestamp: Date.now(),
          retries: 0,
        },
      };
    } finally {
      this.clearPendingRequest(deduplicationKey);
    }
  }

  async rerank(options: RerankOptions): Promise<RerankResult & { metadata: RequestMetadata }> {
    const requestId = this.generateRequestId(options);
    const deduplicationKey = this.getDeduplicationKey('rerank', options);

    const existingRequest = this.getPendingRequest(deduplicationKey);
    if (existingRequest) {
      return existingRequest as Promise<RerankResult & { metadata: RequestMetadata }>;
    }

    const requestPromise = this.executeWithFallback<RerankResult>(
      'rerank',
      async (provider) => {
        if (!provider.rerank) {
          throw new AIGatewayError(
            `Provider ${provider.name} does not support reranking`,
            'CAPABILITY_NOT_SUPPORTED',
            provider.name
          );
        }
        return provider.rerank(options);
      },
      requestId,
      'rerank'
    );

    this.setPendingRequest(deduplicationKey, requestPromise);

    try {
      const result = await requestPromise;
      return {
        ...result,
        metadata: {
          requestId,
          provider: (await this.getMetadata(result)).provider,
          capability: 'rerank',
          timestamp: Date.now(),
          retries: 0,
        },
      };
    } finally {
      this.clearPendingRequest(deduplicationKey);
    }
  }

  private async executeWithFallback<T>(
    capability: ModelCapability,
    executor: (provider: ProviderAdapter, retries: number) => Promise<T>,
    requestId: string,
    requiredCapability: ModelCapability
  ): Promise<T> {
    const sortedProviders = this.getSortedProviders(requiredCapability);
    const availableProviders = sortedProviders.filter((p) => p.healthy);

    if (availableProviders.length === 0) {
      throw new NoProviderAvailableError(capability);
    }

    const attempts: Array<{ provider: string; error: string }> = [];
    const maxRetries = this.config.maxRetries || 3;

    for (const providerInfo of availableProviders) {
      for (let retry = 0; retry <= maxRetries; retry++) {
        try {
          const result = await executor(providerInfo.adapter, retry);
          return result;
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : 'Unknown error';
          const isRetryable = this.isRetryableError(error);

          attempts.push({ provider: providerInfo.adapter.name, error: errorMessage });

          if (!isRetryable || retry === maxRetries) {
            this.markProviderUnhealthy(providerInfo.adapter.name);
            break;
          }

          await this.delay(this.calculateRetryDelay(retry));
        }
      }
    }

    throw new AllProvidersFailedError(
      `All providers failed after ${attempts.length} attempts`,
      attempts
    );
  }

  private async executeWithRetry<T>(
    operation: () => Promise<T>,
    maxRetries: number
  ): Promise<T> {
    let lastError: Error | null = null;

    for (let i = 0; i <= maxRetries; i++) {
      try {
        return await operation();
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        if (!this.isRetryableError(error) || i === maxRetries) {
          throw lastError;
        }

        await this.delay(this.calculateRetryDelay(i));
      }
    }

    throw lastError;
  }

  private getSortedProviders(requiredCapability: ModelCapability): ProviderInfo[] {
    const matchingProviders: ProviderInfo[] = [];

    for (const [, providerInfo] of this.providers) {
      if (providerInfo.adapter.supports(requiredCapability)) {
        matchingProviders.push(providerInfo);
      }
    }

    if (this.config.defaultProvider) {
      const defaultProvider = matchingProviders.find(
        (p) => p.adapter.name === this.config.defaultProvider
      );
      if (defaultProvider) {
        return [
          defaultProvider,
          ...matchingProviders.filter((p) => p !== defaultProvider),
        ];
      }
    }

    return matchingProviders.sort((a, b) => b.priority - a.priority);
  }

  private isRetryableError(error: unknown): boolean {
    if (error instanceof AIGatewayError) {
      return error.retryable ?? true;
    }

    if (error instanceof Error) {
      const retryablePatterns = [
        /timeout/i,
        /rate limit/i,
        /too many requests/i,
        /service unavailable/i,
        /gateway timeout/i,
        /bad gateway/i,
        /network/i,
        /ECONNREFUSED/i,
        /ETIMEDOUT/i,
      ];
      return retryablePatterns.some((pattern) => pattern.test(error.message));
    }

    return true;
  }

  private calculateRetryDelay(attempt: number): number {
    const baseDelay = this.config.retryDelay || 1000;
    const exponentialDelay = baseDelay * Math.pow(2, attempt);
    const jitter = Math.random() * 0.3 * exponentialDelay;
    return Math.min(exponentialDelay + jitter, 30000);
  }

  private markProviderUnhealthy(name: string): void {
    const providerInfo = this.providers.get(name);
    if (providerInfo) {
      providerInfo.healthy = false;
    }
  }

  async healthcheck(): Promise<Map<string, HealthStatus>> {
    const results = new Map<string, HealthStatus>();

    for (const [name, providerInfo] of this.providers) {
      const status = await this.checkHealthWithTimeout(providerInfo.adapter);
      providerInfo.healthy = status.available;
      results.set(name, status);
    }

    return results;
  }

  async refreshProvider(name: string): Promise<boolean> {
    const providerInfo = this.providers.get(name);
    if (!providerInfo) {
      return false;
    }

    const status = await this.checkHealthWithTimeout(providerInfo.adapter);
    providerInfo.healthy = status.available;
    return status.available;
  }

  getProvider(name: string): ProviderAdapter | undefined {
    return this.providers.get(name)?.adapter;
  }

  listProviders(): string[] {
    return Array.from(this.providers.keys());
  }

  listHealthyProviders(): string[] {
    return Array.from(this.providers.entries())
      .filter(([, info]) => info.healthy)
      .map(([name]) => name);
  }

  private generateRequestId(options: unknown): string {
    const hash = this.hashOptions(options);
    return `req_${Date.now()}_${hash}`;
  }

  private hashOptions(options: unknown): string {
    const str = JSON.stringify(options);
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(36);
  }

  private getDeduplicationKey(method: string, options: unknown): string {
    const optionsHash = this.hashOptions(options);
    return `${method}:${optionsHash}`;
  }

  private getPendingRequest(key: string): Promise<unknown> | undefined {
    const pending = this.pendingRequests.get(key);
    if (pending) {
      const age = Date.now() - (pending as { timestamp: number }).timestamp;
      if (age < this.requestDeduplicationWindow) {
        return pending;
      }
      this.pendingRequests.delete(key);
    }
    return undefined;
  }

  private setPendingRequest(key: string, promise: Promise<unknown>): void {
    const wrapped = promise.then((result) => {
      this.pendingRequests.delete(key);
      return result;
    }) as Promise<unknown> & { timestamp: number };
    wrapped.timestamp = Date.now();
    this.pendingRequests.set(key, wrapped);

    setTimeout(() => {
      this.pendingRequests.delete(key);
    }, this.requestDeduplicationWindow);
  }

  private clearPendingRequest(key: string): void {
    this.pendingRequests.delete(key);
  }

  private async getMetadata(result: unknown): Promise<{ provider: string }> {
    return { provider: 'unknown' };
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

export interface AIGatewayFactoryOptions {
  defaultProvider?: string;
  fallbackProviders?: string[];
  maxRetries?: number;
  retryDelay?: number;
  requestTimeout?: number;
}

export function createAIGateway(
  providers: Array<{
    class: ProviderAdapterClass;
    config: ProviderConfig;
    priority: number;
  }>,
  options?: AIGatewayFactoryOptions
): AIGateway {
  const gateway = new AIGateway({
    providers,
    ...options,
  });
  return gateway;
}
