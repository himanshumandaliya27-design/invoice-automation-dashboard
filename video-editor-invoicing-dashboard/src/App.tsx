import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  FileDown,
  FilePenLine,
  FilePlus2,
  LayoutList,
  Mail,
  MapPin,
  Palette,
  Phone,
  Send,
  Settings2,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  DEFAULT_INVOICE_STYLE,
  SEED_CLIENTS,
  SEED_PRESETS,
  convertDraftToFinalInvoice,
  fmtDate,
  itemsSummary,
  money,
  normalizeInvoiceStyle,
  seedInvoices,
  totalsOf,
  type Client,
  type Invoice,
  type InvoiceStyle,
  type Preset,
} from "./lib/data";
import {
  downloadClientsCsv,
  downloadClientsExcel,
  downloadInvoicePdf,
} from "./lib/exporters";
import {
  DEFAULT_WEBHOOK,
  buildPayload,
  dispatchInvoice,
  usePersistent,
  useWebhookConfig,
  uuid,
  validateWebhookUrl,
} from "./lib/store";
import Ledger from "./components/Ledger";
import Builder from "./components/Builder";
import ClientsTab from "./components/Clients";
import InvoiceCustomizer, { InvoiceWatermarkLayer, fontClassForStyle } from "./components/InvoiceCustomizer";
import { Label, Micro, Modal, StatusPill, inputCls } from "./components/ui";

type Tab = "ledger" | "builder" | "clients";

const NAV: { key: Tab; label: string; icon: typeof LayoutList }[] = [
  { key: "ledger", label: "Ledger", icon: LayoutList },
  { key: "builder", label: "New Invoice", icon: FilePlus2 },
  { key: "clients", label: "Clients", icon: Users },
];

const TICKS = Array.from({ length: 40 }, (_, i) => `00:${String(i).padStart(2, "0")}:00:00`);

