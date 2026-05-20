-- QueueDesk SLA Breach Log Table Migration
-- Records SLA breach events with breach level, clock association, and notification status
-- Version: 004
-- Created: 2026-05-18

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================
-- SLA BREACH LOG TABLE
-- Records SLA violation events for tracking and analysis
-- ============================================
CREATE TABLE sla_breach_log (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    clock_id UUID NOT NULL REFERENCES ticket_sla_clock(id) ON DELETE CASCADE,
    breach_level TEXT NOT NULL CHECK (breach_level IN ('warning', 'critical', 'breach')),
    breach_type TEXT NOT NULL CHECK (breach_type IN ('first_response', 'next_response', 'resolution', 'priority')),
    breach_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sla_threshold_seconds INTEGER NOT NULL,
    actual_seconds INTEGER NOT NULL,
    overage_seconds INTEGER NOT NULL,
    reason TEXT,
    notification_sent BOOLEAN NOT NULL DEFAULT FALSE,
    notification_sent_at TIMESTAMPTZ,
    notification_channels JSONB DEFAULT '[]',
    notification_recipients JSONB DEFAULT '[]',
    notification_error TEXT,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE sla_breach_log IS 'Records SLA violation events for tracking, analysis, and notification';
COMMENT ON COLUMN sla_breach_log.breach_level IS 'Severity level: warning (approaching), critical (imminent), breach (violated)';
COMMENT ON COLUMN sla_breach_log.breach_type IS 'SLA type: first_response, next_response, resolution, priority';
COMMENT ON COLUMN sla_breach_log.overage_seconds IS 'How many seconds past the SLA threshold';
COMMENT ON COLUMN sla_breach_log.notification_channels IS 'Channels used for notification: email, sms, webhook, etc.';
COMMENT ON COLUMN sla_breach_log.notification_recipients IS 'List of recipient IDs or addresses notified';

-- ============================================
-- INDEXES
-- ============================================

CREATE INDEX idx_sla_breach_log_tenant_id ON sla_breach_log(tenant_id);
CREATE INDEX idx_sla_breach_log_clock_id ON sla_breach_log(clock_id);
CREATE INDEX idx_sla_breach_log_breach_level ON sla_breach_log(tenant_id, breach_level);
CREATE INDEX idx_sla_breach_log_breach_type ON sla_breach_log(tenant_id, breach_type);
CREATE INDEX idx_sla_breach_log_breach_at ON sla_breach_log(tenant_id, breach_at DESC);
CREATE INDEX idx_sla_breach_log_notification_sent ON sla_breach_log(tenant_id, notification_sent) WHERE notification_sent = FALSE;
CREATE INDEX idx_sla_breach_log_created_at ON sla_breach_log(tenant_id, created_at DESC);

-- ============================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================

ALTER TABLE sla_breach_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_sla_breach_log ON sla_breach_log
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id', TRUE)::UUID);

CREATE POLICY service_role_full_access_sla_breach_log ON sla_breach_log
    FOR ALL
    TO service_role
    USING (true);

-- ============================================
-- AUTO-UPDATE TIMESTAMPS
-- ============================================

CREATE TRIGGER update_sla_breach_log_updated_at
    BEFORE UPDATE ON sla_breach_log
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- GRANT PERMISSIONS
-- ============================================

GRANT SELECT, INSERT, UPDATE, DELETE ON sla_breach_log TO authenticated;
GRANT ALL ON sla_breach_log TO service_role;
