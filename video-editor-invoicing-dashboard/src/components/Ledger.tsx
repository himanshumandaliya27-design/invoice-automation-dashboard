import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  Check,
  Download,
  Eye,
  FileDown,
  FilePenLine,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import {
  addDaysToDateInput,
  buildActivity,
  convertCurrency,
  currencySymbol,
  dueLabel,
  fmtDate,
  isDateInRange,
  itemsSummary,
  money,
  toDateInputValue,
  totalsOf,
  type Client,
  type Currency,
  type Invoice,
  type Status,
} from "../lib/data";
import { usePersistent } from "../lib/store";
import {
  ClapperSticker,
  Counter,
  Micro,
  Polaroid,
  RecPill,
  ScissorsSticker,
  StatusPill,
  Tape,
  WaveformStrip,
  WheelSticker,
} from "./ui";

const DISPLAY_CURRENCIES: Currency[] = ["INR", "USD", "EUR", "GBP"];

type DatePreset = "all" | "this_month" | "last_30" | "custom";

const FILTERS: { key: "all" | Status; label: string }[] = [
  { key: "all", label: "All" },
  { key: "draft", label: "Drafts" },
  { key: "sent", label: "Sent" },
  { key: "pending", label: "Pending Approval" },
  { key: "paid", label: "Paid" },
  { key: "overdue", label: "Overdue" },
];

interface Props {
  invoices: Invoice[];
  clients: Client[];
  note: string;
  studioName?: string;
  onSaveNote: (next: string) => void;
  highlight?: string | null;
  onNew: () => void;
  onMarkPaid: (id: string) => void;
  onBreakdown: (inv: Invoice) => void;
  onDownloadPdf: (inv: Invoice) => void;
  onExportClientsCsv: () => void;
  onResend: (inv: Invoice) => void;
  onEditInvoice: (inv: Invoice) => void;
  onConvertDraft: (inv: Invoice) => void;
  onApproveInvoice: (inv: Invoice) => void;
  onRejectInvoice: (inv: Invoice) => void;
  onDeleteInvoice: (inv: Invoice) => void;
  onClearAllData: () => void;
}