export default function App() {
  const [clients, setClients] = usePersistent<Client[]>("cutroom.clients", SEED_CLIENTS);
  const [presets, setPresets] = usePersistent<Preset[]>("cutroom.presets", SEED_PRESETS);
  const [invoices, setInvoices] = usePersistent<Invoice[]>("cutroom.invoices", seedInvoices);
  const [defaultStyle, setDefaultStyle] = usePersistent<InvoiceStyle>("cutroom.invoiceStyle", DEFAULT_INVOICE_STYLE);
  const [cfg, setCfg] = useWebhookConfig();

  const [tab, setTab] = useState<Tab>("ledger");
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [breakdown, setBreakdown] = useState<Invoice | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; tone: "ok" | "err"; title: string; body?: string } | null>(null);

  // Backfill phone & address for any clients loaded from older localStorage snapshots
  useEffect(() => {
    const needsBackfill = clients.some((c) => !c.phone || !c.address);
    if (!needsBackfill) return;
    setClients((prev) =>
      prev.map((c) => {
        const seed = SEED_CLIENTS.find((s) => s.id === c.id);
        return {
          ...c,
          phone: c.phone || seed?.phone || "+1 (555) 010-2400",
          address: c.address || seed?.address || "Studio Billing Address",
        };
      }),
    );
  }, [clients, setClients]);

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

  const handleDownloadPdf = (inv: Invoice) => {
    const client = clients.find((c) => c.id === inv.client_id);
    downloadInvoicePdf(inv, client, defaultStyle);
    notify("ok", `${inv.id}.pdf downloaded`, client ? `Billed to ${client.name}` : undefined);
  };

  const handleSaveDefaultStyle = (style: InvoiceStyle) => {
    const clean = normalizeInvoiceStyle(style);
    setDefaultStyle(clean);
    notify("ok", "Default invoice style saved", "Applied automatically to new invoices.");
  };

  const handleUpdateInvoiceStyle = (
    invoiceId: string,
    updater: InvoiceStyle | ((prev: InvoiceStyle) => InvoiceStyle),
  ) => {
    setInvoices((prev) =>
      prev.map((i) => {
        if (i.id !== invoiceId) return i;
        const current = normalizeInvoiceStyle(i.style ?? defaultStyle);
        const next = typeof updater === "function" ? updater(current) : updater;
        return { ...i, style: normalizeInvoiceStyle(next) };
      }),
    );
  };

  const handleSaveDraft = (draftInvoice: Invoice, isUpdate: boolean) => {
    setInvoices((prev) => {
      const exists = prev.some((i) => i.id === draftInvoice.id);
      if (exists) {
        return prev.map((i) => (i.id === draftInvoice.id ? draftInvoice : i));
      }
      return [draftInvoice, ...prev];
    });
    setHighlight(draftInvoice.id);
    notify(
      "ok",
      isUpdate ? `${draftInvoice.id} draft updated` : `${draftInvoice.id} saved as draft`,
      "Edit anytime or convert to a final invoice once work is complete.",
    );
    window.setTimeout(() => setHighlight(null), 5000);
  };

  const handleEditDraft = (draft: Invoice) => {
    setBreakdown(null);
    setEditingDraftId(draft.id);
    setTab("builder");
  };

  const handleDeleteDraft = (id: string) => {
    setInvoices((prev) => prev.filter((i) => i.id !== id));
    if (editingDraftId === id) setEditingDraftId(null);
    if (breakdown?.id === id) setBreakdown(null);
    notify("ok", `${id} deleted`, "Draft removed from ledger.");
  };

  const handleConvertDraft = async (draft: Invoice) => {
    const client = clients.find((c) => c.id === draft.client_id);
    if (!client) {
      notify("err", "Client missing", "Select a valid client before converting this draft.");
      return;
    }
    const res = await dispatchInvoice(
      buildPayload({
        idempotency_key: draft.idempotency_key || uuid(),
        client,
        line_items: draft.line_items,
        currency: draft.currency,
        tax_rate: draft.tax_rate,
        discount: draft.discount,
        due_days: draft.due_days,
        project_context: draft.project_context,
        billing_email: draft.billing_email,
        billing_phone: draft.billing_phone,
        billing_address: draft.billing_address,
      }),
      cfg,
    );
    if (!res.ok) {
      notify("err", res.message, res.detail);
      return;
    }
    const finalized = convertDraftToFinalInvoice(draft, invoices);
    setInvoices((prev) => [finalized, ...prev.filter((i) => i.id !== draft.id)]);
    if (editingDraftId === draft.id) setEditingDraftId(null);
    if (breakdown?.id === draft.id) setBreakdown(null);
    setHighlight(finalized.id);
    notify("ok", `${draft.id} converted to ${finalized.id}`, "Final invoice issued and recorded in ledger.");
    window.setTimeout(() => setHighlight(null), 7000);
  };

  const handleExportClientsCsv = () => {
    downloadClientsCsv(clients, invoices);
    notify("ok", "Client CSV exported", `${clients.length} client records downloaded.`);
  };

  const handleExportClientsExcel = () => {
    downloadClientsExcel(clients, invoices);
    notify("ok", "Client Excel file exported", `${clients.length} client records downloaded (.xls).`);
  };

  const resend = async (inv: Invoice) => {
    const client = clients.find((c) => c.id === inv.client_id);
    if (!client) {
      notify("err", "Client missing", "This invoice references a deleted client.");
      return;
    }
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
        billing_email: inv.billing_email,
        billing_phone: inv.billing_phone,
        billing_address: inv.billing_address,
      }),
      cfg,
    );
    if (res.ok) notify("ok", `${inv.id} dispatched`, res.detail || res.message);
    else notify("err", res.message, res.detail);
  };

  const handleBuilderResult = (r: {
    ok: boolean;
    message: string;
    detail?: string;
    invoice?: Invoice;
    convertedFromDraftId?: string;
  }) => {
    if (r.ok && r.invoice) {
      setInvoices((prev) => {
        const withoutDraft = r.convertedFromDraftId ? prev.filter((i) => i.id !== r.convertedFromDraftId) : prev;
        return [r.invoice!, ...withoutDraft];
      });
      if (r.convertedFromDraftId) setEditingDraftId(null);
      setHighlight(r.invoice.id);
      notify(
        "ok",
        r.convertedFromDraftId ? `${r.convertedFromDraftId} converted to ${r.invoice.id}` : `${r.invoice.id} created`,
        r.detail || r.message,
      );
      window.setTimeout(() => setTab("ledger"), 1200);
      window.setTimeout(() => setHighlight(null), 7000);
    } else {
      notify("err", r.message, r.detail);
    }
  };

  const addClient = (c: Omit<Client, "id">) => {
    const id = `cli_${String(clients.length + 1).padStart(3, "0")}_${Math.random().toString(36).slice(2, 6)}`;
    const next: Client = {
      ...c,
      id,
      name: c.name.trim().slice(0, 120),
      company: c.company.trim().slice(0, 120),
      email: c.email.trim().slice(0, 160),
      phone: c.phone.trim().slice(0, 60),
      address: c.address.trim().slice(0, 240),
      tax_rate: Math.min(100, Math.max(0, Number(c.tax_rate) || 0)),
    };
    setClients((prev) => [...prev, next]);
    notify("ok", `${next.name} saved`, "Contact details, currency & tax now autofill on invoices.");
    return next;
  };

  /* --------------------------------------------------------------- render */

  const editingDraft = editingDraftId
    ? invoices.find((i) => i.id === editingDraftId && i.status === "draft") ?? null
    : null;

  const openBuilder = () => {
    setEditingDraftId(null);
    setTab("builder");
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-paper text-ink">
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
            onClick={() => {
              setUrlError(null);
              setSettingsOpen(true);
            }}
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
        <div className="mx-auto max-w-[1460px] px-3.5 py-5 pb-28 sm:px-6 md:px-8 md:py-8 md:pb-8">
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
                  onDownloadPdf={handleDownloadPdf}
                  onExportClientsCsv={handleExportClientsCsv}
                  onResend={(i) => void resend(i)}
                  onEditDraft={handleEditDraft}
                  onConvertDraft={(d) => void handleConvertDraft(d)}
                  onDeleteDraft={handleDeleteDraft}
                />
              )}
              {tab === "builder" && (
                <Builder
                  clients={clients}
                  presets={presets}
                  invoices={invoices}
                  cfg={cfg}
                  defaultStyle={defaultStyle}
                  editingDraft={editingDraft}
                  onSaveDefaultStyle={handleSaveDefaultStyle}
                  onSelectDraft={(d) => setEditingDraftId(d?.id ?? null)}
                  onSaveDraft={handleSaveDraft}
                  onDeleteDraft={handleDeleteDraft}
                  onAddClient={addClient}
                  onResult={handleBuilderResult}
                  onDownloadDraftPdf={handleDownloadPdf}
                  onOpenSettings={() => {
                    setUrlError(null);
                    setSettingsOpen(true);
                  }}
                  onCancel={() => {
                    setEditingDraftId(null);
                    setTab("ledger");
                  }}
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
                  onExportCsv={handleExportClientsCsv}
                  onExportExcel={handleExportClientsExcel}
                />
              )}
            </motion.div>
          </AnimatePresence>

          <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-hair pt-5 pb-4">
            <span className="font-mono text-[10.5px] text-mute">
              CUT/ROOM · Editor&apos;s Invoicing Desk
            </span>
            <span className="font-mono text-[10.5px] text-mute">
              {cfg.demo ? "Demo mode active" : "Webhook connected"}
            </span>
          </footer>
        </div>
      </main>

      {/* ------------------------------------------------------ mobile nav */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 flex border-t border-hair bg-white/95 backdrop-blur-sm md:hidden"
      >
        {NAV.map(({ key, label, icon: Icon }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              onClick={() => setTab(key)}
              aria-current={active ? "page" : undefined}
              className={`relative flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-bold transition ${
                active ? "text-white" : "text-mute"
              }`}
            >
              {active && (
                <motion.span layoutId="mobileActive" transition={{ type: "spring", stiffness: 480, damping: 38 }} className="absolute inset-x-1.5 inset-y-1 rounded-lg bg-ink" />
              )}
              <Icon size={18} className="relative" strokeWidth={active ? 2.4 : 2} />
              <span className="relative">{label}</span>
            </button>
          );
        })}
        <button
          onClick={() => {
            setUrlError(null);
            setSettingsOpen(true);
          }}
          className="relative flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-bold text-mute"
        >
          <Settings2 size={18} />
          <span>Settings</span>
        </button>
      </nav>

      {/* -------------------------------------------------------- breakdown */}
      <Modal
        open={Boolean(breakdown)}
        onClose={() => setBreakdown(null)}
        kicker={breakdown ? `${breakdown.currency} · ${breakdown.due_days === 0 ? "due on receipt" : `Net ${breakdown.due_days}`}` : ""}
        title={breakdown ? `${breakdown.status === "draft" ? "Draft" : "Invoice"} ${breakdown.id}` : ""}
        width="max-w-xl"
      >
        {breakdown && (
          <Breakdown
            inv={invoices.find((i) => i.id === breakdown.id) ?? breakdown}
            client={clients.find((c) => c.id === breakdown.client_id)}
            defaultStyle={defaultStyle}
            onUpdateStyle={(nextStyle) => handleUpdateInvoiceStyle(breakdown.id, nextStyle)}
            onSaveDefaultStyle={handleSaveDefaultStyle}
            onDownloadPdf={() => handleDownloadPdf(invoices.find((i) => i.id === breakdown.id) ?? breakdown)}
            onResend={() => void resend(breakdown)}
            onEditDraft={() => handleEditDraft(invoices.find((i) => i.id === breakdown.id) ?? breakdown)}
            onConvertDraft={() => void handleConvertDraft(invoices.find((i) => i.id === breakdown.id) ?? breakdown)}
            onDeleteDraft={() => handleDeleteDraft(breakdown.id)}
            onMarkPaid={(id) => {
              markPaid(id);
              setBreakdown(null);
            }}
          />
        )}
      </Modal>

      {/* --------------------------------------------------------- settings */}
      <Modal open={settingsOpen} onClose={() => setSettingsOpen(false)} kicker="Outbound automation" title="Webhook Settings">
        <div className="space-y-4">
          <label className="block">
            <Label hint="HTTPS">Webhook URL</Label>
            <input
              className={`${inputCls} font-mono text-[13px]`}
              value={cfg.url}
              onChange={(e) => {
                setUrlError(null);
                setCfg({ ...cfg, url: e.target.value });
              }}
            />
            {urlError && <p className="mt-1.5 text-[12px] text-overdue">{urlError}</p>}
          </label>
          <label className="block">
            <Label hint="session only">Webhook token (optional)</Label>
            <input
              type="password"
              autoComplete="off"
              className={`${inputCls} font-mono text-[13px]`}
              placeholder="Held in memory for this session only"
              value={cfg.api_key}
              onChange={(e) => setCfg({ ...cfg, api_key: e.target.value })}
            />
          </label>

          <button
            type="button"
            onClick={() => setCfg({ ...cfg, demo: !cfg.demo })}
            className="flex w-full items-center justify-between rounded-lg border border-hair bg-paper/70 px-4 py-3 text-left transition hover:border-ink"
          >
            <span>
              <span className="block text-[13px] font-bold">Demo mode</span>
              <span className="block text-[12px] text-mute">Save invoices locally without calling an external webhook.</span>
            </span>
            <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${cfg.demo ? "bg-ink" : "bg-hair"}`}>
              <motion.span layout transition={{ type: "spring", stiffness: 500, damping: 34 }} className={`absolute top-1 h-4 w-4 rounded-full bg-white ${cfg.demo ? "left-6" : "left-1"}`} />
            </span>
          </button>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                const check = validateWebhookUrl(cfg.url);
                if (!check.valid) {
                  setUrlError(check.reason ?? "Invalid webhook URL");
                  return;
                }
                setSettingsOpen(false);
              }}
              className="flex-1 rounded-md bg-ink px-4 py-2.5 text-[13px] font-bold text-white"
            >
              Save settings
            </button>
            <button
              type="button"
              onClick={() => {
                setUrlError(null);
                setCfg(DEFAULT_WEBHOOK);
              }}
              className="rounded-md border border-hair px-4 py-2.5 text-[13px] font-bold text-mute"
            >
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
  defaultStyle,
  onUpdateStyle,
  onSaveDefaultStyle,
  onDownloadPdf,
  onResend,
  onEditDraft,
  onConvertDraft,
  onDeleteDraft,
  onMarkPaid,
}: {
  inv: Invoice;
  client?: Client;
  defaultStyle: InvoiceStyle;
  onUpdateStyle: (updater: InvoiceStyle | ((prev: InvoiceStyle) => InvoiceStyle)) => void;
  onSaveDefaultStyle: (style: InvoiceStyle) => void;
  onDownloadPdf: () => void;
  onResend: () => void;
  onEditDraft: () => void;
  onConvertDraft: () => void;
  onDeleteDraft: () => void;
  onMarkPaid: (id: string) => void;
}) {
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const t = totalsOf(inv);
  const emailVal = inv.billing_email || client?.email || "—";
  const phoneVal = inv.billing_phone || client?.phone || "—";
  const addressVal = inv.billing_address || client?.address || "—";
  const style = normalizeInvoiceStyle(inv.style ?? defaultStyle);

  return (
    <div className="space-y-4">
      <div
        className={`relative overflow-hidden rounded-lg border border-hair p-4 ${fontClassForStyle(style.fontStyle)}`}
        style={{ backgroundColor: style.paperColor }}
      >
        <div className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: style.accentColor }} aria-hidden />
        <InvoiceWatermarkLayer style={style} />

        <div className="relative z-10 space-y-4 pt-1">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-mono text-[11px] font-bold tracking-[0.16em]" style={{ color: style.accentColor }}>
                {style.brandName}
              </p>
              <Micro>Billed to</Micro>
              <p className="mt-1 text-sm font-bold">{client?.name ?? "—"}</p>
              <p className="text-[12.5px] text-mute">{client?.company}</p>
            </div>
            <div className="text-left sm:text-right">
              <StatusPill status={inv.status} />
              <p className="mt-2 font-mono text-[11.5px] text-mute">issued {fmtDate(inv.created_at)}</p>
              <p className="font-mono text-[11.5px] text-mute">due {fmtDate(inv.due_date)}</p>
            </div>
          </div>

          <div className="grid gap-2 border-t border-hair pt-3 text-[12px]">
            <div className="flex items-start gap-2">
              <Mail size={13} className="mt-0.5 shrink-0 text-mute" />
              <div>
                <span className="micro text-mute">Email-ID: </span>
                <span className="break-all font-mono text-ink">{emailVal}</span>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Phone size={13} className="mt-0.5 shrink-0 text-mute" />
              <div>
                <span className="micro text-mute">Mobile Number: </span>
                <span className="font-mono text-ink">{phoneVal}</span>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <MapPin size={13} className="mt-0.5 shrink-0 text-mute" />
              <div>
                <span className="micro text-mute">Address: </span>
                <span className="text-ink">{addressVal}</span>
              </div>
            </div>
          </div>

          {inv.project_context && (
            <div className="rounded-md bg-paper/80 px-3 py-2.5">
              <Micro>Project context</Micro>
              <p className="mt-1 text-[13px] text-ink">{inv.project_context}</p>
            </div>
          )}

          <div>
            <Micro>Line items</Micro>
            <ul className="mt-2 divide-y divide-hair">
              {inv.line_items.map((li) => (
                <li key={li.id} className="flex items-baseline justify-between gap-4 py-2">
                  <span className="min-w-0 text-[13px]">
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
            <div className="flex items-baseline justify-between border-t-2 pt-2.5" style={{ borderColor: style.accentColor }}>
              <span className="text-sm font-extrabold">Total</span>
              <span className="font-mono text-xl font-bold tabular" style={{ color: style.accentColor }}>
                {money(t.total, inv.currency)}
              </span>
            </div>
          </div>

          {style.footerNote && (
            <p className="text-center font-mono text-[10.5px] text-mute">{style.footerNote}</p>
          )}
        </div>
      </div>

      {/* Inline appearance customizer before downloading PDF */}
      <div className="rounded-lg border border-hair bg-paper/50 p-3">
        <button
          type="button"
          onClick={() => setCustomizeOpen((v) => !v)}
          aria-expanded={customizeOpen}
          className="flex w-full items-center justify-between gap-2 text-left text-[12.5px] font-bold text-ink"
        >
          <span className="inline-flex items-center gap-2">
            <Palette size={14} />
            Customize Color &amp; Background Logo
            <span
              className="inline-block h-3 w-3 rounded-full border border-black/15"
              style={{ backgroundColor: style.accentColor }}
              aria-hidden
            />
          </span>
          <ChevronDown size={15} className={`text-mute transition ${customizeOpen ? "rotate-180" : ""}`} />
        </button>
        {customizeOpen && (
          <div className="mt-3 border-t border-hair pt-3">
            <InvoiceCustomizer
              style={style}
              onChange={onUpdateStyle}
              onSaveDefault={onSaveDefaultStyle}
              compact
            />
          </div>
        )}
      </div>

      {inv.status === "draft" ? (
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={onConvertDraft}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-md bg-ink px-4 py-2.5 text-[13px] font-bold text-white transition hover:bg-black"
          >
            <Send size={15} /> Convert to Final Invoice
          </button>
          <button
            type="button"
            onClick={onEditDraft}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-hair px-4 py-2.5 text-[13px] font-bold text-ink transition hover:border-ink"
          >
            <FilePenLine size={15} /> Edit Draft
          </button>
          <button
            type="button"
            onClick={onDownloadPdf}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-hair px-3.5 py-2.5 text-[13px] font-bold text-ink transition hover:border-ink"
          >
            <FileDown size={15} /> PDF
          </button>
          <button
            type="button"
            onClick={onDeleteDraft}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-hair px-3.5 py-2.5 text-[13px] font-bold text-overdue transition hover:border-overdue"
          >
            <Trash2 size={15} /> Delete
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={onDownloadPdf}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-md bg-ink px-4 py-2.5 text-[13px] font-bold text-white transition hover:bg-black"
          >
            <FileDown size={15} /> Download PDF
          </button>
          <button
            type="button"
            onClick={onResend}
            className="rounded-md border border-hair px-4 py-2.5 text-[13px] font-bold text-ink transition hover:border-ink"
          >
            Resend webhook
          </button>
          <button
            type="button"
            onClick={() => onMarkPaid(inv.id)}
            disabled={inv.status === "paid"}
            className="rounded-md border border-hair px-4 py-2.5 text-[13px] font-bold text-mute transition hover:text-ink disabled:opacity-40"
          >
            Mark paid
          </button>
        </div>
      )}
    </div>
  );
}
