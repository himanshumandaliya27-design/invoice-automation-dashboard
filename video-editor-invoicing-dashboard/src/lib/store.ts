import { useEffect, useRef, useState } from "react";
import { hasCustomSenderData, normalizeSenderDetails, type Client, type Currency, type LineItem, type SenderDetails } from "./data";

/* --------------------------------------------------- localStorage hooks */

export function usePersistent<T>(key: string, initial: T | (() => T)) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) return JSON.parse(raw) as T;
    } catch {
      /* corrupted entry — fall through to seed */
    }
    return typeof initial === "function" ? (initial as () => T)() : initial;
  });

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* quota / private mode — state still works in memory */
    }
  }, [key, value]);

  return [value, setValue] as const;
}

/* --------------------------------------------------------- n8n webhook */

export interface WebhookConfig {
  url: string;
  api_key: string;
  demo: boolean;
}

const METADATA_HOST_RE = /^(169\.254\.\d+\.\d+|metadata\.google\.internal|metadata\.goog|0\.0\.0\.0)$/i;

export function validateWebhookUrl(rawUrl: string): { valid: boolean; reason?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: "Enter your full n8n webhook URL (https://... or http://localhost:5678/...) or keep Demo mode enabled." };
  }
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return {
      valid: false,
      reason: "Relative paths like /v1/invoice/create return 404 on static hosts like Netlify. Enter your full n8n webhook URL.",
    };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { valid: false, reason: "Only HTTPS or HTTP webhook URLs are permitted." };
    }
    if (METADATA_HOST_RE.test(parsed.hostname)) {
      return { valid: false, reason: "Cloud metadata endpoints are blocked." };
    }
    if (typeof window !== "undefined" && window.location?.origin && parsed.origin === window.location.origin) {
      return {
        valid: false,
        reason: "Webhook URL cannot point to this dashboard's own domain. Paste your external or local n8n webhook URL instead.",
      };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: "Enter a full webhook URL (e.g. http://localhost:5678/webhook/v1/invoice/create or https://your-n8n-host/webhook/v1/invoice/create)." };
  }
}

export function formatWebhookErrorDetail(status: number, bodyText: string, rawUrl?: string): string {
  const trimmed = bodyText.trim();
  if (/<(!doctype|html)\b/i.test(trimmed)) {
    if (/netlify/i.test(trimmed) || status === 404) {
      return "Target URL returned a 404 HTML page instead of an n8n webhook. Open Webhook Settings, paste your full https:// n8n Production Webhook URL, and verify the workflow is Active — or enable Demo mode.";
    }
    let host = "the configured endpoint";
    try {
      if (rawUrl) host = new URL(rawUrl).host;
    } catch {
      /* ignore */
    }
    return `Server returned an HTML error page (HTTP ${status}) from ${host}. Check that your n8n webhook URL is correct and Active.`;
  }
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as { message?: unknown; hint?: unknown; error?: unknown };
      if (parsed && typeof parsed === "object") {
        const parts = [parsed.message, parsed.hint, parsed.error]
          .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
          .map((v) => v.trim());
        if (parts.length > 0) {
          return parts.join(" ").slice(0, 220);
        }
      }
    } catch {
      /* non-JSON plain text */
    }
    return trimmed.replace(/\s+/g, " ").slice(0, 180);
  }
  return `Webhook endpoint returned HTTP ${status}. Verify your n8n workflow is Active and accepting POST requests.`;
}

const rawEnvUrl = ((import.meta.env?.VITE_N8N_WEBHOOK_URL as string | undefined) ?? "").trim();
const envUrlIsValid = rawEnvUrl !== "" && validateWebhookUrl(rawEnvUrl).valid;

export const DEFAULT_WEBHOOK: WebhookConfig = {
  url: envUrlIsValid ? rawEnvUrl : "",
  api_key: "",
  demo: !envUrlIsValid,
};

/**
 * Persists only non-sensitive webhook fields (url, demo) to localStorage.
 * The API key is held exclusively in React memory for the current session.
 */
export function useWebhookConfig() {
  const [stored, setStored] = usePersistent<{ url: string; demo: boolean }>("cutroom.webhook", () => ({
    url: DEFAULT_WEBHOOK.url,
    demo: DEFAULT_WEBHOOK.demo,
  }));
  const [apiKey, setApiKey] = useState("");

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("cutroom.webhook");
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        let changed = false;
        if ("api_key" in parsed) {
          delete parsed.api_key;
          changed = true;
        }
        const savedUrl = typeof parsed.url === "string" ? parsed.url.trim() : "";
        if (savedUrl && !validateWebhookUrl(savedUrl).valid) {
          parsed.url = DEFAULT_WEBHOOK.url;
          parsed.demo = true;
          changed = true;
        }
        if (changed) {
          window.localStorage.setItem("cutroom.webhook", JSON.stringify(parsed));
          setStored({
            url: typeof parsed.url === "string" ? parsed.url : DEFAULT_WEBHOOK.url,
            demo: typeof parsed.demo === "boolean" ? parsed.demo : true,
          });
        }
      }
    } catch {
      /* ignore */
    }
  }, [setStored]);

  const trimmedStoredUrl = (stored.url || "").trim();
  const validStoredUrl = trimmedStoredUrl !== "" && validateWebhookUrl(trimmedStoredUrl).valid;
  const cfg: WebhookConfig = {
    url: stored.url,
    demo: validStoredUrl ? Boolean(stored.demo) : true,
    api_key: apiKey,
  };

  const setCfg = (next: WebhookConfig) => {
    setStored({ url: next.url, demo: next.demo });
    setApiKey(next.api_key);
  };

  return [cfg, setCfg] as const;
}

