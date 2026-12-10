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

const envUrl = (import.meta.env.VITE_N8N_WEBHOOK_URL as string | undefined) ?? "";
const envKey = (import.meta.env.VITE_N8N_API_KEY as string | undefined) ?? "";

export const DEFAULT_WEBHOOK: WebhookConfig = {
  url: envUrl || "/v1/invoice/create",
  api_key: envKey,
  demo: envUrl.trim() === "",
};

export interface InvoicePayload {
  idempotency_key: string;
  client: { client_id: string; name: string; email: string; company: string };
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
}): InvoicePayload {
  return {
    idempotency_key: args.idempotency_key,
    client: { client_id: args.client.id, name: args.client.name, email: args.client.email, company: args.client.company },
    invoice_meta: {
      currency: args.currency,
      tax_rate: args.tax_rate,
      discount: args.discount,
      due_days: args.due_days,
      project_context: args.project_context,
    },
    line_items: args.line_items.map((i) => ({ description: i.description, quantity: i.quantity, unit_price: i.unit_price })),
  };
}

export interface DispatchResult {
  ok: boolean;
  message: string;
  detail?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function dispatchInvoice(payload: InvoicePayload, cfg: WebhookConfig): Promise<DispatchResult> {
  if (cfg.demo) {
    await sleep(1400);
    // eslint-disable-next-line no-console
    console.info("[CUT/ROOM → n8n demo] POST", cfg.url, payload);
    return { ok: true, message: "Demo mode — payload validated", detail: "No live n8n URL configured." };
  }
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": cfg.api_key },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, message: `n8n responded ${res.status}`, detail: text.slice(0, 180) };
    }
    const text = await res.text().catch(() => "");
    let detail = "Accepted by n8n workflow.";
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object") detail = JSON.stringify(parsed).slice(0, 180);
    } catch {
      if (text) detail = text.slice(0, 180);
    }
    return { ok: true, message: "Accepted by n8n", detail };
  } catch (err) {
    return { ok: false, message: "Webhook unreachable", detail: err instanceof Error ? err.message : String(err) };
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
