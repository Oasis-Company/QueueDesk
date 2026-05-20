export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      tenant: {
        Row: {
          id: string
          code: string
          name: string
          status: 'active' | 'inactive' | 'suspended'
          plan_code: string | null
          default_time_zone: string
          data_region: string
          settings: Json
          meta: Json
          created_at: string
          updated_at: string
          deleted_at: string | null
        }
        Insert: Omit<Database['public']['Tables']['tenant']['Row'], 'id' | 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['tenant']['Insert']>
      }
      app_user: {
        Row: {
          id: string
          tenant_id: string
          email: string
          display_name: string
          type: 'human' | 'bot' | 'system'
          status: 'active' | 'inactive' | 'suspended'
          role: 'owner' | 'admin' | 'agent' | 'requester'
          locale: string
          time_zone: string
          attributes: Json
          created_at: string
          updated_at: string
          deleted_at: string | null
        }
        Insert: Omit<Database['public']['Tables']['app_user']['Row'], 'id' | 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['app_user']['Insert']>
      }
      ticket: {
        Row: {
          id: string
          tenant_id: string
          ticket_no: number
          queue_id: string
          requester_user_id: string | null
          assignee_user_id: string | null
          subject: string
          description: string | null
          status: 'open' | 'pending' | 'waiting_approval' | 'waiting_customer' | 'in_progress' | 'resolved' | 'closed'
          priority: 'low' | 'medium' | 'high' | 'urgent' | 'critical'
          source: 'portal' | 'email' | 'api' | 'chat' | 'phone'
          submitted_at: string
          first_responded_at: string | null
          resolved_at: string | null
          closed_at: string | null
          next_sla_breach_at: string | null
          sla_deadline: string | null
          lock_version: number
          created_at: string
          updated_at: string
          deleted_at: string | null
        }
        Insert: Omit<Database['public']['Tables']['ticket']['Row'], 'id' | 'ticket_no' | 'lock_version' | 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['ticket']['Insert']>
      }
      queue: {
        Row: {
          id: string
          tenant_id: string
          name: string
          description: string | null
          email_address: string | null
          is_default: boolean
          sla_policy_id: string | null
          business_hours: Json | null
          created_at: string
          updated_at: string
          deleted_at: string | null
        }
        Insert: Omit<Database['public']['Tables']['queue']['Row'], 'id' | 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['queue']['Insert']>
      }
      ticket_sla_clock: {
        Row: {
          id: string
          tenant_id: string
          ticket_id: string
          policy_id: string
          business_calendar_id: string
          metric: 'first_response' | 'next_response' | 'resolution'
          target_seconds: number
          state: 'running' | 'paused' | 'satisfied' | 'breached' | 'cancelled'
          started_at: string
          last_resumed_at: string
          paused_at: string | null
          consumed_seconds: number
          due_at: string | null
          breached_at: string | null
          satisfied_at: string | null
          snapshot: Json
          created_at: string
          updated_at: string
          deleted_at: string | null
        }
        Insert: Omit<Database['public']['Tables']['ticket_sla_clock']['Row'], 'id' | 'consumed_seconds' | 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['ticket_sla_clock']['Insert']>
      }
      sla_policy: {
        Row: {
          id: string
          tenant_id: string
          name: string
          description: string | null
          business_calendar_id: string
          first_response_seconds: number | null
          next_response_seconds: number | null
          resolution_seconds: number | null
          pause_on_statuses: string[]
          business_hours: Json | null
          created_at: string
          updated_at: string
          deleted_at: string | null
        }
        Insert: Omit<Database['public']['Tables']['sla_policy']['Row'], 'id' | 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['sla_policy']['Insert']>
      }
      sla_breach_log: {
        Row: {
          id: string
          tenant_id: string
          clock_id: string
          breach_level: 'warning' | 'critical' | 'breached'
          breach_type: 'first_response' | 'next_response' | 'resolution' | 'priority'
          breach_at: string
          sla_threshold_seconds: number
          actual_seconds: number
          overage_seconds: number
          reason: string | null
          notification_sent: boolean
          notification_sent_at: string | null
          notification_channels: string[] | null
          notification_recipients: string[] | null
          created_at: string
          updated_at: string
        }
        Insert: Omit<Database['public']['Tables']['sla_breach_log']['Row'], 'id' | 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['sla_breach_log']['Insert']>
      }
      inbound_email_event: {
        Row: {
          id: string
          tenant_id: string
          provider: 'ses' | 'mailgun' | 'sendgrid'
          provider_event_id: string | null
          envelope_to: string
          envelope_from: string | null
          raw_object_key: string
          raw_sha256: string
          message_id_raw: string | null
          message_id_norm: string | null
          parse_status: 'queued' | 'parsing' | 'parsed' | 'threading' | 'ticket_created' | 'error'
          dedupe_key: string
          ticket_id: string | null
          created_at: string
        }
        Insert: Omit<Database['public']['Tables']['inbound_email_event']['Row'], 'id' | 'created_at'>
        Update: Partial<Database['public']['Tables']['inbound_email_event']['Insert']>
      }
      email_message_ref: {
        Row: {
          id: string
          tenant_id: string
          message_id_norm: string
          direction: 'inbound' | 'outbound'
          ticket_id: string
          comment_id: string | null
          inbound_email_event_id: string | null
          routing_score: number | null
          references_header: string | null
          in_reply_to: string | null
          thread_id: string | null
          created_at: string
        }
        Insert: Omit<Database['public']['Tables']['email_message_ref']['Row'], 'id' | 'created_at'>
        Update: Partial<Database['public']['Tables']['email_message_ref']['Insert']>
      }
      outbound_email_log: {
        Row: {
          id: string
          tenant_id: string
          ticket_id: string
          comment_id: string | null
          provider: string
          provider_message_id: string | null
          message_id_norm: string
          recipient: string
          subject: string
          status: 'pending' | 'sent' | 'delivered' | 'bounced' | 'failed'
          error_message: string | null
          created_at: string
          updated_at: string
        }
        Insert: Omit<Database['public']['Tables']['outbound_email_log']['Row'], 'id' | 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['outbound_email_log']['Insert']>
      }
      email_dlq: {
        Row: {
          id: string
          tenant_id: string
          inbound_email_event_id: string | null
          stage: 'ingest' | 'parse' | 'thread' | 'ticket' | 'ack'
          error_class: 'transient' | 'permanent' | 'malware' | 'ambiguous'
          error_code: string | null
          error_detail: Json
          retry_count: number
          max_retries: number
          next_retry_at: string | null
          resolved: boolean
          resolved_at: string | null
          resolution_note: string | null
          created_at: string
          updated_at: string
        }
        Insert: Omit<Database['public']['Tables']['email_dlq']['Row'], 'id' | 'retry_count' | 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['email_dlq']['Insert']>
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      current_tenant_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
    }
    Enums: {
      tenant_status: 'active' | 'inactive' | 'suspended'
      user_type: 'human' | 'bot' | 'system'
      user_status: 'active' | 'inactive' | 'suspended'
      user_role: 'owner' | 'admin' | 'agent' | 'requester'
      ticket_status: 'open' | 'pending' | 'waiting_approval' | 'waiting_customer' | 'in_progress' | 'resolved' | 'closed'
      ticket_priority: 'low' | 'medium' | 'high' | 'urgent' | 'critical'
      ticket_source: 'portal' | 'email' | 'api' | 'chat' | 'phone'
      sla_metric: 'first_response' | 'next_response' | 'resolution'
      sla_clock_state: 'running' | 'paused' | 'satisfied' | 'breached' | 'cancelled'
      sla_breach_level: 'warning' | 'critical' | 'breached'
      email_provider: 'ses' | 'mailgun' | 'sendgrid'
      email_parse_status: 'queued' | 'parsing' | 'parsed' | 'threading' | 'ticket_created' | 'error'
      email_direction: 'inbound' | 'outbound'
      email_error_class: 'transient' | 'permanent' | 'malware' | 'ambiguous'
    }
  }
}

