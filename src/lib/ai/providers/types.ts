export type ModelCapability =
  | 'text-generation'
  | 'chat-completion'
  | 'streaming'
  | 'function-calling'
  | 'vision'
  | 'embedding'
  | 'rerank';

export interface GenerateOptions {
  model?: string;
  messages?: Array<{ role: string; content: string }>;
  prompt?: string;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  topK?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  stop?: string | string[];
  stream?: boolean;
  functions?: Array<{
    name: string;
    description?: string;
    parameters: Record<string, unknown>;
  }>;
  responseFormat?: { type: 'json_object' | 'text' };
}

export interface GenerateResult {
  content: string;
  finishReason: 'stop' | 'length' | 'content_filter' | 'error';
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  model?: string;
  functionCall?: {
    name: string;
    arguments: string;
  };
}

export interface EmbedOptions {
  model?: string;
  input: string | string[];
  encodingFormat?: 'float' | 'base64';
  dimensions?: number;
}

export interface EmbedResult {
  embeddings: number[][];
  model: string;
  usage?: {
    promptTokens: number;
    totalTokens: number;
  };
}

export interface RerankOptions {
  model?: string;
  query: string;
  documents: string[];
  topN?: number;
  returnDocuments?: boolean;
}

export interface RerankResult {
  results: Array<{
    index: number;
    document?: string;
    relevanceScore: number;
  }>;
  model: string;
}

export interface HealthStatus {
  available: boolean;
  latency?: number;
  error?: string;
  version?: string;
}

export interface ProviderConfig {
  apiKey?: string;
  baseUrl?: string;
  organization?: string;
  defaultModel?: string;
  timeout?: number;
  maxRetries?: number;
}
