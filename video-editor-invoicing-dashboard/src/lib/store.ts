import { useEffect, useRef, useState } from "react";
import type { Client, Currency, LineItem } from "./data";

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

const PRIVATE_HOST_RE =
  /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\]|169\.254\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|metadata\.google\.internal)$/i;

export function validateWebhookUrl(rawUrl: string): { valid: boolean; reason?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: "Webhook URL is required." };
  }
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return { valid: true };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { valid: false, reason: "Only HTTPS or HTTP webhook URLs are permitted." };
    }
    if (PRIVATE_HOST_RE.test(parsed.hostname)) {
      return { valid: false, reason: "Private, loopback, and internal metadata hosts are blocked." };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: "Enter a valid HTTPS webhook URL or relative path." };
  }
}

const rawEnvUrl = ((import.meta.env?.VITE_N8N_WEBHOOK_URL as string | undefined) ?? "").trim();
const envUrlIsValid = rawEnvUrl !== "" && validateWebhookUrl(rawEnvUrl).valid;

export const DEFAULT_WEBHOOK: WebhookConfig = {
  url: envUrlIsValid ? rawEnvUrl : "/v1/invoice/create",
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
        if ("api_key" in parsed) {
          delete parsed.api_key;
          window.localStorage.setItem("cutroom.webhook", JSON.stringify(parsed));
        }
      }
    } catch {
      /* ignore */
    }
  }, []);

  const validStoredUrl = validateWebhookUrl(stored.url || "").valid;
  const cfg: WebhookConfig = {
    url: validStoredUrl ? stored.url : DEFAULT_WEBHOOK.url,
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
  client: {
    client_id: string;
    name: string;
    email: string;
    phone: string;
    address: string;
    company: string;
  };
  invoice_meta: { currency: Currency; tax_rate: number; discount: number; due_days: number; project_context: string };
  line_items: { description: string; quantity: number; unit_price: number }[];
}

export function buildPayload(args: {
  idempotency_key: string;
  client: Client;
  line_items: LineItem[];
  currency: Currency;
  tax_rate: number;
  discount: number;
  due_days: number;
  project_context: string;
  billing_email?: string;
  billing_phone?: string;
  billing_address?: string;
}): InvoicePayload {
  return {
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
}

export interface DispatchResult {
  ok: boolean;
  message: string;
  detail?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function dispatchInvoice(payload: InvoicePayload, cfg: WebhookConfig): Promise<DispatchResult> {
  const check = validateWebhookUrl(cfg.url);
  if (!check.valid) {
    return { ok: false, message: "Invalid webhook URL", detail: check.reason };
  }
  if (cfg.demo) {
    await sleep(750);
    return { ok: true, message: "Invoice recorded (demo mode)", detail: "Saved locally to ledger." };
  }
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10_000);
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (cfg.api_key.trim()) {
      headers["x-api-key"] = cfg.api_key.trim();
    }
    const res = await fetch(cfg.url.trim(), {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, message: `Webhook responded ${res.status}`, detail: text.slice(0, 180) };
    }
    const text = await res.text().catch(() => "");
    let detail = "Accepted by webhook workflow.";
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object") detail = JSON.stringify(parsed).slice(0, 180);
    } catch {
      if (text) detail = text.slice(0, 180);
    }
    return { ok: true, message: "Accepted by webhook", detail };
  } catch (err) {
    return { ok: false, message: "Webhook unreachable", detail: err instanceof Error ? err.message : String(err) };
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
