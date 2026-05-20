import type { Database } from './generated-types'

export type { Database }

export type Tables<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Row']
export type TablesInsert<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Insert']
export type TablesUpdate<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Update']
export type Enums<T extends keyof Database['public']['Enums']> = Database['public']['Enums'][T]

export type Tenant = Tables<'tenant'>
export type AppUser = Tables<'app_user'>
export type Ticket = Tables<'ticket'>
export type Queue = Tables<'queue'>
export type TicketSlaClock = Tables<'ticket_sla_clock'>
export type SlaPolicy = Tables<'sla_policy'>
export type SlaBreachLog = Tables<'sla_breach_log'>
export type InboundEmailEvent = Tables<'inbound_email_event'>
export type EmailMessageRef = Tables<'email_message_ref'>
export type OutboundEmailLog = Tables<'outbound_email_log'>
export type EmailDlq = Tables<'email_dlq'>

export type TenantStatus = Enums<'tenant_status'>
export type UserType = Enums<'user_type'>
export type UserStatus = Enums<'user_status'>
export type UserRole = Enums<'user_role'>
export type TicketStatus = Enums<'ticket_status'>
export type TicketPriority = Enums<'ticket_priority'>
export type TicketSource = Enums<'ticket_source'>
export type SlaMetric = Enums<'sla_metric'>
export type SlaClockState = Enums<'sla_clock_state'>
export type SlaBreachLevel = Enums<'sla_breach_level'>
export type EmailProvider = Enums<'email_provider'>
export type EmailParseStatus = Enums<'email_parse_status'>
export type EmailDirection = Enums<'email_direction'>
export type EmailErrorClass = Enums<'email_error_class'>
