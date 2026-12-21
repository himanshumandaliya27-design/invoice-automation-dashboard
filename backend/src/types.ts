export type TemplateMode = 'minimalist' | 'bank_proforma' | 'blank';
export type NumberingMode = 'indian_fy' | 'calendar_year';
export type InvoiceStatus =
  | 'Draft'
  | 'Pending Approval'
  | 'Sending'
  | 'Sent'
  | 'Paid'
  | 'Overdue'
  | 'Rejected';

export type RiskLevel = 'low' | 'medium' | 'high';

export interface InvoiceStyle {
  template_mode?: TemplateMode;
  show_bank_details?: boolean;
  accent_color?: string;
  footer_note?: string;
  [key: string]: unknown;
}

export interface LineItem {
  description: string;
  quantity: number;
  unit_price: number;
  line_total?: number;
}

export interface AuditLogEntry {
  event: string;
  timestamp: string;
  [key: string]: unknown;
}

export interface StudioSettingsRow {
  owner_id: string;
  display_name: string;
  email: string;
  note: string;
  invoice_style: InvoiceStyle;
  address: string | null;
  bank_account_holder: string | null;
  bank_account_number: string | null;
  bank_ifsc_code: string | null;
  bank_name: string | null;
  bank_branch: string | null;
  user_profile?: Record<string, unknown> | null;
  invoice_prefix: string | null;
  numbering_mode: NumberingMode | null;
  starting_sequence: number | null;
  default_currency: string | null;
  default_document_type: string | null;
  approval_threshold: number | null;
  dunning_enabled: boolean | null;
  tagline: string | null;
  payment_instructions: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface InvoiceRow {
  invoice_id: string;
  invoice_number: string;
  idempotency_key: string;
  dedupe_hash: string;
  client_id: string;
  client_name: string;
  client_email: string;
  client_company: string | null;
  client_phone: string;
  client_address: string;
  project_context: string | null;
  line_items: LineItem[];
  currency: string;
  subtotal: number;
  discount: number;
  tax_rate: number;
  tax_amount: number;
  grand_total: number;
  issue_date: string;
  due_date: string;
  due_days: number;
  turnaround_days: number;
  status: InvoiceStatus;
  pdf_drive_url: string | null;
  reminder_stage: number;
  audit_log: AuditLogEntry[];
  owner_id: string;
  paid_at: string | null;
  style: InvoiceStyle | null;
  document_type: string | null;
  financial_year: string | null;
  sequence_number: number | null;
  payment_communication: string | null;
  amount_in_words: string | null;
  gmail_message_id?: string | null;
  sender_profile?: Record<string, unknown> | null;
  created_at?: string;
  updated_at?: string;
}

export interface GoogleIntegrationStatus {
  connected: boolean;
  googleEmail: string | null;
  gdriveFolderId: string | null;
  gdriveFolderName: string | null;
  connectedAt: string | null;
}

export interface AuthenticatedRequestUser {
  id: string;
  email?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedRequestUser;
      requestId?: string;
    }
  }
}