export interface InvoicePayload {
  idempotency_key: string;
  invoice_number?: string;
  sender?: SenderDetails;
  client: {
    client_id: string;
    name: string;
    email: string;
    phone: string;
    address: string;
    company: string;
  };
  invoice_meta: {
    currency: Currency;
    tax_rate: number;
    discount: number;
    due_days: number;
    issue_date?: string;
    due_date?: string;
    project_context: string;
  };
  line_items: { description: string; quantity: number; unit_price: number }[];
}

export function buildPayload(args: {
  idempotency_key: string;
  invoice_number?: string;
  sender?: SenderDetails;
  client: Client;
  line_items: LineItem[];
  currency: Currency;
  tax_rate: number;
  discount: number;
  due_days: number;
  issue_date?: string;
  due_date?: string;
  project_context: string;
  billing_email?: string;
  billing_phone?: string;
  billing_address?: string;
}): InvoicePayload {
  const payload: InvoicePayload = {
    idempotency_key: args.idempotency_key,
    client: {
      client_id: args.client.id,
      name: args.client.name,
      email: (args.billing_email ?? args.client.email ?? "").trim(),
      phone: (args.billing_phone ?? args.client.phone ?? "").trim(),
      address: (args.billing_address ?? args.client.address ?? "").trim(),
      company: args.client.company,
    },
    invoice_meta: {
      currency: args.currency,
      tax_rate: Math.min(100, Math.max(0, Number(args.tax_rate) || 0)),
      discount: Math.max(0, Number(args.discount) || 0),
      due_days: Math.max(0, Number(args.due_days) || 0),
      project_context: args.project_context.trim().slice(0, 500),
    },
    line_items: args.line_items.map((i) => ({
      description: i.description.trim().slice(0, 240),
      quantity: Math.max(1, Number(i.quantity) || 1),
      unit_price: Math.max(0, Number(i.unit_price) || 0),
    })),
  };
  if (args.invoice_number) {
    payload.invoice_number = args.invoice_number;
  }
  if (args.sender && hasCustomSenderData(args.sender)) {
    payload.sender = normalizeSenderDetails(args.sender);
  }
  if (args.issue_date) {
    payload.invoice_meta.issue_date = args.issue_date.slice(0, 10);
  }
  if (args.due_date) {
    payload.invoice_meta.due_date = args.due_date.slice(0, 10);
  }
  return payload;
}

export interface DispatchResult {
  ok: boolean;
  message: string;
  detail?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function dispatchInvoice(payload: InvoicePayload, cfg: WebhookConfig): Promise<DispatchResult> {
  if (cfg.demo) {
    await sleep(450);
    return { ok: true, message: "Invoice recorded (demo mode)", detail: "Saved directly to Supabase." };
  }
  return postToWebhookUrl(payload, cfg.url, cfg.api_key);
}

export async function sendWebhookTestPing(url: string, apiKey: string): Promise<DispatchResult> {
  const samplePayload: InvoicePayload = {
    idempotency_key: `test_${uuid()}`,
    client: {
      client_id: "cli_test_ping",
      name: "Webhook Test Client",
      email: "test@example.com",
      phone: "+1 555 0100",
      address: "Studio Test Address",
      company: "CUT/ROOM Test",
    },
    invoice_meta: {
      currency: "USD",
      tax_rate: 0,
      discount: 0,
      due_days: 7,
      project_context: "n8n webhook connectivity test from CUT/ROOM",
    },
    line_items: [
      {
        description: "Test Video Edit Deliverable",
        quantity: 1,
        unit_price: 100,
      },
    ],
  };
  return postToWebhookUrl(samplePayload, url, apiKey);
}

async function postToWebhookUrl(payload: InvoicePayload, rawUrl: string, apiKey: string): Promise<DispatchResult> {
  const check = validateWebhookUrl(rawUrl);
  if (!check.valid) {
    return { ok: false, message: "Configure your n8n webhook URL", detail: check.reason };
  }
  const targetUrl = rawUrl.trim();
  const isHttpsPage = typeof window !== "undefined" && window.location?.protocol === "https:";
  let isNonLocalHttp = false;
  try {
    const u = new URL(targetUrl);
    isNonLocalHttp =
      u.protocol === "http:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1" && u.hostname !== "[::1]";
  } catch {
    /* validated above */
  }
  if (isHttpsPage && isNonLocalHttp) {
    return {
      ok: false,
      message: "Blocked by browser mixed-content security",
      detail:
        "This app is loaded over HTTPS, so browsers block plain HTTP requests to non-localhost IPs. Use http://localhost:5678/... or an HTTPS tunnel (ngrok / Cloudflare Tunnel / n8n Cloud).",
    };
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15_000);
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (apiKey.trim()) {
      headers["x-api-key"] = apiKey.trim();
    }
    const res = await fetch(targetUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return {
        ok: false,
        message: `Webhook responded ${res.status}`,
        detail: formatWebhookErrorDetail(res.status, text, targetUrl),
      };
    }
    const text = await res.text().catch(() => "");
    let detail = "Accepted by webhook workflow.";
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object") detail = JSON.stringify(parsed).slice(0, 180);
    } catch {
      if (text && !/<(!doctype|html)\b/i.test(text)) detail = text.slice(0, 180);
    }
    return { ok: true, message: "Accepted by webhook", detail };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      message: isAbort ? "Webhook timed out" : "Webhook unreachable or blocked by CORS",
      detail: isAbort
        ? "Request timed out after 15s. Verify your n8n workflow is Active (or listening for test event) and set Webhook Response Mode to Immediately."
        : "Browser could not reach that webhook URL. Check that n8n is running, CORS Allowed Origins is set to *, and if using n8n Test URL click 'Listen for test event' first.",
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

export function uuid() {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
