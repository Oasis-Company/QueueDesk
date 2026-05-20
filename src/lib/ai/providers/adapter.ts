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

export interface ProviderAdapter {
  readonly name: string;
  readonly supportedCapabilities: ModelCapability[];

  initialize(config: ProviderConfig): Promise<void>;
  supports(capability: ModelCapability): boolean;
  healthcheck(): Promise<HealthStatus>;

  generate(options: GenerateOptions): Promise<GenerateResult>;
  generateStream?(
    options: GenerateOptions
  ): AsyncGenerator<{ content: string; done: boolean }>;

  embed?(options: EmbedOptions): Promise<EmbedResult>;
  rerank?(options: RerankOptions): Promise<RerankResult>;

  listModels?(): Promise<string[]>;
}

export interface ProviderAdapterClass {
  new (): ProviderAdapter;
}
