-- QueueDesk Email Tables Migration
-- Creates email event tracking, message references, outbound logs, and DLQ tables
-- Version: 003
-- Created: 2026-05-18

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================
-- INBOUND EMAIL EVENT TABLE
-- Stores incoming email webhook events from various providers
-- ============================================
CREATE TABLE inbound_email_event (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('ses', 'mailgun', 'sendgrid')),
    message_id TEXT NOT NULL,
    dedupe_key TEXT NOT NULL,
    from_address TEXT NOT NULL,
    to_address TEXT NOT NULL,
    subject TEXT,
    raw_payload JSONB NOT NULL,
    parse_status TEXT NOT NULL DEFAULT 'queued' CHECK (parse_status IN ('queued', 'processing', 'parsed', 'failed')),
    parse_error TEXT,
    metadata JSONB DEFAULT '{}',
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE inbound_email_event IS 'Stores incoming email webhook events from email providers (SES, Mailgun, SendGrid)';
COMMENT ON COLUMN inbound_email_event.dedupe_key IS 'Unique key to prevent duplicate email processing';
COMMENT ON COLUMN inbound_email_event.parse_status IS 'Processing status: queued -> processing -> parsed/failed';

-- ============================================
-- EMAIL MESSAGE REFERENCE TABLE
-- Links processed emails to tickets/queues for routing
-- ============================================
CREATE TABLE email_message_ref (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    inbound_event_id UUID NOT NULL REFERENCES inbound_email_event(id) ON DELETE CASCADE,
    ticket_id UUID REFERENCES tickets(id) ON DELETE SET NULL,
    queue_id UUID REFERENCES queues(id) ON DELETE SET NULL,
    from_address TEXT NOT NULL,
    to_address TEXT NOT NULL,
    subject TEXT,
    body_text TEXT,
    body_html TEXT,
    attachments JSONB DEFAULT '[]',
    headers JSONB DEFAULT '{}',
    references_header TEXT,
    in_reply_to TEXT,
    thread_id TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'assigned', 'closed')),
    routing_score DECIMAL(5,4),
    routing_reason TEXT,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE email_message_ref IS 'Processed email messages linked to tickets and queues';
COMMENT ON COLUMN email_message_ref.routing_score IS 'AI-calculated routing confidence score (0.0 - 1.0)';

-- ============================================
-- OUTBOUND EMAIL LOG TABLE
-- Tracks all outbound emails sent through email providers
-- ============================================
CREATE TABLE outbound_email_log (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('ses', 'mailgun', 'sendgrid')),
    message_id TEXT,
    ticket_id UUID REFERENCES tickets(id) ON DELETE SET NULL,
    message_ref_id UUID REFERENCES email_message_ref(id) ON DELETE SET NULL,
    from_address TEXT NOT NULL,
    to_address TEXT NOT NULL,
    subject TEXT NOT NULL,
    body_text TEXT,
    body_html TEXT,
    template_id TEXT,
    template_data JSONB DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'delivered', 'bounced', 'failed')),
    provider_response JSONB,
    sent_at TIMESTAMPTZ,
    delivered_at TIMESTAMPTZ,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE outbound_email_log IS 'Audit log for all outbound emails sent through email providers';
COMMENT ON COLUMN outbound_email_log.template_id IS 'Email template identifier if using templated emails';

-- ============================================
-- EMAIL DLQ (DEAD LETTER QUEUE) TABLE
-- Stores failed email events for retry/review
-- ============================================
CREATE TABLE email_dlq (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    source_table TEXT NOT NULL CHECK (source_table IN ('inbound_email_event', 'outbound_email_log')),
    source_id UUID NOT NULL,
    provider TEXT NOT NULL CHECK (provider IN ('ses', 'mailgun', 'sendgrid')),
    error_type TEXT NOT NULL,
    error_message TEXT NOT NULL,
    error_details JSONB DEFAULT '{}',
    retry_count INTEGER NOT NULL DEFAULT 0,
    max_retries INTEGER NOT NULL DEFAULT 3,
    next_retry_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'retrying', 'resolved', 'discarded')),
    resolved_at TIMESTAMPTZ,
    resolved_by UUID REFERENCES users(id) ON DELETE SET NULL,
    resolution_notes TEXT,
    original_payload JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE email_dlq IS 'Dead letter queue for failed email events requiring manual intervention';
COMMENT ON COLUMN email_dlq.source_table IS 'Original table where the failed record resides';
COMMENT ON COLUMN email_dlq.error_type IS 'Categorized error type (e.g., validation_error, provider_error, parse_error)';

-- ============================================
-- INDEXES
-- ============================================

