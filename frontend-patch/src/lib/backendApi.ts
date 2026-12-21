import { supabase } from './supabaseClient'; // Adjust path to your existing Supabase client

export type TemplateMode = 'minimalist' | 'bank_proforma' | 'blank';
export type NumberingMode = 'indian_fy' | 'calendar_year';

export interface GoogleConnectionStatus {
  connected: boolean;
  googleEmail: string | null;
  gdriveFolderId: string | null;
  gdriveFolderName: string | null;
  connectedAt: string | null;
}

export interface StudioSettings {
  owner_id: string;
  display_name: string;
  email: string;
  note: string;
  address: string | null;
  tagline: string | null;
  payment_instructions: string | null;
  bank_account_holder: string | null;
  bank_account_number: string | null;
  bank_ifsc_code: string | null;
  bank_name: string | null;
  bank_branch: string | null;
  invoice_prefix: string | null;
  numbering_mode: NumberingMode | null;
  starting_sequence: number | null;
  default_currency: string | null;
  default_document_type: string | null;
  approval_threshold: number | null;
  dunning_enabled: boolean | null;
  invoice_style: {
    template_mode?: TemplateMode;
    show_bank_details?: boolean;
    accent_color?: string;
    footer_note?: string;
    [key: string]: unknown;
  };
}

export interface CreateInvoicePayload {
  invoice_id?: string;
  idempotency_key: string;
  client: {
    client_id: string;
    name?: string;
    email: string;
    company?: string;
    phone?: string;
    address?: string;
  };
  invoice_meta?: {
    currency?: string;
    tax_rate?: number;
    discount?: number;
    due_days?: number;
    turnaround_days?: number;
    project_context?: string;
    document_type?: string;
    issue_date?: string;
    style?: Record<string, unknown>;
  };
  line_items: Array<{
    description: string;
    quantity: number;
    unit_price: number;
  }>;
}

export interface BackendApiErrorOptions {
  status: number;
  code: string;
  message: string;
  details?: unknown;
}

export class BackendApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(opts: BackendApiErrorOptions) {
    super(opts.message);
    this.name = 'BackendApiError';
    this.status = opts.status;
    this.code = opts.code;
    this.details = opts.details;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  get isGoogleNotConnected(): boolean {
    return this.status === 409 && this.code === 'GOOGLE_NOT_CONNECTED';
  }
}

function getBackendBaseUrl(): string {
  const url = import.meta.env.VITE_BACKEND_URL as string | undefined;
  if (!url || !url.trim()) {
    throw new Error('VITE_BACKEND_URL is not configured in environment variables.');
  }
  return url.trim().replace(/\/+$/, '');
}

async function getAccessToken(): Promise<string> {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.access_token) {
    throw new BackendApiError({
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'Please sign in again to continue.',
    });
  }
  return session.access_token;
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const baseUrl = getBackendBaseUrl();
  const token = await getAccessToken();

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers,
  });

  const payload = (await response.json().catch(() => null)) as
    | { error?: string; code?: string; details?: unknown }
    | null;

  if (!response.ok) {
    throw new BackendApiError({
      status: response.status,
      code: payload?.code || 'API_ERROR',
      message:
        payload?.error ||
        (response.status === 401
          ? 'Your session expired. Please sign in again.'
          : `Request failed with status ${response.status}.`),
      details: payload?.details,
    });
  }

  return payload as T;
}

export const backendApi = {
  getSettings() {
    return requestJson<{
      settings: StudioSettings;
      googleConnection: GoogleConnectionStatus;
    }>('/api/v1/settings');
  },

  updateSettings(patch: Partial<StudioSettings>) {
    return requestJson<{
      settings: StudioSettings;
      googleConnection: GoogleConnectionStatus;
    }>('/api/v1/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },

  getGoogleStatus() {
    return requestJson<GoogleConnectionStatus>('/api/v1/auth/google/status');
  },

  connectGoogle() {
    return requestJson<{ authUrl: string }>('/api/v1/auth/google/connect', {
      method: 'POST',
    });
  },

  updateGoogleFolder(gdriveFolderId: string, gdriveFolderName?: string) {
    return requestJson<GoogleConnectionStatus>('/api/v1/auth/google/folder', {
      method: 'PATCH',
      body: JSON.stringify({ gdriveFolderId, gdriveFolderName }),
    });
  },

  disconnectGoogle() {
    return requestJson<{ disconnected: boolean }>('/api/v1/auth/google/disconnect', {
      method: 'POST',
    });
  },

  createInvoice(payload: CreateInvoicePayload) {
    return requestJson<{
      status: 'Sent' | 'Pending Approval' | 'duplicate';
      invoice_id: string;
      invoice_number: string;
      pdf_drive_url?: string | null;
      grand_total?: number;
      grand_total_formatted?: string;
      risk_level?: 'low' | 'medium' | 'high';
      reason?: string;
    }>('/api/v1/invoices/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  approveInvoice(invoiceId: string) {
    return requestJson<{
      status: 'Sent';
      invoice_id: string;
      invoice_number: string;
      pdf_drive_url: string | null;
      grand_total: number;
      grand_total_formatted: string;
    }>(`/api/v1/invoices/${encodeURIComponent(invoiceId)}/approve`, {
      method: 'POST',
    });
  },

  rejectInvoice(invoiceId: string) {
    return requestJson<{
      status: 'Rejected';
      invoice_id: string;
      invoice_number: string;
    }>(`/api/v1/invoices/${encodeURIComponent(invoiceId)}/reject`, {
      method: 'POST',
    });
  },

  previewInvoiceHtml(payload: {
    invoice_number?: string;
    document_type?: string;
    issue_date?: string;
    due_days?: number;
    currency?: string;
    tax_rate?: number;
    discount?: number;
    project_context?: string;
    client: {
      name: string;
      email?: string;
      company?: string;
      phone?: string;
      address?: string;
    };
    line_items: Array<{
      description: string;
      quantity: number;
      unit_price: number;
    }>;
    style?: Record<string, unknown>;
  }) {
    return requestJson<{ html: string }>('/api/v1/invoices/preview-html', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