export default function Ledger({
  invoices,
  clients,
  note,
  studioName = "Ravi",
  onSaveNote,
  highlight,
  onNew,
  onMarkPaid,
  onBreakdown,
  onDownloadPdf,
  onExportClientsCsv,
  onResend,
  onEditInvoice,
  onConvertDraft,
  onApproveInvoice,
  onRejectInvoice,
  onDeleteInvoice,
  onClearAllData,
}: Props) {
  const [filter, setFilter] = useState<"all" | Status>("all");
  const [query, setQuery] = useState("");
  const [displayCurrency, setDisplayCurrency] = usePersistent<Currency>("cutroom.displayCurrency", "INR");
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const clientOf = (id: string) => clients.find((c) => c.id === id);
  const convert = (amount: number, from: Currency) => convertCurrency(amount, from, displayCurrency);
  const sym = currencySymbol(displayCurrency);
  const fmtLocale = displayCurrency === "INR" ? "en-IN" : "en-US";

  const applyDatePreset = (preset: DatePreset) => {
    setDatePreset(preset);
    const todayStr = toDateInputValue(new Date());
    if (preset === "all") {
      setDateFrom("");
      setDateTo("");
    } else if (preset === "this_month") {
      setDateFrom(`${todayStr.slice(0, 7)}-01`);
      setDateTo(todayStr);
    } else if (preset === "last_30") {
      setDateFrom(addDaysToDateInput(todayStr, -30));
      setDateTo(todayStr);
    }
  };

  const kpi = useMemo(() => {
    const finalized = invoices.filter((i) => i.status !== "draft");
    const drafts = invoices.filter((i) => i.status === "draft");
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    let paid = finalized.filter((i) => i.status === "paid" && i.paid_at && new Date(i.paid_at) >= monthStart);
    const fallback = paid.length === 0;
    if (fallback) {
      const cut = Date.now() - 30 * 86_400_000;
      paid = finalized.filter((i) => i.status === "paid" && i.paid_at && new Date(i.paid_at).getTime() >= cut);
    }
    const open = finalized.filter((i) => i.status === "sent" || i.status === "pending");
    const late = finalized.filter((i) => i.status === "overdue");
    const settled = finalized.filter((i) => i.status === "paid" && i.turnaround_days > 0);
    const avg = settled.length ? settled.reduce((s, i) => s + i.turnaround_days, 0) / settled.length : 0;
    return {
      revenue: paid.reduce((s, i) => s + convertCurrency(totalsOf(i).total, i.currency, displayCurrency), 0),
      revenueCount: paid.length,
      fallback,
      pending: open.reduce((s, i) => s + convertCurrency(totalsOf(i).total, i.currency, displayCurrency), 0),
      pendingCount: open.length,
      overdue: late.reduce((s, i) => s + convertCurrency(totalsOf(i).total, i.currency, displayCurrency), 0),
      overdueCount: late.length,
      sentCount: finalized.length,
      draftCount: drafts.length,
      avg,
    };
  }, [invoices, displayCurrency]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return invoices
      .filter((i) => (filter === "all" ? true : i.status === filter))
      .filter((i) => (!dateFrom && !dateTo ? true : isDateInRange(i.created_at, dateFrom, dateTo)))
      .filter((i) => {
        if (!q) return true;
        const c = clientOf(i.client_id);
        return [i.id, i.project_context, c?.name, c?.company, c?.email, c?.phone].join(" ").toLowerCase().includes(q);
      })
      .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoices, filter, query, clients, dateFrom, dateTo]);

  const activity = useMemo(() => buildActivity(invoices, clients), [invoices, clients]);
  const topClients = useMemo(() => {
    const map = new Map<string, number>();
    invoices
      .filter((i) => i.status !== "draft")
      .forEach((i) => map.set(i.client_id, (map.get(i.client_id) ?? 0) + convert(totalsOf(i).total, i.currency)));
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoices, displayCurrency]);
  const topMax = topClients.length ? topClients[0][1] : 1;

  const today = new Date();
  const hour = today.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const hasAnyData = invoices.length > 0 || clients.length > 0 || note.trim().length > 0;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* ---------------------------------------------------------- header */}
      <motion.header
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="relative overflow-hidden rounded-2xl border border-hair bg-white shadow-sheet"
      >
        <img
          src="/images/desk-banner.jpg"
          alt=""
          aria-hidden
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-y-0 right-0 h-full w-full object-cover object-right opacity-15 sm:w-3/5 sm:opacity-30"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-white via-white/95 to-white/60 sm:to-white/15"
        />
        <div className="relative z-10 flex items-center justify-between gap-6 px-5 py-6 sm:px-8 sm:py-7">
          <div className="min-w-0 max-w-2xl">
            <div className="flex flex-wrap items-center gap-3">
              <Micro className="text-ink">CUT/ROOM · Studio Ledger</Micro>
              <span className="font-mono text-[11px] text-mute">
                {today.toLocaleDateString("en-GB", { weekday: "long", day: "2-digit", month: "long" })}
              </span>
            </div>
            <h1 className="mt-2.5 text-[clamp(1.75rem,3.4vw,2.55rem)] font-extrabold leading-[1.08] tracking-[-0.035em] text-ink">
              {greeting}, {studioName}.
            </h1>
            <p className="mt-2 max-w-xl text-[13.5px] text-mute">
              {kpi.sentCount === 0 && kpi.draftCount === 0 ? (
                <>No invoices on the desk yet — create your first invoice or save a draft.</>
              ) : (
                <>
                  {kpi.sentCount} {kpi.sentCount === 1 ? "invoice" : "invoices"} issued —{" "}
                  {kpi.pendingCount + kpi.overdueCount} open, {kpi.overdueCount} overdue
                  {kpi.draftCount > 0 ? `, ${kpi.draftCount} draft${kpi.draftCount === 1 ? "" : "s"}` : ""}.
                </>
              )}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-4">
              <RecPill />
              <WaveformStrip />
            </div>
          </div>

          <div className="relative hidden shrink-0 items-center gap-3 pr-2 lg:flex" aria-hidden>
            <ClapperSticker className="absolute -top-5 left-[116px] z-20" />
            <Polaroid src="/images/frame-01.jpg" caption="CUT_REEL_01.mov" rotate={-4} />
            <Polaroid src="/images/frame-02.jpg" caption="GRADE_REF_v3.png" rotate={3} className="-mt-2" />
          </div>
        </div>
      </motion.header>

      {/* --------------------------------------------------------- toolbar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
        <div className="relative w-full sm:min-w-[260px] sm:max-w-sm sm:flex-1">
          <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-mute" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search invoice, client, project…"
            aria-label="Search invoices"
            className="w-full rounded-full border border-hair bg-white py-2.5 pl-10 pr-4 text-sm shadow-[0_1px_1px_rgba(17,17,17,0.03)] placeholder:text-mute/80 transition focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onNew}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-ink px-5 py-2.5 text-[13.5px] font-bold text-white shadow-sheet transition hover:bg-black active:scale-[0.98]"
          >
            <Plus size={15} />
            New Invoice
          </button>
          <button
            type="button"
            onClick={onExportClientsCsv}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-hair bg-white px-4 py-2.5 text-[13px] font-bold text-ink shadow-[0_1px_1px_rgba(17,17,17,0.03)] transition hover:border-ink active:scale-[0.98] sm:flex-initial"
          >
            <Download size={14} />
            Export Clients CSV
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <div className="flex items-center rounded-full border border-hair bg-white px-3.5 py-2 shadow-[0_1px_1px_rgba(17,17,17,0.03)]" title="Dashboard summary currency">
            <span className="mr-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-mute">Currency</span>
            <select
              aria-label="Dashboard display currency"
              value={displayCurrency}
              onChange={(e) => setDisplayCurrency(e.target.value as Currency)}
              className="bg-transparent font-mono text-[12px] font-bold text-ink focus:outline-none"
            >
              {DISPLAY_CURRENCIES.map((cur) => (
                <option key={cur} value={cur}>
                  {cur} ({currencySymbol(cur)})
                </option>
              ))}
            </select>
          </div>
          {hasAnyData && (
            <button
              type="button"
              onClick={onClearAllData}
              className="inline-flex items-center justify-center gap-1.5 rounded-full border border-hair bg-white px-3.5 py-2 text-[12.5px] font-bold text-overdue shadow-[0_1px_1px_rgba(17,17,17,0.03)] transition hover:border-overdue"
            >
              <Trash2 size={14} />
              Clear All Data
            </button>
          )}
        </div>
      </div>

      {/* -------------------------------------------------------- KPI strip */}
      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-hair bg-hair shadow-sheet lg:grid-cols-4">
        <KpiCell index="01" label="Total Revenue" hint={kpi.fallback ? `30d · ${displayCurrency}` : `month · ${displayCurrency}`}>
          <span className="font-mono text-[clamp(1.25rem,2.4vw,2rem)] font-bold tracking-[-0.03em] tabular">
            {sym}<Counter value={kpi.revenue} format={(n) => n.toLocaleString(fmtLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} />
          </span>
          <p className="mt-1 text-[11.5px] sm:text-[12px] text-mute">{kpi.revenueCount} invoices paid</p>
        </KpiCell>

        <KpiCell index="02" label="Pending" hint={`open · ${displayCurrency}`}>
          <span className="font-mono text-[clamp(1.25rem,2.4vw,2rem)] font-bold tracking-[-0.03em] tabular text-sent">
            {sym}<Counter value={kpi.pending} format={(n) => n.toLocaleString(fmtLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} />
          </span>
          <p className="mt-1 text-[11.5px] sm:text-[12px] text-mute">{kpi.pendingCount} awaiting payment</p>
        </KpiCell>

        <KpiCell
          index="03"
          label="Overdue"
          hint={`past due · ${displayCurrency}`}
          flag={kpi.overdue > 0 ? <span className="relative flex h-2 w-2"><span className="relative inline-flex h-2 w-2 rounded-full bg-overdue" /></span> : null}
        >
          <span className="font-mono text-[clamp(1.25rem,2.4vw,2rem)] font-bold tracking-[-0.03em] tabular text-overdue">
            {sym}<Counter value={kpi.overdue} format={(n) => n.toLocaleString(fmtLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} />
          </span>
          <p className="mt-1 text-[11.5px] sm:text-[12px] text-mute">
            {kpi.overdueCount > 0 ? `${kpi.overdueCount} invoices past due` : "nothing past due"}
          </p>
        </KpiCell>

        <KpiCell index="04" label="Invoices Sent" hint="all time">
          <span className="font-mono text-[clamp(1.25rem,2.4vw,2rem)] font-bold tracking-[-0.03em] tabular">
            <Counter value={kpi.sentCount} format={(n) => String(Math.round(n))} />
          </span>
          <p className="mt-1 text-[11.5px] sm:text-[12px] text-mute">
            avg turnaround <span className="font-mono font-semibold text-ink">{kpi.avg.toFixed(1)}d</span>
          </p>
        </KpiCell>
      </section>

      {/* ------------------------------------------------- ledger + desk rail */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="min-w-0 overflow-hidden rounded-xl border border-hair bg-white shadow-sheet">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-5">
            <div>
              <Micro>Invoice Ledger</Micro>
              <p className="mt-1 text-sm font-bold">
                {rows.length} <span className="font-normal text-mute">of {invoices.length} records</span>
              </p>
            </div>
            <div className="flex flex-wrap gap-1 rounded-lg bg-paper p-1">
              {FILTERS.map((f) => {
                const active = filter === f.key;
                const badgeCount = f.key === "draft" ? kpi.draftCount : 0;
                return (
                  <button
                    key={f.key}
                    onClick={() => setFilter(f.key)}
                    className={`relative rounded-md px-2.5 py-1.5 text-[11.5px] font-bold transition sm:px-3 sm:text-[12px] ${
                      active ? "text-white" : "text-mute hover:text-ink"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="ledgerFilterPill"
                        transition={{ type: "spring", stiffness: 480, damping: 38 }}
                        className="absolute inset-0 rounded-md bg-ink"
                      />
                    )}
                    <span className="relative">
                      {f.label}
                      {badgeCount > 0 ? ` (${badgeCount})` : ""}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* --------------------------------------- Customized Date Filter Bar */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-hair bg-paper/45 px-4 py-2.5 sm:px-5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider text-mute">
                <Calendar size={12} /> Date Range
              </span>
              {(
                [
                  { key: "all", label: "All Dates" },
                  { key: "this_month", label: "This Month" },
                  { key: "last_30", label: "Last 30d" },
                  { key: "custom", label: "Custom" },
                ] as { key: DatePreset; label: string }[]
              ).map((p) => {
                const active = datePreset === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => applyDatePreset(p.key)}
                    className={`rounded-md px-2 py-1 text-[11px] font-bold transition ${
                      active ? "bg-ink text-white" : "bg-white text-mute border border-hair hover:text-ink"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-mute">
                <span>From</span>
                <input
                  type="date"
                  aria-label="Filter from date"
                  value={dateFrom}
                  max={dateTo || undefined}
                  onChange={(e) => {
                    setDatePreset("custom");
                    setDateFrom(e.target.value);
                  }}
                  className="rounded-md border border-hair bg-white px-2 py-1 font-mono text-[11.5px] text-ink focus:border-ink focus:outline-none"
                />
              </label>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-mute">
                <span>To</span>
                <input
                  type="date"
                  aria-label="Filter to date"
                  value={dateTo}
                  min={dateFrom || undefined}
                  onChange={(e) => {
                    setDatePreset("custom");
                    setDateTo(e.target.value);
                  }}
                  className="rounded-md border border-hair bg-white px-2 py-1 font-mono text-[11.5px] text-ink focus:border-ink focus:outline-none"
                />
              </label>
              {(dateFrom || dateTo) && (
                <button
                  type="button"
                  onClick={() => applyDatePreset("all")}
                  aria-label="Clear custom date range"
                  className="inline-flex items-center gap-1 rounded-md border border-hair bg-white px-2 py-1 text-[11px] font-bold text-mute transition hover:border-ink hover:text-ink"
                >
                  <X size={11} /> Clear
                </button>
              )}
            </div>
          </div>

          {/* --------------------------------------- Mobile Card List (< md) */}
          <div className="mt-3 divide-y divide-hair border-t border-hair md:hidden">
            {rows.map((inv) => {
              const c = clientOf(inv.client_id);
              const t = totalsOf(inv);
              const isHot = highlight === inv.id;
              return (
                <div
                  key={inv.id}
                  className={`space-y-3 p-4 transition-colors ${isHot ? "bg-noteA/60" : "bg-white"}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-[13px] font-bold tracking-tight">{inv.id}</span>
                      <span className="mt-0.5 block font-mono text-[10.5px] text-mute">
                        Issued {fmtDate(inv.created_at)} · Due {fmtDate(inv.due_date)} ({dueLabel(inv)})
                      </span>
                    </div>
                    <StatusPill status={inv.status} compact />
                  </div>

                  <div className="flex items-baseline justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-bold">{c?.name ?? "—"}</p>
                      <p className="truncate text-[12px] text-mute">{c?.company}</p>
                      {c?.phone && <p className="font-mono text-[11px] text-mute">{c.phone}</p>}
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="font-mono text-[16px] font-bold tabular">{money(t.total, inv.currency)}</span>
                      <span className="block font-mono text-[10px] text-mute">
                        {inv.currency}
                        {inv.tax_rate > 0 ? ` · tax ${inv.tax_rate}%` : ""}
                      </span>
                    </div>
                  </div>

                  {inv.project_context && (
                    <p className="truncate text-[12.5px] text-ink/80">{inv.project_context}</p>
                  )}
                  <p className="font-mono text-[11px] text-mute">{itemsSummary(inv.line_items)}</p>

                  <div className="grid grid-cols-2 gap-1.5 pt-1 sm:grid-cols-4">
                    {inv.status === "draft" ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onEditInvoice(inv)}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-hair bg-paper px-2 py-2 text-[11.5px] font-bold text-ink active:bg-hair"
                        >
                          <FilePenLine size={13} /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onConvertDraft(inv)}
                          className="inline-flex items-center justify-center gap-1 rounded-md bg-ink px-2 py-2 text-[11.5px] font-bold text-white"
                        >
                          <Send size={13} /> Finalize
                        </button>
                        <button
                          type="button"
                          onClick={() => onBreakdown(inv)}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-hair bg-paper px-2 py-2 text-[11.5px] font-bold text-ink active:bg-hair"
                        >
                          <Eye size={13} /> View
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteInvoice(inv)}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-hair bg-paper px-2 py-2 text-[11.5px] font-bold text-overdue active:bg-hair"
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </>
                    ) : inv.status === "pending" ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onApproveInvoice(inv)}
                          className="inline-flex items-center justify-center gap-1 rounded-md bg-paid px-2 py-2 text-[11.5px] font-bold text-white"
                        >
                          <Check size={13} /> Approve &amp; Send
                        </button>
                        <button
                          type="button"
                          onClick={() => onRejectInvoice(inv)}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-overdue/40 bg-overduesoft px-2 py-2 text-[11.5px] font-bold text-overdue"
                        >
                          <X size={13} /> Decline
                        </button>
                        <button
                          type="button"
                          onClick={() => onBreakdown(inv)}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-hair bg-paper px-2 py-2 text-[11.5px] font-bold text-ink active:bg-hair"
                        >
                          <Eye size={13} /> Details
                        </button>
                        <button
                          type="button"
                          onClick={() => onDownloadPdf(inv)}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-hair bg-paper px-2 py-2 text-[11.5px] font-bold text-ink active:bg-hair"
                        >
                          <FileDown size={13} /> PDF
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={inv.status === "paid"}
                          onClick={() => onEditInvoice(inv)}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-hair bg-paper px-2 py-2 text-[11.5px] font-bold text-ink active:bg-hair disabled:opacity-35"
                        >
                          <FilePenLine size={13} /> Update
                        </button>
                        <button
                          type="button"
                          onClick={() => onDownloadPdf(inv)}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-hair bg-paper px-2 py-2 text-[11.5px] font-bold text-ink active:bg-hair"
                        >
                          <FileDown size={13} /> PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => onBreakdown(inv)}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-hair bg-paper px-2 py-2 text-[11.5px] font-bold text-ink active:bg-hair"
                        >
                          <Eye size={13} /> Details
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteInvoice(inv)}
                          className="inline-flex items-center justify-center gap-1 rounded-md border border-hair bg-paper px-2 py-2 text-[11.5px] font-bold text-overdue active:bg-hair"
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* --------------------------------------- Desktop Table (>= md) */}
          <div className="mt-4 hidden overflow-x-auto md:block">
            <table className="w-full min-w-[780px] border-collapse text-left">
              <thead>
                <tr className="border-b-2 border-ink">
                  {["Invoice", "Client / Company", "Project Context", "Line Items", "Amount", "Due", "Status", "Actions"].map(
                    (h, i) => (
                      <th
                        key={h + i}
                        className={`px-3.5 pb-2.5 ${i === 4 ? "text-right" : ""} ${i === 7 ? "pr-4 text-right" : ""}`}
                      >
                        <Micro>{h}</Micro>
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                <AnimatePresence initial={false}>
                  {rows.map((inv, idx) => {
                    const c = clientOf(inv.client_id);
                    const t = totalsOf(inv);
                    const isHot = highlight === inv.id;
                    return (
                      <motion.tr
                        key={inv.id}
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.25, delay: Math.min(idx * 0.025, 0.25), ease: [0.22, 1, 0.36, 1] }}
                        className={`group border-b border-hair align-middle transition-colors last:border-b-0 ${
                          isHot ? "bg-noteA/60" : "hover:bg-paper/80"
                        }`}
                      >
                        <td className="whitespace-nowrap px-3.5 py-3.5">
                          <span className="font-mono text-[12.5px] font-bold tracking-tight">{inv.id}</span>
                          <span className="mt-1 block font-mono text-[10px] text-mute">{fmtDate(inv.created_at)}</span>
                        </td>
                        <td className="px-3.5 py-3.5">
                          <span className="block text-[13.5px] font-bold leading-tight">{c?.name ?? "—"}</span>
                          <span className="block text-[11.5px] text-mute">{c?.company ?? ""}</span>
                        </td>
                        <td className="max-w-[180px] px-3.5 py-3.5">
                          <span className="block truncate text-[13px] text-ink/80" title={inv.project_context}>
                            {inv.project_context}
                          </span>
                        </td>
                        <td className="px-3.5 py-3.5">
                          <span className="font-mono text-[11.5px] text-mute">{itemsSummary(inv.line_items)}</span>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3.5 text-right">
                          <span className="font-mono text-[14px] font-bold tabular">{money(t.total, inv.currency)}</span>
                          <span className="mt-0.5 block font-mono text-[10px] text-mute">
                            {inv.currency}
                            {inv.tax_rate > 0 ? ` · tax ${inv.tax_rate}%` : ""}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3.5">
                          <span className="block font-mono text-[12px] tabular">{fmtDate(inv.due_date)}</span>
                          <span
                            className={`mt-0.5 block text-[10.5px] font-bold ${
                              inv.status === "overdue" ? "text-overdue" : "text-mute"
                            }`}
                          >
                            {dueLabel(inv)}
                          </span>
                        </td>
                        <td className="px-3.5 py-3.5">
                          <StatusPill status={inv.status} />
                        </td>
                        <td className="whitespace-nowrap py-3.5 pr-4 pl-2">
                          <div className="flex items-center justify-end gap-1">
                            {inv.status === "draft" ? (
                              <>
                                <IconBtn
                                  title={`Edit draft ${inv.id}`}
                                  onClick={() => onEditInvoice(inv)}
                                  icon={<FilePenLine size={15} />}
                                />
                                <IconBtn
                                  title={`Convert draft ${inv.id} to final invoice`}
                                  onClick={() => onConvertDraft(inv)}
                                  icon={<Send size={15} />}
                                />
                                <IconBtn
                                  title={`View details ${inv.id}`}
                                  onClick={() => onBreakdown(inv)}
                                  icon={<Eye size={15} />}
                                />
                                <IconBtn
                                  title={`Delete draft ${inv.id}`}
                                  onClick={() => onDeleteInvoice(inv)}
                                  danger
                                  icon={<Trash2 size={15} />}
                                />
                              </>
                            ) : inv.status === "pending" ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onApproveInvoice(inv)}
                                  className="inline-flex items-center gap-1 rounded-md bg-paid px-2 py-1 text-[11px] font-bold text-white transition hover:opacity-90"
                                >
                                  <Check size={12} /> Approve &amp; Send
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onRejectInvoice(inv)}
                                  className="inline-flex items-center gap-1 rounded-md border border-overdue/30 bg-overduesoft px-2 py-1 text-[11px] font-bold text-overdue transition hover:border-overdue"
                                >
                                  <X size={12} /> Decline
                                </button>
                                <IconBtn
                                  title={`View details ${inv.id}`}
                                  onClick={() => onBreakdown(inv)}
                                  icon={<Eye size={15} />}
                                />
                                <IconBtn
                                  title={`Delete invoice ${inv.id}`}
                                  onClick={() => onDeleteInvoice(inv)}
                                  danger
                                  icon={<Trash2 size={15} />}
                                />
                              </>
                            ) : (
                              <>
                                <IconBtn
                                  title={inv.status === "paid" ? `Paid invoice ${inv.id} is locked` : `Update invoice ${inv.id}`}
                                  onClick={() => onEditInvoice(inv)}
                                  disabled={inv.status === "paid"}
                                  icon={<FilePenLine size={15} />}
                                />
                                <IconBtn
                                  title={`Download PDF ${inv.id}`}
                                  onClick={() => onDownloadPdf(inv)}
                                  icon={<FileDown size={15} />}
                                />
                                <IconBtn
                                  title={`Mark ${inv.id} as Paid`}
                                  onClick={() => onMarkPaid(inv.id)}
                                  disabled={inv.status === "paid"}
                                  icon={<Check size={15} />}
                                />
                                <IconBtn
                                  title={`View details ${inv.id}`}
                                  onClick={() => onBreakdown(inv)}
                                  icon={<Eye size={15} />}
                                />
                                <IconBtn
                                  title={`Resend ${inv.id} via email`}
                                  onClick={() => onResend(inv)}
                                  icon={<RefreshCw size={15} />}
                                />
                                <IconBtn
                                  title={`Delete invoice ${inv.id}`}
                                  onClick={() => onDeleteInvoice(inv)}
                                  danger
                                  icon={<Trash2 size={15} />}
                                />
                              </>
                            )}
                          </div>
                        </td>
                      </motion.tr>
                    );
                  })}
                </AnimatePresence>
              </tbody>
            </table>
          </div>

          {rows.length === 0 && (
            <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
              <div className="relative flex h-14 w-20 items-center justify-center" aria-hidden>
                <WheelSticker className="relative -translate-x-2" />
                <ScissorsSticker className="absolute -right-1 bottom-0" />
              </div>
              <p className="text-sm font-extrabold text-ink">{invoices.length === 0 ? "No invoices yet." : "No matching invoices."}</p>
              <p className="max-w-xs text-[13px] text-mute">
                {invoices.length === 0
                  ? "Create your first invoice or save a draft to start tracking your studio ledger."
                  : `Nothing matches “${query || FILTERS.find((f) => f.key === filter)?.label}”. Clear the filter or create a new invoice.`}
              </p>
              <button onClick={onNew} className="mt-1 rounded-full bg-ink px-5 py-2 text-[12.5px] font-bold text-white shadow-sheet transition hover:bg-black">
                + New Invoice
              </button>
            </div>
          )}
        </section>

        {/* ------------------------------------------------------ desk strip */}
        <aside className="space-y-5 lg:sticky lg:top-6 lg:self-start">
          <QuickNotesCard note={note} onSaveNote={onSaveNote} />

          <div className="overflow-hidden rounded-xl border border-hair bg-white shadow-sheet">
            <div className="flex items-center justify-between border-b border-hair px-4 py-3">
              <Micro>Recent Activity</Micro>
              <span className="font-mono text-[10px] text-mute/70">TC</span>
            </div>
            {activity.length === 0 ? (
              <p className="px-4 py-6 text-center text-[12.5px] text-mute">No recent activity yet.</p>
            ) : (
              <ol className="relative px-4 py-3">
                <span className="absolute bottom-4 left-[22px] top-4 w-px bg-hair" aria-hidden />
                {activity.map((a) => (
                  <li key={a.key} className="relative flex gap-3 py-2">
                    <span
                      className={`relative z-10 mt-1.5 h-2 w-2 shrink-0 rounded-full ring-2 ring-white ${
                        a.tone === "paid"
                          ? "bg-paid"
                          : a.tone === "sent"
                            ? "bg-sent"
                            : a.tone === "overdue"
                              ? "bg-overdue"
                              : a.tone === "draft"
                                ? "bg-mute"
                                : "bg-pending"
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-[12.5px] font-bold leading-tight">{a.label}</p>
                      <p className="truncate text-[11.5px] text-mute">{a.meta}</p>
                      <p className="mt-0.5 font-mono text-[10px] text-mute/80">{fmtDate(a.time)}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="overflow-hidden rounded-xl border border-hair bg-white shadow-sheet">
            <div className="border-b border-hair px-4 py-3">
              <Micro>Top Clients · Lifetime</Micro>
            </div>
            {topClients.length === 0 ? (
              <p className="px-4 py-6 text-center text-[12.5px] text-mute">No billed clients yet.</p>
            ) : (
              <ul className="space-y-3 px-4 py-4">
                {topClients.map(([id, val]) => {
                  const c = clients.find((x) => x.id === id);
                  return (
                    <li key={id}>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[12.5px] font-bold">{c?.company ?? id}</span>
                        <span className="font-mono text-[11.5px] font-bold tabular">
                          {sym}{Math.round(val).toLocaleString(fmtLocale)}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${Math.max(6, (val / topMax) * 100)}%` }}
                          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                          className="h-full rounded-full bg-ink"
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- fragments */

function KpiCell({
  index,
  label,
  hint,
  flag,
  children,
}: {
  index: string;
  label: string;
  hint: string;
  flag?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay: Number(index) * 0.05, ease: [0.22, 1, 0.36, 1] }}
      className="bg-white px-3.5 py-3.5 sm:px-5 sm:py-4"
    >
      <div className="flex items-center gap-1.5 sm:gap-2">
        <span className="font-mono text-[10px] text-mute/70">{index}</span>
        <Micro>{label}</Micro>
        {flag}
        <span className="ml-auto hidden font-mono text-[9.5px] uppercase tracking-wider text-mute/70 sm:inline">{hint}</span>
      </div>
      <div className="mt-2.5 sm:mt-3">{children}</div>
    </motion.div>
  );
}

function IconBtn({
  title,
  onClick,
  icon,
  disabled,
  danger,
}: {
  title: string;
  onClick: () => void;
  icon: React.ReactNode;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
      className={`rounded-md border border-transparent p-1.5 text-mute transition hover:border-hair hover:bg-white disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:border-transparent disabled:hover:text-mute ${
        danger ? "hover:text-overdue" : "hover:text-ink"
      }`}
    >
      {icon}
    </button>
  );
}

function QuickNotesCard({ note, onSaveNote }: { note: string; onSaveNote: (next: string) => void }) {
  const [text, setText] = useState(note);
  const [saved, setSaved] = useState(false);
  const lastCommitted = useRef(note);
  const debounceTimer = useRef<number | undefined>(undefined);
  const badgeTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (note !== lastCommitted.current) {
      lastCommitted.current = note;
      setText(note);
    }
  }, [note]);

  useEffect(() => {
    return () => {
      window.clearTimeout(debounceTimer.current);
      window.clearTimeout(badgeTimer.current);
    };
  }, []);

  const commit = (val: string) => {
    if (val === lastCommitted.current) return;
    lastCommitted.current = val;
    onSaveNote(val);
    setSaved(true);
    window.clearTimeout(badgeTimer.current);
    badgeTimer.current = window.setTimeout(() => setSaved(false), 1600);
  };

  const update = (v: string) => {
    setText(v);
    window.clearTimeout(debounceTimer.current);
    debounceTimer.current = window.setTimeout(() => commit(v), 1200);
  };

  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;

  return (
    <div className="relative pt-2">
      <Tape className="-top-0.5 left-1/2 z-20 -translate-x-1/2 rotate-[-1deg]" width={64} />
      <div className="relative overflow-hidden rounded-sm border border-[#ede49c] bg-noteA px-5 pb-4 pt-5 shadow-sheet transition-transform lg:rotate-[0.75deg] hover:rotate-0">
        <div className="flex items-center justify-between">
          <Micro className="text-ink/75">Quick Edit Notes</Micro>
          {saved && <span className="font-mono text-[10px] font-bold text-paid">saved</span>}
        </div>
        <textarea
          value={text}
          onChange={(e) => update(e.target.value)}
          onBlur={() => {
            window.clearTimeout(debounceTimer.current);
            commit(text);
          }}
          rows={5}
          maxLength={4000}
          aria-label="Quick edit notes and follow-up reminders"
          placeholder="Follow-up reminders…"
          className="mt-2.5 w-full resize-none border-0 bg-transparent p-0 font-hand text-[22px] leading-[1.3] text-ink/90 placeholder:text-ink/45 focus:outline-none focus:ring-0"
        />
        <div className="mt-3 flex items-center justify-between border-t border-ink/10 pt-2.5 font-mono text-[10px] tracking-wider text-ink/55">
          <span>FOLLOW-UP</span>
          <span>{wordCount} w</span>
        </div>
      </div>
    </div>
  );
}
