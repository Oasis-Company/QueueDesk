import type { NormalizedEmail, EmailThreadResolution } from '@/lib/types';
import type { EmailMessageRef } from '@/lib/types';

export interface TicketLookupResult {
  ticketId: string;
  ticketNo: string;
  matchType: 'message_id' | 'references' | 'ticket_no';
}

export interface ThreadingDecision {
  resolution: EmailThreadResolution;
  ticketId?: string;
  ticketNo?: string;
  reason: string;
  matchConfidence: number;
}

const TICKET_NO_PATTERN = /\[#(\d+)\]/;
const FOLLOWUP_RESOLVED_WINDOW_HOURS = 24;

export function extractTicketNoToken(subject: string): string | null {
  if (!subject) {
    return null;
  }

  const match = subject.match(TICKET_NO_PATTERN);
  return match ? match[1] : null;
}

export function findExistingTicketByMessageId(
  messageId: string,
  tenantId: string
): Promise<TicketLookupResult | null> {
  if (!messageId || !tenantId) {
    return Promise.resolve(null);
  }

  const normalizedMessageId = normalizeMessageId(messageId);

  return findTicketByQuery({
    tenantId,
    filterType: 'message_id',
    filterValue: normalizedMessageId,
  });
}

export function findExistingTicketByReferences(
  references: string[],
  tenantId: string
): Promise<TicketLookupResult | null> {
  if (!references || references.length === 0 || !tenantId) {
    return Promise.resolve(null);
  }

  const normalizedRefs = references.map(normalizeMessageId);

  return findTicketByQuery({
    tenantId,
    filterType: 'references',
    filterValue: normalizedRefs,
  });
}

export function findExistingTicketByTicketNo(
  ticketNo: string,
  tenantId: string
): Promise<TicketLookupResult | null> {
  if (!ticketNo || !tenantId) {
    return Promise.resolve(null);
  }

  return findTicketByQuery({
    tenantId,
    filterType: 'ticket_no',
    filterValue: ticketNo,
  });
}

type FilterType = 'message_id' | 'references' | 'ticket_no';

interface FindTicketQuery {
  tenantId: string;
  filterType: FilterType;
  filterValue: string | string[];
}

async function findTicketByQuery(
  query: FindTicketQuery
): Promise<TicketLookupResult | null> {
  const { tenantId, filterType, filterValue } = query;

  try {
    const { createClient } = await import('@supabase/supabase-js');
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    let queryBuilder = supabase
      .from('email_message_ref')
      .select('id, ticket_id')
      .eq('tenant_id', tenantId);

    if (filterType === 'message_id') {
      queryBuilder = queryBuilder
        .or(`message_id.ilike.%${filterValue}%,in_reply_to.ilike.%${filterValue}%`)
        .limit(1);
    } else if (filterType === 'references') {
      const refs = filterValue as string[];
      queryBuilder = queryBuilder
        .or(refs.map(ref => `references.ilike.%${ref}%`).join(','))
        .limit(1);
    } else if (filterType === 'ticket_no') {
      queryBuilder = queryBuilder
        .eq('subject', `[#${filterValue}]`)
        .limit(1);
    }

    const { data, error } = await queryBuilder;

    if (error || !data || data.length === 0) {
      return null;
    }

    const messageRef = data[0];
    const ticketNo = filterType === 'ticket_no' 
      ? filterValue as string 
      : await extractTicketNoFromTicket(messageRef.ticket_id);

    return {
      ticketId: messageRef.ticket_id,
      ticketNo,
      matchType: filterType,
    };
  } catch (error) {
    console.error('Error finding ticket by query:', error);
    return null;
  }
}

async function extractTicketNoFromTicket(ticketId: string): Promise<string | null> {
  if (!ticketId) {
    return null;
  }

  try {
    const { createClient } = await import('@supabase/supabase-js');
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data, error } = await supabase
      .from('tickets')
      .select('ticket_no')
      .eq('id', ticketId)
      .single();

    if (error || !data) {
      return null;
    }

    return data.ticket_no?.toString() || null;
  } catch (error) {
    console.error('Error extracting ticket no:', error);
    return null;
  }
}

export async function decideByTicketState(
  ticketId: string,
  tenantId: string
): Promise<ThreadingDecision> {
  if (!ticketId || !tenantId) {
    return createNewTicketDecision('Missing ticket ID or tenant ID');
  }

  try {
    const { createClient } = await import('@supabase/supabase-js');
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data, error } = await supabase
      .from('tickets')
      .select('id, status, ticket_no, resolved_at, updated_at')
      .eq('id', ticketId)
      .eq('tenant_id', tenantId)
      .single();

    if (error || !data) {
      return createNewTicketDecision('Ticket not found');
    }

    return decideBasedOnTicketData(data, ticketId);
  } catch (error) {
    console.error('Error deciding by ticket state:', error);
    return createNewTicketDecision('Error fetching ticket state');
  }
}

interface TicketData {
  id: string;
  status: string;
  ticket_no: string | number | null;
  resolved_at: string | null;
  updated_at: string;
}

