import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Check, FilePlus2, LayoutList, Settings2, Users, X } from "lucide-react";
import {
  SEED_CLIENTS,
  SEED_PRESETS,
  fmtDate,
  itemsSummary,
  money,
  seedInvoices,
  totalsOf,
  type Client,
  type Invoice,
  type Preset,
} from "./lib/data";
import {
  DEFAULT_WEBHOOK,
  buildPayload,
  dispatchInvoice,
  usePersistent,
  uuid,
  type WebhookConfig,
} from "./lib/store";
import Ledger from "./components/Ledger";
import Builder from "./components/Builder";
import ClientsTab from "./components/Clients";
import { Label, Micro, Modal, StatusPill, inputCls } from "./components/ui";

type Tab = "ledger" | "builder" | "clients";

const NAV: { key: Tab; label: string; icon: typeof LayoutList }[] = [
  { key: "ledger", label: "Ledger", icon: LayoutList },
  { key: "builder", label: "New Invoice", icon: FilePlus2 },
  { key: "clients", label: "Clients", icon: Users },
];

const TICKS = Array.from({ length: 40 }, (_, i) => `00:${String(i).padStart(2, "0")}:00:00`);

export default function App() {
  // localStorage-backed store — swap these four lines for Supabase/Postgres hooks later.
  const [clients, setClients] = usePersistent<Client[]>("cutroom.clients", SEED_CLIENTS);
  const [presets, setPresets] = usePersistent<Preset[]>("cutroom.presets", SEED_PRESETS);
  const [invoices, setInvoices] = usePersistent<Invoice[]>("cutroom.invoices", seedInvoices);
  const [cfg, setCfg] = usePersistent<WebhookConfig>("cutroom.webhook", DEFAULT_WEBHOOK);

  const [tab, setTab] = useState<Tab>("ledger");
  const [highlight, setHighlight] = useState<string | null>(null);
  const [breakdown, setBreakdown] = useState<Invoice | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<{ id: number; tone: "ok" | "err"; title: string; body?: string } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const notify = (tone: "ok" | "err", title: string, body?: string) =>
    setToast({ id: Date.now(), tone, title, body });

  /* ------------------------------------------------------------ mutations */

  const markPaid = (id: string) => {
    setInvoices((prev) =>
      prev.map((i) => {
        if (i.id !== id) return i;
        const created = new Date(i.created_at).getTime();
        return {
          ...i,
          status: "paid",
          paid_at: new Date().toISOString(),
          turnaround_days: Math.max(1, Math.round((Date.now() - created) / 86_400_000)),
        };
      }),
    );
    notify("ok", `${id} marked as paid`, "Ledger totals updated.");
  };

  const resend = async (inv: Invoice) => {
    const client = clients.find((c) => c.id === inv.client_id);
    if (!client) {
      notify("err", "Client missing", "This invoice references a deleted client.");
      return;
    }
    notify("ok", "Re-dispatching…", `${inv.id} → ${cfg.url}`);
    const res = await dispatchInvoice(
      buildPayload({
        idempotency_key: inv.idempotency_key || uuid(),
        client,
        line_items: inv.line_items,
        currency: inv.currency,
        tax_rate: inv.tax_rate,
        discount: inv.discount,
        due_days: inv.due_days,
        project_context: inv.project_context,
      }),
      cfg,
    );
    if (res.ok) notify("ok", `${inv.id} accepted`, res.detail || res.message);
    else notify("err", res.message, res.detail);
  };

  const handleBuilderResult = (r: { ok: boolean; message: string; detail?: string; invoice?: Invoice }) => {
    if (r.ok && r.invoice) {
      setInvoices((prev) => [r.invoice!, ...prev]);
      setHighlight(r.invoice.id);
      notify("ok", `${r.invoice.id} sent`, r.detail || r.message);
      window.setTimeout(() => setTab("ledger"), 1500);
      window.setTimeout(() => setHighlight(null), 7000);
    } else {
      notify("err", r.message, r.detail);
    }
  };

  const addClient = (c: Omit<Client, "id">) => {
    const id = `cli_${String(clients.length + 1).padStart(3, "0")}_${Math.random().toString(36).slice(2, 6)}`;
    const next = { ...c, id };
    setClients((prev) => [...prev, next]);
    notify("ok", `${c.name} saved`, "Currency & tax now autofill on every invoice.");
    return next;
  };

  /* --------------------------------------------------------------- render */

  const openBuilder = () => setTab("builder");

  return (
    <div className="min-h-screen bg-paper text-ink">
      <div className="dot-grid pointer-events-none fixed inset-0 z-0" aria-hidden />

      {/* ------------------------------------------------- timecode ruler */}
      <div className="fixed inset-x-0 top-0 z-50 h-7 overflow-hidden border-b border-hair bg-white/85 backdrop-blur-sm">
        <div className="flex h-full items-stretch">
          {TICKS.map((t, i) => (
            <span key={t} className="flex w-[168px] shrink-0 items-center gap-2 border-r border-hair pl-2">
              <span className={`h-full w-px ${i % 5 === 0 ? "bg-ink/40" : "bg-ink/10"}`} />
              <span className={`font-mono text-[9px] tracking-tight ${i % 5 === 0 ? "text-ink/70" : "text-mute/70"}`}>
                {t}
              </span>
            </span>
          ))}
        </div>
        <span className="absolute left-[34%] top-0 h-full w-[1.5px] bg-overdue" aria-hidden>
          <span className="absolute -left-[4px] top-0 h-0 w-0 border-x-[5px] border-t-[6px] border-x-transparent border-t-overdue" />
        </span>
      </div>

      {/* ------------------------------------------------------- left rail */}
      <nav className="fixed bottom-0 left-0 top-7 z-40 hidden w-[76px] flex-col items-center border-r border-hair bg-white md:flex">
        <div className="mt-4 flex h-11 w-11 items-center justify-center rounded-lg bg-ink" aria-hidden>
          <svg viewBox="0 0 24 24" className="h-5 w-5">
            <path d="M8 5.5v13l11-6.5z" fill="#FAF9F6" />
            <rect x="3" y="5" width="2" height="14" rx="1" fill="#DC2626" />
          </svg>
        </div>

        <div className="mt-7 flex flex-col gap-2">
          {NAV.map(({ key, label, icon: Icon }) => {
            const active = tab === key;
            return (
              <button
                key={key}
                onClick={() => setTab(key)}
                title={label}
                aria-label={label}
                aria-current={active ? "page" : undefined}
                className={`relative flex h-12 w-12 items-center justify-center rounded-xl transition ${
                  active ? "text-white" : "text-mute hover:bg-paper hover:text-ink"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="railActive"
                    transition={{ type: "spring", stiffness: 480, damping: 38 }}
                    className="absolute inset-0 rounded-xl bg-ink"
                  />
                )}
                <Icon size={19} className="relative" strokeWidth={active ? 2.4 : 2} />
              </button>
            );
          })}
        </div>

        <div className="mt-auto flex flex-col items-center gap-4 pb-5">
          <span
            className="font-mono text-[10px] font-bold tracking-[0.3em] text-mute"
            style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
          >
            CUT/ROOM
          </span>
          <button
            onClick={() => setSettingsOpen(true)}
            title="Webhook settings"
            aria-label="Webhook settings"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-hair text-mute transition hover:border-ink hover:text-ink"
          >
            <Settings2 size={18} />
          </button>
        </div>
      </nav>

      {/* ------------------------------------------------------------ main */}
      <main className="relative z-10 min-h-screen pt-7 md:pl-[76px]">
        <div className="mx-auto max-w-[1460px] px-4 py-6 pb-28 sm:px-6 md:px-8 md:py-8 md:pb-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            >
              {tab === "ledger" && (
                <Ledger
                  invoices={invoices}
                  clients={clients}
                  highlight={highlight}
                  onNew={openBuilder}
                  onMarkPaid={markPaid}
                  onBreakdown={setBreakdown}
                  onResend={(i) => void resend(i)}
                />
              )}
              {tab === "builder" && (
                <Builder
                  clients={clients}
                  presets={presets}
                  invoices={invoices}
                  cfg={cfg}
                  onAddClient={addClient}
                  onResult={handleBuilderResult}
                  onOpenSettings={() => setSettingsOpen(true)}
                  onCancel={() => setTab("ledger")}
                />
              )}
              {tab === "clients" && (
                <ClientsTab
                  clients={clients}
                  presets={presets}
                  onAddClient={addClient}
                  onUpdateClient={(c) => setClients((prev) => prev.map((x) => (x.id === c.id ? c : x)))}
                  onDeleteClient={(id) => setClients((prev) => prev.filter((x) => x.id !== id))}
                  onAddPreset={(p) => setPresets((prev) => [...prev, { ...p, id: `svc_${Date.now()}` }])}
                  onUpdatePreset={(p) => setPresets((prev) => prev.map((x) => (x.id === p.id ? p : x)))}
                  onDeletePreset={(id) => setPresets((prev) => prev.filter((x) => x.id !== id))}
                />
              )}
            </motion.div>
          </AnimatePresence>

          <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-hair pt-5 pb-4">
            <span className="font-mono text-[10.5px] text-mute">
              CUT/ROOM · editor's invoicing desk · v1.0
            </span>
            <span className="font-mono text-[10.5px] text-mute">
              n8n {cfg.demo ? "· demo mode" : `· ${cfg.url}`}
            </span>
          </footer>
        </div>
      </main>

      {/* ------------------------------------------------------ mobile nav */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-hair bg-white md:hidden">
        {NAV.map(({ key, label, icon: Icon }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`relative flex flex-1 flex-col items-center gap-1 py-3 text-[10px] font-bold transition ${
                active ? "text-white" : "text-mute"
              }`}
            >
              {active && (
                <motion.span layoutId="mobileActive" transition={{ type: "spring", stiffness: 480, damping: 38 }} className="absolute inset-x-2 inset-y-1 rounded-lg bg-ink" />
              )}
              <Icon size={18} className="relative" strokeWidth={active ? 2.4 : 2} />
              <span className="relative">{label}</span>
            </button>
          );
        })}
        <button onClick={() => setSettingsOpen(true)} className="relative flex flex-1 flex-col items-center gap-1 py-3 text-[10px] font-bold text-mute">
          <Settings2 size={18} />
          <span>Setup</span>
        </button>
      </nav>

      {/* -------------------------------------------------------- breakdown */}
      <Modal
        open={Boolean(breakdown)}
        onClose={() => setBreakdown(null)}
        kicker={breakdown ? `${breakdown.currency} · ${breakdown.due_days === 0 ? "due on receipt" : `Net ${breakdown.due_days}`}` : ""}
        title={breakdown ? `Invoice ${breakdown.id}` : ""}
        width="max-w-xl"
      >
        {breakdown && (
          <Breakdown
            inv={invoices.find((i) => i.id === breakdown.id) ?? breakdown}
            client={clients.find((c) => c.id === breakdown.client_id)}
            onResend={() => void resend(breakdown)}
            onMarkPaid={(id) => {
              markPaid(id);
              setBreakdown(null);
            }}
          />
        )}
      </Modal>

      {/* --------------------------------------------------------- settings */}
      <Modal open={settingsOpen} onClose={() => setSettingsOpen(false)} kicker="n8n outbound automation" title="Webhook Settings">
        <div className="space-y-4">
          <label className="block">
            <Label hint="POST">Webhook URL</Label>
            <input className={`${inputCls} font-mono text-[13px]`} value={cfg.url} onChange={(e) => setCfg({ ...cfg, url: e.target.value })} />
          </label>
          <label className="block">
            <Label hint="x-api-key">API key</Label>
            <input
              type="password"
              className={`${inputCls} font-mono text-[13px]`}
              placeholder="sk_live_…"
              value={cfg.api_key}
              onChange={(e) => setCfg({ ...cfg, api_key: e.target.value })}
            />
          </label>

          <button
            onClick={() => setCfg({ ...cfg, demo: !cfg.demo })}
            className="flex w-full items-center justify-between rounded-lg border border-hair bg-paper/70 px-4 py-3 text-left transition hover:border-ink"
          >
            <span>
              <span className="block text-[13px] font-bold">Demo mode</span>
              <span className="block text-[12px] text-mute">Validate &amp; log the payload without hitting the network.</span>
            </span>
            <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${cfg.demo ? "bg-ink" : "bg-hair"}`}>
              <motion.span layout transition={{ type: "spring", stiffness: 500, damping: 34 }} className={`absolute top-1 h-4 w-4 rounded-full bg-white ${cfg.demo ? "left-6" : "left-1"}`} />
            </span>
          </button>

          <div className="rounded-lg bg-paper p-3 font-mono text-[11px] leading-relaxed text-mute">
            <p>env: VITE_N8N_WEBHOOK_URL</p>
            <p>env: VITE_N8N_API_KEY</p>
            <p className="mt-2 text-ink/70">headers: Content-Type: application/json · x-api-key: …</p>
          </div>

          <div className="flex gap-2">
            <button onClick={() => setSettingsOpen(false)} className="flex-1 rounded-md bg-ink px-4 py-2.5 text-[13px] font-bold text-white">
              Save settings
            </button>
            <button onClick={() => setCfg(DEFAULT_WEBHOOK)} className="rounded-md border border-hair px-4 py-2.5 text-[13px] font-bold text-mute">
              Reset
            </button>
          </div>
        </div>
      </Modal>

      {/* ------------------------------------------------------------ toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, x: 30, y: -6 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, x: 30 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className="fixed right-4 top-11 z-[60] w-[min(340px,calc(100vw-2rem))] overflow-hidden rounded-lg border border-hair bg-white shadow-lift"
          >
            <div className={`h-1 w-full ${toast.tone === "ok" ? "bg-paid" : "bg-overdue"}`} />
            <div className="flex gap-3 p-4">
              <span
                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                  toast.tone === "ok" ? "bg-paidsoft text-paid" : "bg-overduesoft text-overdue"
                }`}
              >
                {toast.tone === "ok" ? <Check size={13} /> : <X size={13} />}
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-bold leading-tight">{toast.title}</p>
                {toast.body && <p className="mt-1 break-words font-mono text-[11px] leading-snug text-mute">{toast.body}</p>}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Breakdown({
  inv,
  client,
  onResend,
  onMarkPaid,
}: {
  inv: Invoice;
  client?: Client;
  onResend: () => void;
  onMarkPaid: (id: string) => void;
}) {
  const t = totalsOf(inv);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg bg-paper p-4">
        <div>
          <Micro>Billed to</Micro>
          <p className="mt-1.5 text-sm font-bold">{client?.name ?? "—"}</p>
          <p className="text-[12.5px] text-mute">{client?.company}</p>
          <p className="font-mono text-[11.5px] text-mute">{client?.email}</p>
        </div>
        <div className="text-right">
          <StatusPill status={inv.status} />
          <p className="mt-2 font-mono text-[11.5px] text-mute">issued {fmtDate(inv.created_at)}</p>
          <p className="font-mono text-[11.5px] text-mute">due {fmtDate(inv.due_date)}</p>
        </div>
      </div>

      <div>
        <Micro>Line items</Micro>
        <ul className="mt-2 divide-y divide-hair">
          {inv.line_items.map((li) => (
            <li key={li.id} className="flex items-baseline justify-between gap-4 py-2.5">
              <span className="min-w-0 text-[13.5px]">
                <span className="font-mono text-[12px] text-mute">{li.quantity}×</span> {li.description}
              </span>
              <span className="shrink-0 font-mono text-[13px] font-bold tabular">{money(li.quantity * li.unit_price, inv.currency)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-1 font-mono text-[10.5px] text-mute">{itemsSummary(inv.line_items)}</p>
      </div>

      <div className="space-y-1.5 border-t border-hair pt-3 text-[13px]">
        <div className="flex justify-between">
          <span className="text-mute">Subtotal</span>
          <span className="font-mono font-semibold tabular">{money(t.subtotal, inv.currency)}</span>
        </div>
        {t.discount > 0 && (
          <div className="flex justify-between">
            <span className="text-mute">Discount</span>
            <span className="font-mono font-semibold tabular">− {money(t.discount, inv.currency)}</span>
          </div>
        )}
        {inv.tax_rate > 0 && (
          <div className="flex justify-between">
            <span className="text-mute">Tax {inv.tax_rate}%</span>
            <span className="font-mono font-semibold tabular">{money(t.tax, inv.currency)}</span>
          </div>
        )}
        <div className="flex items-baseline justify-between border-t-2 border-ink pt-2.5">
          <span className="text-sm font-extrabold">Total</span>
          <span className="font-mono text-xl font-bold tabular">{money(t.total, inv.currency)}</span>
        </div>
      </div>

      <div className="rounded-lg bg-paper p-3">
        <Micro>Idempotency key</Micro>
        <p className="mt-1 break-all font-mono text-[11px] text-mute">{inv.idempotency_key}</p>
        <p className="mt-2 break-all font-mono text-[11px] text-mute">context: {inv.project_context}</p>
      </div>

      <div className="flex gap-2">
        <button onClick={onResend} className="flex-1 rounded-md bg-ink px-4 py-2.5 text-[13px] font-bold text-white transition hover:bg-black">
          Resend to n8n webhook
        </button>
        <button
          onClick={() => onMarkPaid(inv.id)}
          disabled={inv.status === "paid"}
          className="rounded-md border border-hair px-4 py-2.5 text-[13px] font-bold text-mute transition hover:text-ink disabled:opacity-40"
        >
          Mark paid
        </button>
      </div>
    </div>
  );
}
