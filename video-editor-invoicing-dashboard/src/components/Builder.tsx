import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, FileDown, Mail, MapPin, Phone, Plus, Send, Settings2, Sparkles, Trash2 } from "lucide-react";
import {
  DUE_TERMS,
  fmtDate,
  money,
  nextInvoiceId,
  totalsOf,
  type Client,
  type Currency,
  type Invoice,
  type LineItem,
  type Preset,
} from "../lib/data";
import { buildPayload, dispatchInvoice, uuid, type WebhookConfig } from "../lib/store";
import { Counter, Label, Micro, inputCls } from "./ui";

type Phase = "idle" | "sending" | "sent" | "error";

interface Props {
  clients: Client[];
  presets: Preset[];
  invoices: Invoice[];
  cfg: WebhookConfig;
  onAddClient: (c: Omit<Client, "id">) => Client;
  onResult: (r: { ok: boolean; message: string; detail?: string; invoice?: Invoice }) => void;
  onDownloadDraftPdf: (inv: Invoice) => void;
  onOpenSettings: () => void;
  onCancel: () => void;
}

const CURRENCIES: Currency[] = ["USD", "INR", "EUR", "GBP"];

export default function Builder({
  clients,
  presets,
  invoices,
  cfg,
  onAddClient,
  onResult,
  onDownloadDraftPdf,
  onOpenSettings,
  onCancel,
}: Props) {
  const [clientId, setClientId] = useState(clients[0]?.id ?? "");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({
    name: "",
    email: "",
    phone: "",
    address: "",
    company: "",
    currency: "USD" as Currency,
    tax_rate: 0,
  });

  const client = clients.find((c) => c.id === clientId);

  const [billingEmail, setBillingEmail] = useState(clients[0]?.email ?? "");
  const [billingPhone, setBillingPhone] = useState(clients[0]?.phone ?? "");
  const [billingAddress, setBillingAddress] = useState(clients[0]?.address ?? "");

  const [currency, setCurrency] = useState<Currency>(clients[0]?.currency ?? "USD");
  const [taxRate, setTaxRate] = useState(clients[0]?.tax_rate ?? 0);
  const [discount, setDiscount] = useState(0);
  const [dueDays, setDueDays] = useState(7);
  const [context, setContext] = useState("");

  useEffect(() => {
    if (!client) return;
    setBillingEmail(client.email ?? "");
    setBillingPhone(client.phone ?? "");
    setBillingAddress(client.address ?? "");
  }, [client?.id, client?.email, client?.phone, client?.address]);

  const [items, setItems] = useState<LineItem[]>([
    {
      id: `li_${Date.now()}_0`,
      description: presets[0]?.name ?? "Editing service",
      quantity: 1,
      unit_price: presets[0]?.unit_price ?? 0,
      preset_id: presets[0]?.id,
    },
  ]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [idem, setIdem] = useState(() => uuid());

  const nextId = nextInvoiceId(invoices);
  const totals = useMemo(() => totalsOf({ line_items: items, discount, tax_rate: taxRate }), [items, discount, taxRate]);
  const dueDate = useMemo(() => new Date(Date.now() + dueDays * 86_400_000), [dueDays]);

  const pickClient = (c: Client) => {
    setClientId(c.id);
    setCurrency(c.currency);
    setTaxRate(c.tax_rate);
    setBillingEmail(c.email);
    setBillingPhone(c.phone);
    setBillingAddress(c.address);
    setPickerOpen(false);
    setAdding(false);
    setQuery("");
  };

  const filtered = clients.filter((c) =>
    `${c.name} ${c.company} ${c.email} ${c.phone ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const setItem = (id: string, patch: Partial<LineItem>) =>
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  const addItem = () =>
    setItems((prev) => [
      ...prev,
      { id: `li_${Date.now()}_${prev.length}`, description: "", quantity: 1, unit_price: 0 },
    ]);

  const removeItem = (id: string) => setItems((prev) => (prev.length > 1 ? prev.filter((i) => i.id !== id) : prev));

  const valid = Boolean(client) && items.some((i) => i.description.trim() && i.quantity > 0);

  const buildDraftInvoice = (): Invoice => ({
    id: nextId,
    client_id: client?.id ?? "",
    project_context: context || "Untitled edit",
    currency,
    tax_rate: taxRate,
    discount,
    due_days: dueDays,
    created_at: new Date().toISOString(),
    due_date: dueDate.toISOString(),
    status: "sent",
    line_items: items.filter((i) => i.description.trim()).map((i) => ({ ...i })),
    turnaround_days: 0,
    idempotency_key: idem,
    billing_email: billingEmail.trim() || client?.email || "—",
    billing_phone: billingPhone.trim() || client?.phone || "—",
    billing_address: billingAddress.trim() || client?.address || "—",
  });

  async function submit() {
    if (!client || !valid || phase === "sending" || phase === "sent") return;
    setPhase("sending");
    setError("");
    const payload = buildPayload({
      idempotency_key: idem,
      client,
      line_items: items.filter((i) => i.description.trim()),
      currency,
      tax_rate: taxRate,
      discount,
      due_days: dueDays,
      project_context: context,
      billing_email: billingEmail,
      billing_phone: billingPhone,
      billing_address: billingAddress,
    });
    const res = await dispatchInvoice(payload, cfg);
    if (!res.ok) {
      setPhase("error");
      setError(res.detail || res.message);
      onResult({ ok: false, message: res.message, detail: res.detail });
      setTimeout(() => setPhase("idle"), 2600);
      return;
    }
    const invoice = buildDraftInvoice();
    setPhase("sent");
    onResult({ ok: true, message: res.message, detail: res.detail, invoice });
    setIdem(uuid());
    setTimeout(() => {
      setPhase("idle");
      setContext("");
      setDiscount(0);
      setItems([
        {
          id: `li_${Date.now()}_reset`,
          description: presets[0]?.name ?? "",
          quantity: 1,
          unit_price: presets[0]?.unit_price ?? 0,
          preset_id: presets[0]?.id,
        },
      ]);
    }, 2200);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,430px)]">
      {/* ------------------------------------------------------- left: form */}
      <motion.form
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="min-w-0 space-y-5"
      >
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Micro>Invoice builder</Micro>
            <h2 className="mt-1.5 text-[clamp(1.5rem,3vw,2.1rem)] font-extrabold leading-none tracking-[-0.035em]">
              New Invoice
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-md border border-hair bg-white px-2.5 py-1.5 font-mono text-[11.5px] font-bold">
              {nextId}
            </span>
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md border border-hair bg-white px-3 py-1.5 text-[12px] font-bold text-mute transition hover:text-ink"
            >
              Discard
            </button>
          </div>
        </header>

        {/* client & contact details */}
        <section className="rounded-xl border border-hair bg-white p-4 sm:p-5 shadow-sheet">
          <div className="mb-3 flex items-center justify-between">
            <Micro>01 · Client &amp; Invoice Details</Micro>
            <span className="font-mono text-[10px] text-mute">1-click autofill</span>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setPickerOpen((v) => !v)}
              aria-expanded={pickerOpen}
              className={`${inputCls} flex items-center justify-between gap-3 text-left`}
            >
              <span className="min-w-0">
                {client ? (
                  <>
                    <span className="block truncate font-semibold">{client.name}</span>
                    <span className="block truncate text-[12px] text-mute">
                      {client.company} · {client.email}
                    </span>
                  </>
                ) : (
                  <span className="text-mute">Select a saved client…</span>
                )}
              </span>
              <ChevronDown size={16} className={`shrink-0 text-mute transition ${pickerOpen ? "rotate-180" : ""}`} />
            </button>

            <AnimatePresence>
              {pickerOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.99 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.99 }}
                  transition={{ duration: 0.18 }}
                  className="absolute left-0 right-0 top-full z-30 mt-2 overflow-hidden rounded-lg border border-hair bg-white shadow-lift"
                >
                  <div className="border-b border-hair p-2">
                    <input
                      autoFocus
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search clients…"
                      className="w-full rounded-md bg-paper px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ink/10"
                    />
                  </div>
                  <ul className="max-h-60 overflow-y-auto py-1">
                    {filtered.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => pickClient(c)}
                          className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-paper ${
                            c.id === clientId ? "bg-paper" : ""
                          }`}
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-[11px] font-extrabold text-white">
                            {c.name.charAt(0)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-bold">{c.name}</span>
                            <span className="block truncate text-[11.5px] text-mute">{c.company}</span>
                          </span>
                          <span className="shrink-0 rounded bg-paper px-1.5 py-1 font-mono text-[10px] text-mute">
                            {c.currency} · {c.tax_rate}%
                          </span>
                          {c.id === clientId && <Check size={14} className="shrink-0 text-paid" />}
                        </button>
                      </li>
                    ))}
                    {filtered.length === 0 && (
                      <li className="px-3 py-3 text-[12.5px] text-mute">No saved client matches “{query}”.</li>
                    )}
                  </ul>
                  <div className="border-t border-hair p-2">
                    <button
                      type="button"
                      onClick={() => setAdding((v) => !v)}
                      className="flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-hair py-2 text-[12.5px] font-bold text-mute transition hover:border-ink hover:text-ink"
                    >
                      <Plus size={14} /> Add new client
                    </button>
                    <AnimatePresence>
                      {adding && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          className="overflow-hidden"
                        >
                          <div className="grid gap-2 pt-3 sm:grid-cols-2">
                            <input className={inputCls} placeholder="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                            <input className={inputCls} placeholder="Company" value={draft.company} onChange={(e) => setDraft({ ...draft, company: e.target.value })} />
                            <input className={inputCls} placeholder="Email-ID" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
                            <input className={inputCls} placeholder="Mobile Number" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
                            <input className={`${inputCls} sm:col-span-2`} placeholder="Address" value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} />
                            <div className="grid grid-cols-2 gap-2 sm:col-span-2">
                              <select className={inputCls} value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value as Currency })}>
                                {CURRENCIES.map((c) => (
                                  <option key={c}>{c}</option>
                                ))}
                              </select>
                              <input className={inputCls} type="number" placeholder="Tax %" value={draft.tax_rate} onChange={(e) => setDraft({ ...draft, tax_rate: Number(e.target.value) })} />
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                if (!draft.name.trim()) return;
                                const created = onAddClient({
                                  name: draft.name.trim(),
                                  company: draft.company.trim() || "—",
                                  email: draft.email.trim() || "—",
                                  phone: draft.phone.trim() || "—",
                                  address: draft.address.trim() || "—",
                                  currency: draft.currency,
                                  tax_rate: draft.tax_rate,
                                });
                                pickClient(created);
                                setDraft({ name: "", email: "", phone: "", address: "", company: "", currency: "USD", tax_rate: 0 });
                                setAdding(false);
                              }}
                              className="rounded-md bg-ink px-4 py-2.5 text-[13px] font-bold text-white sm:col-span-2"
                            >
                              Save &amp; select client
                            </button>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <Label>Email-ID</Label>
              <input
                type="email"
                aria-label="Email-ID"
                className={inputCls}
                placeholder="client@studio.com"
                value={billingEmail}
                onChange={(e) => setBillingEmail(e.target.value)}
              />
            </label>
            <label className="block">
              <Label>Mobile Number</Label>
              <input
                type="tel"
                aria-label="Mobile Number"
                className={inputCls}
                placeholder="+1 (310) 555-0148"
                value={billingPhone}
                onChange={(e) => setBillingPhone(e.target.value)}
              />
            </label>
            <label className="block sm:col-span-2">
              <Label>Address</Label>
              <input
                aria-label="Address"
                className={inputCls}
                placeholder="Street address, suite, city, postal code"
                value={billingAddress}
                onChange={(e) => setBillingAddress(e.target.value)}
              />
            </label>
          </div>
        </section>

        {/* line items */}
        <section className="rounded-xl border border-hair bg-white p-4 sm:p-5 shadow-sheet">
          <div className="mb-3 flex items-center justify-between">
            <Micro>02 · Line Items</Micro>
            <span className="font-mono text-[10px] text-mute">{items.length} row{items.length > 1 ? "s" : ""}</span>
          </div>

          <div className="hidden gap-2 pb-2 md:grid md:grid-cols-[minmax(0,1.15fr)_minmax(0,1.35fr)_72px_112px_34px]">
            <Micro>Service preset</Micro>
            <Micro>Description</Micro>
            <Micro>Qty</Micro>
            <Micro className="text-right">Unit price</Micro>
            <span />
          </div>

          <AnimatePresence initial={false} mode="popLayout">
            {items.map((it) => (
              <motion.div
                key={it.id}
                layout
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ type: "spring", stiffness: 340, damping: 34 }}
                className="overflow-hidden"
              >
                <div className="mb-2.5 grid gap-2.5 rounded-lg border border-hair bg-paper/60 p-3 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1.35fr)_72px_112px_34px] md:items-center md:p-2.5">
                  <div>
                    <span className="mb-1 block md:hidden">
                      <Micro>Preset</Micro>
                    </span>
                    <div className="relative">
                      <select
                        aria-label="Service preset"
                        value={it.preset_id ?? ""}
                        onChange={(e) => {
                          const p = presets.find((x) => x.id === e.target.value);
                          if (p) setItem(it.id, { preset_id: p.id, description: p.name, unit_price: p.unit_price });
                          else setItem(it.id, { preset_id: undefined });
                        }}
                        className={`${inputCls} appearance-none pr-8`}
                      >
                        <option value="">Custom / one-off</option>
                        {presets.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-mute" />
                    </div>
                  </div>

                  <div>
                    <span className="mb-1 block md:hidden">
                      <Micro>Description</Micro>
                    </span>
                    <input
                      aria-label="Description"
                      className={inputCls}
                      placeholder="What did you deliver?"
                      value={it.description}
                      onChange={(e) => setItem(it.id, { description: e.target.value })}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 md:contents">
                    <div>
                      <span className="mb-1 block md:hidden">
                        <Micro>Qty</Micro>
                      </span>
                      <input
                        aria-label="Quantity"
                        type="number"
                        min={1}
                        className={`${inputCls} text-center font-mono tabular`}
                        value={it.quantity}
                        onChange={(e) => setItem(it.id, { quantity: Math.max(0, Number(e.target.value)) })}
                      />
                    </div>

                    <div>
                      <span className="mb-1 block md:hidden">
                        <Micro>Unit price</Micro>
                      </span>
                      <div className="relative">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[12px] text-mute">
                          {currency === "INR" ? "₹" : currency === "EUR" ? "€" : currency === "GBP" ? "£" : "$"}
                        </span>
                        <input
                          aria-label="Unit price"
                          type="number"
                          min={0}
                          step="0.01"
                          className={`${inputCls} pl-7 text-right font-mono tabular`}
                          value={it.unit_price}
                          onChange={(e) => setItem(it.id, { unit_price: Number(e.target.value) })}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-hair pt-2 md:border-t-0 md:pt-0">
                    <span className="font-mono text-[12px] font-bold tabular md:hidden">
                      Row total: {money(it.quantity * it.unit_price, currency)}
                    </span>
                    <button
                      type="button"
                      aria-label="Remove line item"
                      onClick={() => removeItem(it.id)}
                      disabled={items.length === 1}
                      className="ml-auto rounded-md p-2 text-mute transition hover:bg-white hover:text-overdue disabled:opacity-30 disabled:hover:text-mute"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>

          <button
            type="button"
            onClick={addItem}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-hair py-3 text-[13px] font-bold text-mute transition hover:border-ink hover:bg-paper hover:text-ink"
          >
            <Plus size={15} /> Add Line Item
          </button>
        </section>

        {/* settings */}
        <section className="rounded-xl border border-hair bg-white p-4 sm:p-5 shadow-sheet">
          <Micro>03 · Invoice settings</Micro>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <label className="block">
              <Label>Currency</Label>
              <select className={inputCls} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <Label hint="%">Tax rate</Label>
              <input className={`${inputCls} font-mono tabular`} type="number" min={0} max={100} value={taxRate} onChange={(e) => setTaxRate(Number(e.target.value))} />
            </label>
            <label className="block">
              <Label hint={currency}>Discount</Label>
              <input className={`${inputCls} font-mono tabular`} type="number" min={0} value={discount} onChange={(e) => setDiscount(Number(e.target.value))} />
            </label>
            <label className="block">
              <Label>Due terms</Label>
              <select className={inputCls} value={dueDays} onChange={(e) => setDueDays(Number(e.target.value))}>
                {DUE_TERMS.map((t) => (
                  <option key={t.days} value={t.days}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="mt-4 block">
            <Label>Project context</Label>
            <input
              className={inputCls}
              placeholder="e.g. November YouTube & Reels editing batch"
              value={context}
              onChange={(e) => setContext(e.target.value)}
            />
          </label>
        </section>

        {/* send */}
        <section className="rounded-xl border border-hair bg-white p-4 sm:p-5 shadow-sheet">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <button
                type="submit"
                disabled={phase === "sending" || phase === "sent" || !valid}
                className={`relative h-14 w-full overflow-hidden rounded-lg px-6 text-[15px] font-extrabold tracking-tight transition-colors ${
                  phase === "sent"
                    ? "bg-paid text-white"
                    : phase === "error"
                      ? "bg-overdue text-white"
                      : `bg-ink text-white hover:bg-black ${valid ? "" : "opacity-45"}`
                }`}
              >
                {phase === "sending" && (
                  <>
                    <span className="absolute inset-x-0 bottom-0 h-8 border-t border-white/15 bg-white/5">
                      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => (
                        <span key={i} className="absolute top-0 h-2 w-px bg-white/30" style={{ left: `${(i + 1) * 8}%` }} />
                      ))}
                    </span>
                    <motion.span
                      aria-hidden
                      className="absolute bottom-0 top-0 w-[2px] bg-overdue"
                      initial={{ left: "-2%" }}
                      animate={{ left: "102%" }}
                      transition={{ duration: 1.1, repeat: Infinity, ease: "linear" }}
                    >
                      <span className="absolute -left-[4px] top-0 h-0 w-0 border-x-[5px] border-t-[6px] border-x-transparent border-t-overdue" />
                    </motion.span>
                  </>
                )}
                <span className="relative flex items-center justify-center gap-2">
                  {phase === "sending" ? (
                    <>Sending invoice…</>
                  ) : phase === "sent" ? (
                    <motion.span
                      initial={{ scale: 0.6 }}
                      animate={{ scale: [1, 1.16, 1] }}
                      transition={{ duration: 0.5 }}
                      className="flex items-center gap-2"
                    >
                      <Check size={18} /> Sent!
                    </motion.span>
                  ) : phase === "error" ? (
                    <>Failed — retry</>
                  ) : (
                    <>
                      <Send size={17} /> Generate &amp; Send Invoice
                    </>
                  )}
                </span>
              </button>
              {phase === "sent" && <Confetti />}
            </div>

            <button
              type="button"
              onClick={onOpenSettings}
              className="flex h-12 sm:h-14 items-center justify-center gap-2 rounded-lg border border-hair bg-white px-4 text-[13px] font-bold text-mute transition hover:text-ink"
            >
              <Settings2 size={16} /> Webhook
            </button>
          </div>

          {phase === "error" && (
            <p className="mt-3 text-[12px] text-overdue">{error || "Request failed."}</p>
          )}
        </section>
      </motion.form>

      {/* ------------------------------------------------- right: preview */}
      <motion.aside
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
        className="min-w-0 lg:sticky lg:top-14 lg:self-start"
      >
        <div className="mb-3 flex items-center justify-between">
          <Micro>Live paper preview</Micro>
          <span className="flex items-center gap-1.5 font-mono text-[10px] text-paid">
            <Sparkles size={11} /> realtime
          </span>
        </div>

        <div className="relative">
          <TornEdge />
          <div className="rounded-b-xl border border-t-0 border-hair bg-white px-4 pb-5 pt-4 sm:px-6 sm:pb-6 sm:pt-5 shadow-lift">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-[11px] font-bold tracking-[0.18em]">CUT/ROOM</p>
                <p className="mt-0.5 text-[11px] text-mute">Post-production · editing &amp; grade</p>
              </div>
              <div className="text-right">
                <p className="micro text-mute">Invoice</p>
                <p className="font-mono text-[15px] font-bold tracking-tight">{nextId}</p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 border-y border-hair py-3.5 sm:grid-cols-[1.35fr_1fr]">
              <div className="min-w-0 space-y-1">
                <p className="micro text-mute">Billed to</p>
                <p className="mt-1 text-[13px] font-bold">{client?.name ?? "— select a client —"}</p>
                <p className="text-[12px] text-mute">{client?.company}</p>
                <p className="flex items-center gap-1.5 truncate font-mono text-[11px] text-mute">
                  <Mail size={11} className="shrink-0" />
                  <span className="truncate">{billingEmail || client?.email || "—"}</span>
                </p>
                <p className="flex items-center gap-1.5 font-mono text-[11px] text-mute">
                  <Phone size={11} className="shrink-0" />
                  <span>{billingPhone || client?.phone || "—"}</span>
                </p>
                <p className="flex items-start gap-1.5 text-[11px] leading-snug text-mute">
                  <MapPin size={11} className="mt-0.5 shrink-0" />
                  <span>{billingAddress || client?.address || "—"}</span>
                </p>
              </div>
              <div className="flex justify-between border-t border-hair pt-2.5 sm:block sm:border-t-0 sm:pt-0 sm:text-right">
                <div>
                  <p className="micro text-mute">Issued</p>
                  <p className="mt-1 font-mono text-[12px] tabular">{fmtDate(new Date().toISOString())}</p>
                </div>
                <div className="text-right">
                  <p className="micro sm:mt-2 text-mute">Due</p>
                  <p className="mt-1 font-mono text-[12px] tabular">{fmtDate(dueDate.toISOString())}</p>
                </div>
              </div>
            </div>

            <ul className="mt-4 space-y-2.5">
              <AnimatePresence initial={false}>
                {items
                  .filter((i) => i.description.trim())
                  .map((i) => (
                    <motion.li
                      key={i.id}
                      layout
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      className="flex items-baseline justify-between gap-3 text-[12.5px]"
                    >
                      <span className="min-w-0 truncate">
                        <span className="font-mono text-[11px] text-mute">{i.quantity}×</span> {i.description}
                      </span>
                      <span className="h-px flex-1 translate-y-[-3px] border-b border-dotted border-hair" />
                      <span className="shrink-0 font-mono font-bold tabular">{money(i.quantity * i.unit_price, currency)}</span>
                    </motion.li>
                  ))}
              </AnimatePresence>
              {items.filter((i) => i.description.trim()).length === 0 && (
                <li className="py-6 text-center text-[12.5px] text-mute">Add a line item to see it here.</li>
              )}
            </ul>

            <div className="mt-5 space-y-1.5 border-t border-hair pt-3 text-[12.5px]">
              <Row label="Subtotal" value={money(totals.subtotal, currency)} />
              {totals.discount > 0 && <Row label="Discount" value={`− ${money(totals.discount, currency)}`} />}
              {taxRate > 0 && <Row label={`Tax ${taxRate}%`} value={money(totals.tax, currency)} />}
            </div>

            <div className="mt-3 flex items-end justify-between gap-3 border-t-2 border-ink pt-3">
              <div>
                <p className="micro text-mute">Total due</p>
                <p className="mt-1 font-mono text-[11px] text-mute">
                  {dueDays === 0 ? "Due on receipt" : `Net ${dueDays}`} · {currency}
                </p>
              </div>
              <p className="font-mono text-[clamp(1.4rem,3vw,1.9rem)] font-bold tracking-[-0.03em] tabular">
                <Counter value={totals.total} format={(n) => money(n, currency)} />
              </p>
            </div>

            {context && (
              <div className="mt-4 rounded-md bg-noteA/70 px-3 py-2">
                <p className="micro text-ink/55">Project</p>
                <p className="mt-1 text-[12.5px] leading-snug text-ink/85">{context}</p>
              </div>
            )}

            <div className="mt-5 border-t border-hair pt-4">
              <button
                type="button"
                disabled={!valid}
                onClick={() => onDownloadDraftPdf(buildDraftInvoice())}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-hair bg-paper px-4 py-2.5 text-[12.5px] font-bold text-ink transition hover:border-ink hover:bg-white disabled:opacity-40"
              >
                <FileDown size={15} /> Download Invoice PDF
              </button>
            </div>
          </div>
        </div>
      </motion.aside>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between">
      <span className="text-mute">{label}</span>
      <span className="font-mono font-semibold tabular">{value}</span>
    </div>
  );
}

function TornEdge() {
  const teeth = Array.from({ length: 44 }, (_, i) => `L${i * 9.1 + 4.5} ${i % 2 === 0 ? 3 : 9}`).join(" ");
  return (
    <svg className="block h-[11px] w-full drop-shadow-[0_-1px_1px_rgba(17,17,17,0.05)]" viewBox="0 0 400 11" preserveAspectRatio="none" aria-hidden>
      <path d={`M0 11 L0 6 ${teeth} L400 6 L400 11 Z`} fill="#ffffff" />
    </svg>
  );
}

function Confetti() {
  const bits = useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => ({
        x: (Math.random() - 0.5) * 340,
        y: -60 - Math.random() * 120,
        r: Math.random() * 540 - 270,
        c: ["#10B981", "#2563EB", "#D97706", "#DC2626", "#111111"][i % 5],
        d: 0.5 + Math.random() * 0.35,
        s: 5 + Math.random() * 5,
      })),
    [],
  );
  return (
    <span className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible" aria-hidden>
      {bits.map((b, i) => (
        <motion.span
          key={i}
          initial={{ opacity: 1, x: 0, y: 0, rotate: 0, scale: 1 }}
          animate={{ opacity: [1, 1, 0], x: b.x, y: [0, b.y, b.y + 60], rotate: b.r, scale: [1, 1, 0.7] }}
          transition={{ duration: 1.4, delay: b.d * 0.25, ease: "easeOut" }}
          className="absolute rounded-[2px]"
          style={{ width: b.s, height: b.s * 0.55, background: b.c }}
        />
      ))}
    </span>
  );
}
