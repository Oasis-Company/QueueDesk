export type EmailProvider = 'resend' | 'mailgun' | 'postmark' | 'ses' | 'unknown';

export type EmailParseStatus = 'queued' | 'parsing' | 'parsed' | 'threading' | 'ticket_created' | 'error';

export type EmailDirection = 'inbound' | 'outbound';

export type EmailErrorClass = 'transient' | 'permanent' | 'malware' | 'ambiguous';

export type EmailThreadResolution = 'dedupe' | 'append' | 'reopen' | 'followup' | 'create';

export type EmailMessageStatus = 'pending' | 'assigned' | 'closed';

export type EmailDLQStatus = 'pending' | 'retrying' | 'resolved' | 'discarded';

export type EmailDLQSourceTable = 'inbound_email_event' | 'outbound_email_log';

export type OutboundEmailStatus = 'pending' | 'sent' | 'delivered' | 'bounced' | 'failed';

export interface EmailHeaders {
  messageId?: string;
  references?: string[];
  inReplyTo?: string;
  threadId?: string;
  returnPath?: string;
  received?: string[];
  date?: string;
  from?: string;
  to?: string;
  cc?: string[];
  bcc?: string[];
  subject?: string;
  [key: string]: string | string[] | undefined;
}

export interface EmailBody {
  text?: string;
  html?: string;
}

export interface EmailAttachment {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  disposition?: string;
  contentId?: string;
  url?: string;
  checksum?: string;
}

export interface NormalizedEmail {
  messageId: string;
  provider: EmailProvider;
  direction: EmailDirection;
  from: EmailAddress;
  to: EmailAddress[];
  cc?: EmailAddress[];
  bcc?: EmailAddress[];
  subject: string;
  body: EmailBody;
  headers: EmailHeaders;
  attachments: EmailAttachment[];
  inReplyTo?: string;
  references?: string[];
  threadId?: string;
  timestamp: Date;
  rawContent?: string;
}

export interface EmailAddress {
  name?: string;
  address: string;
}

export interface InboundEmailEvent {
  id: string;
  tenantId: string;
  provider: string;
  messageId: string;
  dedupeKey: string;
  fromAddress: string;
  toAddress: string;
  subject?: string;
  rawPayload: Record<string, unknown>;
  parseStatus: EmailParseStatus;
  parseError?: string;
  metadata: Record<string, unknown>;
  receivedAt: Date;
  processedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface EmailMessageRef {
  id: string;
  tenantId: string;
  inboundEventId: string;
  ticketId?: string;
  queueId?: string;
  fromAddress: string;
  toAddress: string;
  subject?: string;
  bodyText?: string;
  bodyHtml?: string;
  attachments: EmailAttachment[];
  headers: EmailHeaders;
  referencesHeader?: string;
  inReplyTo?: string;
  threadId?: string;
  status: EmailMessageStatus;
  routingScore?: number;
  routingReason?: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export interface OutboundEmailLog {
  id: string;
  tenantId: string;
  provider: string;
  messageId?: string;
  ticketId?: string;
  messageRefId?: string;
  fromAddress: string;
  toAddress: string;
  subject: string;
  bodyText?: string;
  bodyHtml?: string;
  templateId?: string;
  templateData: Record<string, unknown>;
  status: OutboundEmailStatus;
  providerResponse?: Record<string, unknown>;
  sentAt?: Date;
  deliveredAt?: Date;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export interface EmailDLQEntry {
  id: string;
  tenantId: string;
  sourceTable: EmailDLQSourceTable;
  sourceId: string;
  provider: string;
  errorType: string;
  errorMessage: string;
  errorDetails: Record<string, unknown>;
  retryCount: number;
  maxRetries: number;
  nextRetryAt?: Date;
  status: EmailDLQStatus;
  resolvedAt?: Date;
  resolvedBy?: string;
  resolutionNotes?: string;
  originalPayload?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export interface EmailThread {
  threadId: string;
  tenantId: string;
  messages: EmailMessageRef[];
  resolvedAt?: Date;
  resolution?: EmailThreadResolution;
}

export interface EmailRoutingDecision {
  ticketId?: string;
  queueId?: string;
  score: number;
  reasoning: string;
  threadResolution: EmailThreadResolution;
}

export interface EmailParseResult {
  success: boolean;
  normalizedEmail?: NormalizedEmail;
  parseStatus: EmailParseStatus;
  error?: {
    code: string;
    message: string;
    class: EmailErrorClass;
  };
  metadata: Record<string, unknown>;
}

export interface EmailWebhookPayload {
  provider: EmailProvider;
  messageId: string;
  from: string;
  to: string | string[];
  subject?: string;
  timestamp: number;
  rawContent?: string;
  headers?: Record<string, string | string[]>;
  attachments?: Array<{
    filename: string;
    contentType: string;
    content?: string;
    url?: string;
  }>;
}

export interface DatabaseInboundEmailEvent {
  id: string;
  tenant_id: string;
  provider: string;
  message_id: string;
  dedupe_key: string;
  from_address: string;
  to_address: string;
  subject?: string;
  raw_payload: Record<string, unknown>;
  parse_status: string;
  parse_error?: string;
  metadata: Record<string, unknown>;
  received_at: string;
  processed_at?: string;
  created_at: string;
  updated_at: string;
}

export interface DatabaseEmailMessageRef {
  id: string;
  tenant_id: string;
  inbound_event_id: string;
  ticket_id?: string;
  queue_id?: string;
  from_address: string;
  to_address: string;
  subject?: string;
  body_text?: string;
  body_html?: string;
  attachments: Record<string, unknown>;
  headers: Record<string, unknown>;
  references_header?: string;
  in_reply_to?: string;
  thread_id?: string;
  status: string;
  routing_score?: number;
  routing_reason?: string;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface DatabaseOutboundEmailLog {
  id: string;
  tenant_id: string;
  provider: string;
  message_id?: string;
  ticket_id?: string;
  message_ref_id?: string;
  from_address: string;
  to_address: string;
  subject: string;
  body_text?: string;
  body_html?: string;
  template_id?: string;
  template_data: Record<string, unknown>;
  status: string;
  provider_response?: Record<string, unknown>;
  sent_at?: string;
  delivered_at?: string;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface DatabaseEmailDLQ {
  id: string;
  tenant_id: string;
  source_table: string;
  source_id: string;
  provider: string;
  error_type: string;
  error_message: string;
  error_details: Record<string, unknown>;
  retry_count: number;
  max_retries: number;
  next_retry_at?: string;
  status: string;
  resolved_at?: string;
  resolved_by?: string;
  resolution_notes?: string;
  original_payload?: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface EmailServiceConfig {
  provider: EmailProvider;
  apiKey?: string;
  webhookSecret?: string;
  fromAddress: string;
  replyToAddress?: string;
  region?: string;
}

export interface EmailDeliveryResult {
  success: boolean;
  messageId?: string;
  providerResponse?: Record<string, unknown>;
  error?: {
    code: string;
    message: string;
    transient: boolean;
  };
}
