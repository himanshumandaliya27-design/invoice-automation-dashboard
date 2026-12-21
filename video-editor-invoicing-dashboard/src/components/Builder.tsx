import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  FileDown,
  FilePenLine,
  Landmark,
  Link2,
  Palette,
  Plus,
  Save,
  Send,
  Settings2,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  DUE_TERMS,
  addDaysToDateInput,
  dateInputToIso,
  diffDaysBetweenDateInputs,
  money,
  nextDraftId,
  nextInvoiceId,
  normalizeInvoiceStyle,
  normalizeSenderDetails,
  toDateInputValue,
  type Client,
  type Currency,
  type Invoice,
  type InvoiceStyle,
  type LineItem,
  type Preset,
  type SenderDetails,
  type Status,
} from "../lib/data";
import { BackendApiError, backendApi } from "../lib/backendApi";
import { uuid } from "../lib/store";
import { Label, Micro, inputCls } from "./ui";
import InvoiceDocumentPreview from "./InvoiceDocumentPreview";
import SenderDetailsEditor from "./SenderDetailsEditor";
import InvoiceCustomizer from "./InvoiceCustomizer";

type Phase = "idle" | "sending" | "sent" | "error";
type TermMode = "0" | "7" | "15" | "30" | "custom";

function inferTermMode(dueDays: number): TermMode {
  if (dueDays === 0 || dueDays === 7 || dueDays === 15 || dueDays === 30) {
    return String(dueDays) as TermMode;
  }
  return "custom";
}

interface Props {
  clients: Client[];
  presets: Preset[];
  invoices: Invoice[];
  defaultStyle: InvoiceStyle;
  defaultSender: SenderDetails;
  editingInvoice: Invoice | null;
  onSaveDefaultStyle: (style: InvoiceStyle) => void;
  onSaveDefaultSender: (sender: SenderDetails) => void;
  onSelectDraft: (draft: Invoice | null) => void;
  onSaveDraft: (draft: Invoice, isUpdate: boolean) => void;
  onUpdateInvoice: (invoice: Invoice, resendAfterUpdate: boolean) => Promise<void>;
  onDeleteDraft: (id: string) => void;
  onRequestDeleteInvoice: (inv: Invoice) => void;
  onAddClient: (c: Omit<Client, "id">) => Client;
  onResult: (r: {
    ok: boolean;
    status?: "Sent" | "Pending Approval" | "duplicate";
    message: string;
    detail?: string;
    invoiceNumber?: string;
    invoiceId?: string;
    pdfDriveUrl?: string | null;
    convertedFromDraftId?: string;
    googleNotConnected?: boolean;
    unauthorized?: boolean;
  }) => void;
  onDownloadDraftPdf: (inv: Invoice) => void;
  onOpenSettings: () => void;
  onCancel: () => void;
  googleConnected?: boolean | null;
}

const CURRENCIES: Currency[] = ["INR", "USD", "EUR", "GBP"];