-- inbound_email_event indexes
CREATE INDEX idx_inbound_event_tenant_id ON inbound_email_event(tenant_id);
CREATE INDEX idx_inbound_event_provider ON inbound_email_event(provider);
CREATE INDEX idx_inbound_event_dedupe_key ON inbound_email_event(tenant_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE UNIQUE INDEX idx_inbound_event_dedupe_unique ON inbound_email_event(tenant_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX idx_inbound_event_parse_status ON inbound_email_event(tenant_id, parse_status);
CREATE INDEX idx_inbound_event_received_at ON inbound_email_event(tenant_id, received_at DESC);
CREATE INDEX idx_inbound_event_from_address ON inbound_email_event(tenant_id, from_address);

-- email_message_ref indexes
CREATE INDEX idx_message_ref_tenant_id ON email_message_ref(tenant_id);
CREATE INDEX idx_message_ref_inbound_event_id ON email_message_ref(inbound_event_id);
CREATE INDEX idx_message_ref_ticket_id ON email_message_ref(ticket_id) WHERE ticket_id IS NOT NULL;
CREATE INDEX idx_message_ref_queue_id ON email_message_ref(queue_id) WHERE queue_id IS NOT NULL;
CREATE INDEX idx_message_ref_status ON email_message_ref(tenant_id, status);
CREATE INDEX idx_message_ref_from_address ON email_message_ref(tenant_id, from_address);
CREATE INDEX idx_message_ref_thread_id ON email_message_ref(tenant_id, thread_id) WHERE thread_id IS NOT NULL;
CREATE INDEX idx_message_ref_created_at ON email_message_ref(tenant_id, created_at DESC);

-- outbound_email_log indexes
CREATE INDEX idx_outbound_log_tenant_id ON outbound_email_log(tenant_id);
CREATE INDEX idx_outbound_log_provider ON outbound_email_log(provider);
CREATE INDEX idx_outbound_log_message_id ON outbound_email_log(tenant_id, message_id) WHERE message_id IS NOT NULL;
CREATE INDEX idx_outbound_log_ticket_id ON outbound_email_log(ticket_id) WHERE ticket_id IS NOT NULL;
CREATE INDEX idx_outbound_log_status ON outbound_email_log(tenant_id, status);
CREATE INDEX idx_outbound_log_sent_at ON outbound_email_log(tenant_id, sent_at DESC);

-- email_dlq indexes
CREATE INDEX idx_email_dlq_tenant_id ON email_dlq(tenant_id);
CREATE INDEX idx_email_dlq_source ON email_dlq(source_table, source_id);
CREATE INDEX idx_email_dlq_status ON email_dlq(tenant_id, status);
CREATE INDEX idx_email_dlq_error_type ON email_dlq(tenant_id, error_type);
CREATE INDEX idx_email_dlq_next_retry ON email_dlq(tenant_id, next_retry_at) WHERE status = 'pending' AND next_retry_at IS NOT NULL;
CREATE INDEX idx_email_dlq_created_at ON email_dlq(tenant_id, created_at DESC);

-- ============================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================

-- Enable RLS on all tables
ALTER TABLE inbound_email_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_message_ref ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbound_email_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_dlq ENABLE ROW LEVEL SECURITY;

-- inbound_email_event policies
CREATE POLICY tenant_isolation_inbound_event ON inbound_email_event
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id', TRUE)::UUID);

CREATE POLICY service_role_full_access_inbound_event ON inbound_email_event
    FOR ALL
    TO service_role
    USING (true);

-- email_message_ref policies
CREATE POLICY tenant_isolation_message_ref ON email_message_ref
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id', TRUE)::UUID);

CREATE POLICY service_role_full_access_message_ref ON email_message_ref
    FOR ALL
    TO service_role
    USING (true);

-- outbound_email_log policies
CREATE POLICY tenant_isolation_outbound_log ON outbound_email_log
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id', TRUE)::UUID);

CREATE POLICY service_role_full_access_outbound_log ON outbound_email_log
    FOR ALL
    TO service_role
    USING (true);

-- email_dlq policies
CREATE POLICY tenant_isolation_email_dlq ON email_dlq
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id', TRUE)::UUID);

CREATE POLICY service_role_full_access_email_dlq ON email_dlq
    FOR ALL
    TO service_role
    USING (true);

-- ============================================
-- AUTO-UPDATE TIMESTAMPS
-- ============================================

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_inbound_email_event_updated_at
    BEFORE UPDATE ON inbound_email_event
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_email_message_ref_updated_at
    BEFORE UPDATE ON email_message_ref
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_outbound_email_log_updated_at
    BEFORE UPDATE ON outbound_email_log
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_email_dlq_updated_at
    BEFORE UPDATE ON email_dlq
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- GRANT PERMISSIONS
-- ============================================

GRANT SELECT, INSERT, UPDATE, DELETE ON inbound_email_event TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON email_message_ref TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON outbound_email_log TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON email_dlq TO authenticated;

GRANT ALL ON inbound_email_event TO service_role;
GRANT ALL ON email_message_ref TO service_role;
GRANT ALL ON outbound_email_log TO service_role;
GRANT ALL ON email_dlq TO service_role;