function decideBasedOnTicketData(ticket: TicketData, ticketId: string): ThreadingDecision {
  const status = ticket.status?.toLowerCase() || 'open';

  if (status === 'open' || status === 'pending' || status === 'in_progress') {
    return {
      resolution: 'append',
      ticketId,
      ticketNo: ticket.ticket_no?.toString() || undefined,
      reason: `Ticket is ${status}, appending new message`,
      matchConfidence: 0.95,
    };
  }

  if (status === 'closed') {
    const closedAt = ticket.resolved_at ? new Date(ticket.resolved_at) : new Date(ticket.updated_at);
    const hoursSinceClosed = (Date.now() - closedAt.getTime()) / (1000 * 60 * 60);

    if (hoursSinceClosed <= FOLLOWUP_RESOLVED_WINDOW_HOURS) {
      return {
        resolution: 'followup',
        ticketId,
        ticketNo: ticket.ticket_no?.toString() || undefined,
        reason: `Ticket closed ${hoursSinceClosed.toFixed(1)} hours ago, creating follow-up`,
        matchConfidence: 0.9,
      };
    }

    return {
      resolution: 'reopen',
      ticketId,
      ticketNo: ticket.ticket_no?.toString() || undefined,
      reason: `Ticket was closed ${hoursSinceClosed.toFixed(1)} hours ago, reopening`,
      matchConfidence: 0.85,
    };
  }

  if (status === 'resolved') {
    const resolvedAt = ticket.resolved_at ? new Date(ticket.resolved_at) : new Date(ticket.updated_at);
    const hoursSinceResolved = (Date.now() - resolvedAt.getTime()) / (1000 * 60 * 60);

    if (hoursSinceResolved <= FOLLOWUP_RESOLVED_WINDOW_HOURS) {
      return {
        resolution: 'followup',
        ticketId,
        ticketNo: ticket.ticket_no?.toString() || undefined,
        reason: `Ticket resolved ${hoursSinceResolved.toFixed(1)} hours ago, creating follow-up`,
        matchConfidence: 0.88,
      };
    }

    return {
      resolution: 'reopen',
      ticketId,
      ticketNo: ticket.ticket_no?.toString() || undefined,
      reason: `Ticket was resolved ${hoursSinceResolved.toFixed(1)} hours ago, reopening`,
      matchConfidence: 0.82,
    };
  }

  return {
    resolution: 'append',
    ticketId,
    ticketNo: ticket.ticket_no?.toString() || undefined,
    reason: `Ticket status is ${status}, appending message`,
    matchConfidence: 0.8,
  };
}

export async function resolveTicketForInboundEmail(
  email: NormalizedEmail,
  tenantId: string
): Promise<ThreadingDecision> {
  const messageId = email.messageId || email.headers.messageId;
  const references = email.references || email.headers.references || [];
  const subject = email.subject || email.headers.subject || '';

  if (messageId) {
    const existingByMessageId = await findExistingTicketByMessageId(messageId, tenantId);
    if (existingByMessageId) {
      return decideByTicketState(existingByMessageId.ticketId, tenantId);
    }
  }

  if (references.length > 0) {
    const existingByRefs = await findExistingTicketByReferences(references, tenantId);
    if (existingByRefs) {
      return decideByTicketState(existingByRefs.ticketId, tenantId);
    }
  }

  if (email.inReplyTo || email.headers.inReplyTo) {
    const inReplyTo = email.inReplyTo || email.headers.inReplyTo;
    const existingByInReplyTo = await findExistingTicketByMessageId(inReplyTo!, tenantId);
    if (existingByInReplyTo) {
      return decideByTicketState(existingByInReplyTo.ticketId, tenantId);
    }
  }

  const ticketNoToken = extractTicketNoToken(subject);
  if (ticketNoToken) {
    const existingByTicketNo = await findExistingTicketByTicketNo(ticketNoToken, tenantId);
    if (existingByTicketNo) {
      return decideByTicketState(existingByTicketNo.ticketId, tenantId);
    }
  }

  return createNewTicketDecision('No matching ticket found, creating new ticket');
}

function createNewTicketDecision(reason: string): ThreadingDecision {
  return {
    resolution: 'create',
    reason,
    matchConfidence: 1.0,
  };
}

function normalizeMessageId(messageId: string): string {
  let normalized = messageId.trim();
  if (normalized.startsWith('<') && normalized.endsWith('>')) {
    normalized = normalized.slice(1, -1);
  }
  return normalized;
}

export async function isDuplicateEmail(
  messageId: string,
  tenantId: string
): Promise<boolean> {
  if (!messageId || !tenantId) {
    return false;
  }

  const normalizedMessageId = normalizeMessageId(messageId);

  try {
    const { createClient } = await import('@supabase/supabase-js');
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data, error } = await supabase
      .from('email_message_ref')
      .select('id')
      .eq('tenant_id', tenantId)
      .or(`message_id.ilike.%${normalizedMessageId}%,thread_id.ilike.%${normalizedMessageId}%`)
      .limit(1);

    return !error && data !== null && data.length > 0;
  } catch (error) {
    console.error('Error checking duplicate email:', error);
    return false;
  }
}

export function calculateMatchConfidence(
  matchType: 'message_id' | 'references' | 'ticket_no',
  hasRecentActivity: boolean
): number {
  const baseConfidence: Record<typeof matchType, number> = {
    message_id: 0.98,
    references: 0.9,
    ticket_no: 0.75,
  };

  const base = baseConfidence[matchType];

  if (hasRecentActivity) {
    return Math.min(base + 0.05, 1.0);
  }

  return base;
}