export default function Builder({
  clients,
  presets,
  invoices,
  defaultStyle,
  defaultSender,
  editingInvoice,
  onSaveDefaultStyle,
  onSaveDefaultSender,
  onSelectDraft,
  onSaveDraft,
  onUpdateInvoice,
  onDeleteDraft,
  onRequestDeleteInvoice,
  onAddClient,
  onResult,
  onDownloadDraftPdf,
  onOpenSettings,
  onCancel,
  googleConnected,
}: Props) {
  const savedDrafts = useMemo(() => invoices.filter((i) => i.status === "draft"), [invoices]);

  const isUpdatingExisting = Boolean(editingInvoice && editingInvoice.id && editingInvoice.status !== "draft");
  const isEditingDraft = Boolean(editingInvoice && editingInvoice.id && editingInvoice.status === "draft");

  const initialClient = editingInvoice
    ? clients.find((c) => c.id === editingInvoice.client_id) ?? clients[0]
    : clients[0];

  const [clientId, setClientId] = useState(initialClient?.id ?? "");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({
    name: "",
    email: "",
    phone: "",
    address: "",
    company: "",
    currency: "INR" as Currency,
    tax_rate: 0,
  });

  const client = clients.find((c) => c.id === clientId);

  const [billingEmail, setBillingEmail] = useState(editingInvoice?.billing_email ?? initialClient?.email ?? "");
  const [billingPhone, setBillingPhone] = useState(editingInvoice?.billing_phone ?? initialClient?.phone ?? "");
  const [billingAddress, setBillingAddress] = useState(editingInvoice?.billing_address ?? initialClient?.address ?? "");

  const [currency, setCurrency] = useState<Currency>(editingInvoice?.currency ?? initialClient?.currency ?? "INR");
  const [taxRate, setTaxRate] = useState(editingInvoice?.tax_rate ?? initialClient?.tax_rate ?? 0);
  const [discount, setDiscount] = useState(editingInvoice?.discount ?? 0);

  const initIssueDate = editingInvoice?.created_at
    ? toDateInputValue(editingInvoice.created_at)
    : toDateInputValue(new Date());
  const initDueDays = editingInvoice?.due_days ?? 7;
  const initDueDate = editingInvoice?.due_date
    ? toDateInputValue(editingInvoice.due_date)
    : addDaysToDateInput(initIssueDate, initDueDays);

  const [issueDateStr, setIssueDateStr] = useState(initIssueDate);
  const [dueDateStr, setDueDateStr] = useState(initDueDate < initIssueDate ? initIssueDate : initDueDate);
  const [termMode, setTermMode] = useState<TermMode>(() =>
    inferTermMode(diffDaysBetweenDateInputs(initIssueDate, initDueDate < initIssueDate ? initIssueDate : initDueDate)),
  );
  const [invoiceStatus, setInvoiceStatus] = useState<Status>(
    editingInvoice && editingInvoice.status !== "draft" ? editingInvoice.status : "sent",
  );
  const [context, setContext] = useState(editingInvoice?.project_context ?? "");
  const [style, setStyle] = useState<InvoiceStyle>(() => normalizeInvoiceStyle(editingInvoice?.style ?? defaultStyle));
  const [sender, setSender] = useState<SenderDetails>(() =>
    normalizeSenderDetails(editingInvoice?.sender ?? defaultSender),
  );
  const [senderOpen, setSenderOpen] = useState(() => !(defaultSender.name && defaultSender.accountNumber));
  const [customizerOpen, setCustomizerOpen] = useState(true);

  const [items, setItems] = useState<LineItem[]>(() =>
    editingInvoice?.line_items?.length
      ? editingInvoice.line_items.map((li) => ({ ...li }))
      : [
          {
            id: `li_${Date.now()}_0`,
            description: presets[0]?.name ?? "",
            quantity: 1,
            unit_price: presets[0]?.unit_price ?? 0,
            preset_id: presets[0]?.id,
          },
        ],
  );
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [idem, setIdem] = useState(() => editingInvoice?.idempotency_key || uuid());

  // Sync form state whenever user switches to editing a draft, updating an existing invoice, or duplicating
  const editingKey = editingInvoice ? `${editingInvoice.id || "clone"}_${editingInvoice.idempotency_key}` : "__new__";
  useEffect(() => {
    if (editingInvoice) {
      const c = clients.find((x) => x.id === editingInvoice.client_id);
      const nextIssue = editingInvoice.created_at ? toDateInputValue(editingInvoice.created_at) : toDateInputValue(new Date());
      const rawDue = editingInvoice.due_date
        ? toDateInputValue(editingInvoice.due_date)
        : addDaysToDateInput(nextIssue, editingInvoice.due_days ?? 7);
      const nextDue = rawDue < nextIssue ? nextIssue : rawDue;
      setClientId(editingInvoice.client_id);
      setBillingEmail(editingInvoice.billing_email ?? c?.email ?? "");
      setBillingPhone(editingInvoice.billing_phone ?? c?.phone ?? "");
      setBillingAddress(editingInvoice.billing_address ?? c?.address ?? "");
      setCurrency(editingInvoice.currency);
      setTaxRate(editingInvoice.tax_rate);
      setDiscount(editingInvoice.discount);
      setIssueDateStr(nextIssue);
      setDueDateStr(nextDue);
      setTermMode(inferTermMode(diffDaysBetweenDateInputs(nextIssue, nextDue)));
      setInvoiceStatus(editingInvoice.status !== "draft" ? editingInvoice.status : "sent");
      setContext(editingInvoice.project_context);
      setItems(
        editingInvoice.line_items.length
          ? editingInvoice.line_items.map((li) => ({ ...li }))
          : [
              {
                id: `li_${Date.now()}_0`,
                description: presets[0]?.name ?? "",
                quantity: 1,
                unit_price: presets[0]?.unit_price ?? 0,
                preset_id: presets[0]?.id,
              },
            ],
      );
      setStyle(normalizeInvoiceStyle(editingInvoice.style ?? defaultStyle));
      setSender(normalizeSenderDetails(editingInvoice.sender ?? defaultSender));
      setIdem(editingInvoice.idempotency_key || uuid());
      setPhase("idle");
      setError("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingKey]);

  const dueDays = useMemo(() => diffDaysBetweenDateInputs(issueDateStr, dueDateStr), [issueDateStr, dueDateStr]);
  const issueIso = useMemo(() => dateInputToIso(issueDateStr), [issueDateStr]);
  const dueIso = useMemo(() => dateInputToIso(dueDateStr), [dueDateStr]);

  const nextFinalId = nextInvoiceId(invoices);
  const displayId = isUpdatingExisting || isEditingDraft ? editingInvoice!.id : nextFinalId;

  const handleIssueDateChange = (nextIssue: string) => {
    if (!nextIssue) return;
    setIssueDateStr(nextIssue);
    if (termMode !== "custom") {
      setDueDateStr(addDaysToDateInput(nextIssue, Number(termMode)));
    } else if (dueDateStr < nextIssue) {
      setDueDateStr(nextIssue);
    }
  };

  const handleTermModeChange = (nextMode: TermMode) => {
    setTermMode(nextMode);
    if (nextMode !== "custom") {
      setDueDateStr(addDaysToDateInput(issueDateStr, Number(nextMode)));
    }
  };

  const handleDueDateChange = (nextDue: string) => {
    if (!nextDue) return;
    const safeDue = nextDue < issueDateStr ? issueDateStr : nextDue;
    setDueDateStr(safeDue);
    const diff = diffDaysBetweenDateInputs(issueDateStr, safeDue);
    setTermMode(inferTermMode(diff));
  };

  const resetToBlank = () => {
    const first = clients[0];
    onSelectDraft(null);
    setClientId(first?.id ?? "");
    setBillingEmail(first?.email ?? "");
    setBillingPhone(first?.phone ?? "");
    setBillingAddress(first?.address ?? "");
    setCurrency(first?.currency ?? "INR");
    setTaxRate(first?.tax_rate ?? 0);
    setDiscount(0);
    const todayStr = toDateInputValue(new Date());
    setIssueDateStr(todayStr);
    setTermMode("7");
    setDueDateStr(addDaysToDateInput(todayStr, 7));
    setInvoiceStatus("sent");
    setContext("");
    setStyle(normalizeInvoiceStyle(defaultStyle));
    setSender(normalizeSenderDetails(defaultSender));
    setItems([
      {
        id: `li_${Date.now()}_reset`,
        description: presets[0]?.name ?? "",
        quantity: 1,
        unit_price: presets[0]?.unit_price ?? 0,
        preset_id: presets[0]?.id,
      },
    ]);
    setIdem(uuid());
    setPhase("idle");
    setError("");
  };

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

  const removeItem = (id: string) => setItems((prev) => prev.filter((i) => i.id !== id));

  const valid = Boolean(client) && items.some((i) => i.description.trim() && i.quantity > 0);
  const canSaveDraft = Boolean(client);

  const buildInvoiceSnapshot = (statusOverride?: Status): Invoice => {
    const cleanItems = items.filter((i) => i.description.trim()).map((i) => ({ ...i }));
    const nextStatus = statusOverride ?? (isUpdatingExisting ? invoiceStatus : "sent");
    const paidAt =
      nextStatus === "paid"
        ? editingInvoice?.paid_at || new Date().toISOString()
        : undefined;
    const turnaroundDays =
      nextStatus === "paid"
        ? Math.max(1, editingInvoice?.turnaround_days || diffDaysBetweenDateInputs(issueDateStr, toDateInputValue(new Date())))
        : 0;
    return {
      id:
        nextStatus === "draft"
          ? isEditingDraft
            ? editingInvoice!.id
            : nextDraftId(invoices)
          : isUpdatingExisting
            ? editingInvoice!.id
            : nextFinalId,
      client_id: client?.id ?? "",
      project_context: context.trim() || "Untitled edit",
      currency,
      tax_rate: taxRate,
      discount,
      due_days: dueDays,
      created_at: issueIso,
      due_date: dueIso,
      paid_at: paidAt,
      status: nextStatus,
      line_items:
        cleanItems.length > 0
          ? cleanItems
          : [{ id: `li_${Date.now()}_draft`, description: "Work in progress", quantity: 1, unit_price: 0 }],
      turnaround_days: turnaroundDays,
      idempotency_key: idem,
      billing_email: billingEmail.trim() || client?.email || "—",
      billing_phone: billingPhone.trim() || client?.phone || "—",
      billing_address: billingAddress.trim() || client?.address || "—",
      style: normalizeInvoiceStyle(style),
      sender: normalizeSenderDetails(sender),
    };
  };

  const handleSaveAsDraft = () => {
    if (!canSaveDraft) return;
    const snapshot = buildInvoiceSnapshot("draft");
    onSaveDraft(snapshot, isEditingDraft);
    onSelectDraft(snapshot);
  };

  async function handleConnectGoogleDirect() {
    if (connectingGoogle) return;
    setConnectingGoogle(true);
    try {
      const { authUrl } = await backendApi.connectGoogle();
      window.location.href = authUrl;
    } catch (err) {
      const msg =
        err instanceof BackendApiError
          ? err.isUnauthorized
            ? "Your session expired. Please sign in again."
            : err.message
          : err instanceof Error
            ? err.message
            : "Could not start Google connection.";
      onResult({ ok: false, message: "Google Connect Failed", detail: msg });
      setConnectingGoogle(false);
    }
  }

  async function saveExistingUpdate(notifyWebhook: boolean) {
    if (!client || !valid || !isUpdatingExisting || phase === "sending" || phase === "sent") return;
    setPhase("sending");
    setError("");
    try {
      const updated = buildInvoiceSnapshot(invoiceStatus);
      await onUpdateInvoice(updated, notifyWebhook);
      setPhase("sent");
      window.setTimeout(() => {
        resetToBlank();
        onCancel();
      }, 1200);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not update invoice.";
      setPhase("error");
      setError(msg);
      window.setTimeout(() => setPhase("idle"), 2600);
    }
  }

  async function submit() {
    if (isUpdatingExisting) {
      await saveExistingUpdate(false);
      return;
    }
    if (!client || !valid || phase === "sending" || phase === "sent") return;
    setPhase("sending");
    setError("");
    try {
      const cleanLineItems = items
        .filter((i) => i.description.trim())
        .map((i) => ({
          description: i.description.trim(),
          quantity: Math.max(1, Number(i.quantity) || 1),
          unit_price: Math.max(0, Number(i.unit_price) || 0),
        }));

      const emailValue = (billingEmail || client.email).trim();
      const res = await backendApi.createInvoice({
        invoice_id: isEditingDraft ? editingInvoice?.invoice_id : undefined,
        idempotency_key: idem,
        client: {
          client_id: client.id,
          name: client.name,
          email: emailValue,
          company: client.company,
          phone: (billingPhone || client.phone).trim(),
          address: (billingAddress || client.address).trim(),
        },
        invoice_meta: {
          currency,
          tax_rate: taxRate,
          discount,
          due_days: dueDays,
          project_context: context.trim(),
          document_type: sender.invoiceTitle || undefined,
          issue_date: issueDateStr,
          style: { ...style },
        },
        line_items: cleanLineItems,
      });

      const convertedFromDraftId = isEditingDraft ? editingInvoice?.id : undefined;
      const summaryMessage =
        res.status === "Sent"
          ? `Invoice ${res.invoice_number} sent`
          : res.status === "Pending Approval"
            ? `Invoice ${res.invoice_number} queued for approval`
            : `Invoice ${res.invoice_number} already processed`;
      const summaryDetail =
        res.status === "Sent"
          ? res.pdf_drive_url
            ? `Emailed & archived to Google Drive: ${res.pdf_drive_url}`
            : res.grand_total_formatted
              ? `Emailed ${res.grand_total_formatted} to ${emailValue}.`
              : `Emailed to ${emailValue}.`
          : res.status === "Pending Approval"
            ? res.reason || `Risk level: ${res.risk_level ?? "medium"}. Approve & Send from the Ledger.`
            : "Duplicate submission skipped safely.";

      setPhase("sent");
      onResult({
        ok: true,
        status: res.status,
        message: summaryMessage,
        detail: summaryDetail,
        invoiceNumber: res.invoice_number,
        invoiceId: res.invoice_id,
        pdfDriveUrl: res.pdf_drive_url,
        convertedFromDraftId,
      });
      setIdem(uuid());
      window.setTimeout(() => {
        resetToBlank();
      }, 1800);
    } catch (err) {
      if (err instanceof BackendApiError) {
        if (err.isUnauthorized) {
          const msg = "Your session expired. Please sign in again.";
          setPhase("error");
          setError(msg);
          onResult({ ok: false, message: "Session expired", detail: msg, unauthorized: true });
          window.setTimeout(() => setPhase("idle"), 2600);
          return;
        }
        if (err.isGoogleNotConnected) {
          const msg = "Google Gmail & Drive is not connected. Open Settings and click Connect Gmail & Drive.";
          setPhase("error");
          setError(msg);
          onResult({ ok: false, message: "Connect Google first", detail: msg, googleNotConnected: true });
          window.setTimeout(() => setPhase("idle"), 4000);
          return;
        }
        setPhase("error");
        setError(err.message);
        onResult({ ok: false, message: "Send failed", detail: err.message });
        window.setTimeout(() => setPhase("idle"), 3000);
        return;
      }
      const msg = err instanceof Error ? err.message : "Could not send invoice.";
      setPhase("error");
      setError(msg);
      onResult({ ok: false, message: "Send failed", detail: msg });
      window.setTimeout(() => setPhase("idle"), 3000);
    }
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
            <Micro>
              {isUpdatingExisting
                ? "Updating finalized invoice"
                : isEditingDraft
                  ? "Editing saved draft"
                  : "Invoice builder"}
            </Micro>
            <h2 className="mt-1.5 text-[clamp(1.5rem,3vw,2.1rem)] font-extrabold leading-none tracking-[-0.035em]">
              {isUpdatingExisting
                ? "Update Invoice"
                : isEditingDraft
                  ? "Edit Draft Invoice"
                  : "New Invoice"}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md border border-hair bg-white px-2.5 py-1.5 font-mono text-[11.5px] font-bold">
              {displayId}
            </span>
            {(isEditingDraft || isUpdatingExisting) && (
              <button
                type="button"
                onClick={resetToBlank}
                className="rounded-md border border-hair bg-white px-3 py-1.5 text-[12px] font-bold text-ink transition hover:border-ink"
              >
                + Blank
              </button>
            )}
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md border border-hair bg-white px-3 py-1.5 text-[12px] font-bold text-mute transition hover:text-ink"
            >
              {isUpdatingExisting ? "Back to Ledger" : "Discard"}
            </button>
          </div>
        </header>

        {/* Saved drafts quick switcher */}
        {savedDrafts.length > 0 && !isUpdatingExisting && (
          <section className="rounded-xl border border-hair bg-white p-3.5 sm:p-4 shadow-sheet">
            <div className="flex items-center justify-between gap-2">
              <Micro>Saved Drafts ({savedDrafts.length})</Micro>
              <span className="font-mono text-[10px] text-mute">click to load &amp; update</span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {savedDrafts.map((d) => {
                const dc = clients.find((c) => c.id === d.client_id);
                const active = editingInvoice?.id === d.id;
                return (
                  <div
                    key={d.id}
                    className={`inline-flex items-center gap-1 rounded-lg border text-[12px] transition ${
                      active ? "border-ink bg-ink text-white" : "border-hair bg-paper text-ink hover:border-ink"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectDraft(d)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 font-bold"
                    >
                      <FilePenLine size={12} />
                      <span className="font-mono text-[11px]">{d.id}</span>
                      <span className={`max-w-[120px] truncate text-[11.5px] font-normal ${active ? "text-white/80" : "text-mute"}`}>
                        · {dc?.name ?? "Client"}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete draft ${d.id}`}
                      title={`Delete draft ${d.id}`}
                      onClick={() => {
                        onDeleteDraft(d.id);
                        if (active) resetToBlank();
                      }}
                      className={`mr-1 rounded p-1 transition ${
                        active ? "text-white/75 hover:bg-white/15 hover:text-white" : "text-mute hover:bg-white hover:text-overdue"
                      }`}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* client & contact details */}
        <section className="rounded-xl border border-hair bg-white p-4 sm:p-5 shadow-sheet">
          <div className="mb-3 flex items-center justify-between">
            <Micro>01 · Client &amp; Invoice Details</Micro>
            <span className="font-mono text-[10px] text-mute">1-click autofill</span>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setPickerOpen((v) => {
                  const next = !v;
                  if (next && clients.length === 0) setAdding(true);
                  return next;
                });
              }}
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
                  <span className="text-mute">
                    {clients.length === 0 ? "Add your first client…" : "Select a saved client…"}
                  </span>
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
                      <li className="px-3 py-3 text-[12.5px] text-mute">
                        {clients.length === 0
                          ? "No saved clients yet — add one below."
                          : `No saved client matches “${query}”.`}
                      </li>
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
                                setDraft({ name: "", email: "", phone: "", address: "", company: "", currency: "INR", tax_rate: 0 });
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
                placeholder="+1 (555) 000-0000"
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

        {/* 02 · your details & bank info */}
        <section className="rounded-xl border border-hair bg-white p-4 sm:p-5 shadow-sheet">
          <button
            type="button"
            onClick={() => setSenderOpen((v) => !v)}
            aria-expanded={senderOpen}
            className="flex w-full items-center justify-between gap-3 text-left"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Micro>02 · Your Details &amp; Bank Info</Micro>
              {sender.name && (
                <span className="hidden truncate rounded bg-paper px-2 py-0.5 font-mono text-[10.5px] font-bold text-ink sm:inline">
                  {sender.name}
                </span>
              )}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] text-mute">
              <Landmark size={13} />
              {senderOpen ? "hide" : "edit user & bank"}
              <ChevronDown size={14} className={`transition ${senderOpen ? "rotate-180" : ""}`} />
            </span>
          </button>

          <AnimatePresence initial={false}>
            {senderOpen && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden"
              >
                <div className="mt-4 border-t border-hair pt-4">
                  <SenderDetailsEditor
                    sender={sender}
                    onChange={setSender}
                    onSaveDefault={onSaveDefaultSender}
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* line items */}
        <section className="rounded-xl border border-hair bg-white p-4 sm:p-5 shadow-sheet">
          <div className="mb-3 flex items-center justify-between">
            <Micro>03 · Line Items</Micro>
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
                      aria-label={`Delete line item ${it.description || ""}`.trim()}
                      title="Delete line item"
                      onClick={() => removeItem(it.id)}
                      className="ml-auto inline-flex items-center gap-1 rounded-md p-2 text-mute transition hover:bg-white hover:text-overdue"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>

          {items.length === 0 && (
            <div className="mb-3 rounded-lg border border-dashed border-hair bg-paper/50 px-4 py-5 text-center text-[12.5px] text-mute">
              All line items removed — add a service or custom item below.
            </div>
          )}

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
          <Micro>04 · Invoice settings &amp; customized dates</Micro>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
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
              <Label>Issue Date</Label>
              <input
                type="date"
                aria-label="Issue Date"
                className={`${inputCls} font-mono`}
                value={issueDateStr}
                onChange={(e) => handleIssueDateChange(e.target.value)}
              />
            </label>
            <label className="block">
              <Label>Due terms</Label>
              <select
                aria-label="Due terms"
                className={inputCls}
                value={termMode}
                onChange={(e) => handleTermModeChange(e.target.value as TermMode)}
              >
                {DUE_TERMS.map((t) => (
                  <option key={t.days} value={String(t.days)}>
                    {t.label}
                  </option>
                ))}
                <option value="custom">Custom Date ({dueDays}d)</option>
              </select>
            </label>
            <label className="block">
              <Label hint={`${dueDays}d`}>Custom Due Date</Label>
              <input
                type="date"
                aria-label="Custom Due Date"
                min={issueDateStr}
                className={`${inputCls} font-mono`}
                value={dueDateStr}
                onChange={(e) => handleDueDateChange(e.target.value)}
              />
            </label>
          </div>

          {isUpdatingExisting && (
            <div className="mt-4">
              <label className="block sm:max-w-xs">
                <Label>Invoice status</Label>
                <select
                  aria-label="Invoice status"
                  className={inputCls}
                  value={invoiceStatus}
                  onChange={(e) => setInvoiceStatus(e.target.value as Status)}
                >
                  <option value="sent">Sent</option>
                  <option value="pending">Pending Approval</option>
                  <option value="overdue">Overdue</option>
                  <option value="paid">Paid</option>
                </select>
              </label>
            </div>
          )}

          <label className="mt-4 block">
            <Label>Project context</Label>
            <input
              className={inputCls}
              placeholder="Describe the project or deliverables…"
              value={context}
              onChange={(e) => setContext(e.target.value)}
            />
          </label>
        </section>

        {/* 05 · customize invoice */}
        <section className="rounded-xl border border-hair bg-white p-4 sm:p-5 shadow-sheet">
          <button
            type="button"
            onClick={() => setCustomizerOpen((v) => !v)}
            aria-expanded={customizerOpen}
            className="flex w-full items-center justify-between gap-3 text-left"
          >
            <span className="flex items-center gap-2">
              <Micro>05 · Customize Invoice</Micro>
              <span
                className="inline-block h-3.5 w-3.5 rounded-full border border-black/15"
                style={{ backgroundColor: style.accentColor }}
                aria-hidden
              />
              {style.logoDataUrl && (
                <span className="rounded bg-paper px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink">
                  logo
                </span>
              )}
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-mute">
              <Palette size={13} />
              {customizerOpen ? "hide" : "color & logo"}
              <ChevronDown size={14} className={`transition ${customizerOpen ? "rotate-180" : ""}`} />
            </span>
          </button>

          <AnimatePresence initial={false}>
            {customizerOpen && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden"
              >
                <div className="mt-4 border-t border-hair pt-4">
                  <InvoiceCustomizer
                    style={style}
                    onChange={setStyle}
                    onSaveDefault={onSaveDefaultStyle}
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* actions: generate/convert + save draft + settings */}
        <section className="rounded-xl border border-hair bg-white p-4 sm:p-5 shadow-sheet">
          {googleConnected === false && (
            <div
              role="status"
              className="mb-3 flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-pending/30 bg-pendingsoft px-3.5 py-2.5"
            >
              <div className="flex min-w-0 items-center gap-2 text-[12.5px] font-semibold text-pending">
                <Link2 size={14} className="shrink-0" />
                <span>Gmail &amp; Drive not connected — connect Google before emailing invoices.</span>
              </div>
              <button
                type="button"
                disabled={connectingGoogle}
                onClick={() => void handleConnectGoogleDirect()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-[11.5px] font-bold text-white transition hover:bg-black disabled:opacity-60"
              >
                {connectingGoogle ? "Connecting..." : "Connect Gmail & Drive"}
              </button>
            </div>
          )}
          <div className="flex flex-col gap-2.5">
            <div className="relative w-full">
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
                      <>
                        {isUpdatingExisting ? "Updating invoice…" : "Sending invoice…"}
                      </>
                    ) : phase === "sent" ? (
                      <motion.span
                        initial={{ scale: 0.6 }}
                        animate={{ scale: [1, 1.16, 1] }}
                        transition={{ duration: 0.5 }}
                        className="flex items-center gap-2"
                      >
                        <Check size={18} />{" "}
                        {isUpdatingExisting
                          ? "Invoice Updated!"
                          : isEditingDraft
                            ? "Converted & Sent!"
                            : "Sent!"}
                      </motion.span>
                    ) : phase === "error" ? (
                      <>Failed — retry</>
                    ) : isUpdatingExisting ? (
                      <>
                        <Save size={17} /> Save Invoice Updates ({displayId})
                      </>
                    ) : isEditingDraft ? (
                      <>
                        <Send size={17} /> Convert to Final Invoice ({nextFinalId})
                      </>
                    ) : (
                      <>
                        <Send size={17} /> Generate &amp; Send Invoice
                      </>
                    )}
                </span>
              </button>
              {phase === "sent" && <Confetti />}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isUpdatingExisting ? (
                <button
                  type="button"
                  disabled={!valid || phase === "sending" || phase === "sent"}
                  onClick={() => void saveExistingUpdate(true)}
                  className="flex h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-hair bg-paper px-4 text-[13px] font-bold text-ink transition hover:border-ink hover:bg-white disabled:opacity-40"
                >
                  <Send size={15} />
                  Update &amp; Resend
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!canSaveDraft || phase === "sending"}
                  onClick={handleSaveAsDraft}
                  className="flex h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-hair bg-paper px-4 text-[13px] font-bold text-ink transition hover:border-ink hover:bg-white disabled:opacity-40"
                >
                  <Save size={15} />
                  {isEditingDraft ? "Update Draft" : "Save as Draft"}
                </button>
              )}

              {editingInvoice && (isEditingDraft || isUpdatingExisting) && (
                <button
                  type="button"
                  onClick={() => {
                    if (isEditingDraft) {
                      onDeleteDraft(editingInvoice.id);
                      resetToBlank();
                    } else {
                      onRequestDeleteInvoice(editingInvoice);
                    }
                  }}
                  className="flex h-11 items-center justify-center gap-1.5 rounded-lg border border-hair bg-white px-3.5 text-[13px] font-bold text-overdue transition hover:border-overdue"
                >
                  <Trash2 size={15} /> Delete
                </button>
              )}

              <button
                type="button"
                onClick={onOpenSettings}
                className="flex h-11 items-center justify-center gap-2 rounded-lg border border-hair bg-white px-4 text-[13px] font-bold text-mute transition hover:border-ink hover:text-ink"
              >
                <Settings2 size={15} /> Settings
              </button>
            </div>
          </div>

          {phase === "error" && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-overdue">
              <p>{error || "Request failed."}</p>
              {error.toLowerCase().includes("connect gmail") && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="rounded-md border border-overdue bg-white px-2.5 py-1 text-[11.5px] font-bold text-overdue transition hover:bg-overdue hover:text-white"
                >
                  Open Settings
                </button>
              )}
            </div>
          )}
        </section>
      </motion.form>

      {/* ------------------------------------------------- right: preview */}
      <motion.aside
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
        className="min-w-0 lg:sticky lg:top-6 lg:self-start"
      >
        <div className="mb-3 flex items-center justify-between">
          <Micro>Live paper preview</Micro>
          <span className="flex items-center gap-1.5 font-mono text-[10px] text-paid">
            <Sparkles size={11} /> realtime
          </span>
        </div>

        <div className="relative">
          <TornEdge fill={style.paperColor} />
          <InvoiceDocumentPreview
            testId="live-invoice-preview"
            invoiceId={displayId}
            currency={currency}
            taxRate={taxRate}
            discount={discount}
            issueDate={issueIso}
            dueDate={dueIso}
            projectContext={context}
            client={client}
            billingEmail={billingEmail}
            billingPhone={billingPhone}
            billingAddress={billingAddress}
            items={items}
            style={style}
            sender={sender}
            animateItems
            footerAction={
              <button
                type="button"
                disabled={!valid}
                onClick={() => onDownloadDraftPdf(buildInvoiceSnapshot(isEditingDraft ? "draft" : invoiceStatus))}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-hair bg-paper px-4 py-2.5 text-[12.5px] font-bold text-ink transition hover:border-ink hover:bg-white disabled:opacity-40"
              >
                <FileDown size={15} /> Download Invoice PDF
              </button>
            }
          />
        </div>
      </motion.aside>
    </div>
  );
}

function TornEdge({ fill = "#ffffff" }: { fill?: string }) {
  const teeth = Array.from({ length: 44 }, (_, i) => `L${i * 9.1 + 4.5} ${i % 2 === 0 ? 3 : 9}`).join(" ");
  return (
    <svg className="block h-[11px] w-full drop-shadow-[0_-1px_1px_rgba(17,17,17,0.05)]" viewBox="0 0 400 11" preserveAspectRatio="none" aria-hidden>
      <path d={`M0 11 L0 6 ${teeth} L400 6 L400 11 Z`} fill={fill} />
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