export type Tables<
  PublicTableNameOrOptions extends
    | keyof (Database['public']['Tables'] & Database['public']['Views'])
    | { schema: keyof Database },
  TableName extends PublicTableNameOrOptions extends { schema: keyof Database }
    ? keyof (Database[PublicTableNameOrOptions['schema']]['Tables'] &
        Database[PublicTableNameOrOptions['schema']]['Views'])
    : never = never
> = PublicTableNameOrOptions extends { schema: keyof Database }
  ? (Database[PublicTableNameOrOptions['schema']]['Tables'] &
      Database[PublicTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : PublicTableNameOrOptions extends keyof (Database['public']['Tables'] &
      Database['public']['Views'])
    ? (Database['public']['Tables'] &
        Database['public']['Views'])[PublicTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  PublicTableNameOrOptions extends
    | keyof Database['public']['Tables']
    | { schema: keyof Database },
  TableName extends PublicTableNameOrOptions extends { schema: keyof Database }
    ? keyof Database[PublicTableNameOrOptions['schema']]['Tables']
    : never = never
> = PublicTableNameOrOptions extends { schema: keyof Database }
  ? Database[PublicTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : PublicTableNameOrOptions extends keyof Database['public']['Tables']
    ? Database['public']['Tables'][PublicTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  PublicTableNameOrOptions extends
    | keyof Database['public']['Tables']
    | { schema: keyof Database },
  TableName extends PublicTableNameOrOptions extends { schema: keyof Database }
    ? keyof Database[PublicTableNameOrOptions['schema']]['Tables']
    : never = never
> = PublicTableNameOrOptions extends { schema: keyof Database }
  ? Database[PublicTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : PublicTableNameOrOptions extends keyof Database['public']['Tables']
    ? Database['public']['Tables'][PublicTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  PublicEnumNameOrOptions extends
    | keyof Database['public']['Enums']
    | { schema: keyof Database },
  EnumName extends PublicEnumNameOrOptions extends { schema: keyof Database }
    ? keyof Database[PublicEnumNameOrOptions['schema']]['Enums']
    : never = never
> = PublicEnumNameOrOptions extends { schema: keyof Database }
  ? Database[PublicEnumNameOrOptions['schema']]['Enums'][EnumName]
  : PublicEnumNameOrOptions extends keyof Database['public']['Enums']
    ? Database['public']['Enums'][PublicEnumNameOrOptions]
    : never
