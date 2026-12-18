import type { User } from "@supabase/supabase-js";
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  FileDown,
  FilePenLine,
  FilePlus2,
  FileText,
  Landmark,
  LayoutList,
  LogOut,
  Palette,
  Send,
  Settings2,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  DEFAULT_INVOICE_STYLE,
  DEFAULT_SENDER_DETAILS,
  cloneInvoiceAsNewDraftTemplate,
  convertDraftToFinalInvoice,
  money,
  normalizeInvoiceStyle,
  normalizeSenderDetails,
  totalsOf,
  type Client,
  type Invoice,
  type InvoiceStyle,
  type Preset,
  type SenderDetails,
} from "./lib/data";
import {
  downloadClientsCsv,
  downloadClientsExcel,
  downloadInvoicePdf,
} from "./lib/exporters";
import { legalHashFor, parseLegalHash, type LegalDocKey } from "./lib/legalDocs";
import { signOutUser, supabase } from "./lib/supabase";
import {
  DELETE_POLICY_FIX_SQL,
  STATUS_CONSTRAINT_FIX_SQL,
  checkSupabaseSchema,
  clearAllStudioData,
  convertDraftToFinalRow,
  createClientRow,
  createInvoiceRow,
  createPresetRow,
  deleteClientRow,
  deleteDraftRow,
  deleteInvoiceRow,
  deletePresetRow,
  fetchAllStudioData,
  markInvoicePaidRow,
  saveWorkspaceDefaultStyle,
  saveWorkspaceNote,
  saveWorkspaceSenderProfile,
  subscribeStudioRealtime,
  updateClientRow,
  updateDraftRow,
  updateInvoiceRow,
  updateInvoiceSenderRow,
  updateInvoiceStyleRow,
  updatePresetRow,
} from "./lib/supabaseStore";
import {
  DEFAULT_WEBHOOK,
  buildPayload,
  dispatchInvoice,
  sendWebhookTestPing,
  useWebhookConfig,
  uuid,
  validateWebhookUrl,
} from "./lib/store";
import AuthGate from "./components/AuthGate";
import LegalPage from "./components/LegalPage";
import SupabaseSetupCard from "./components/SupabaseSetupCard";
import Ledger from "./components/Ledger";
import Builder from "./components/Builder";
import ClientsTab from "./components/Clients";
import InvoiceDocumentPreview from "./components/InvoiceDocumentPreview";
import SenderDetailsEditor from "./components/SenderDetailsEditor";
import InvoiceCustomizer from "./components/InvoiceCustomizer";
import { Label, Modal, StatusPill, inputCls } from "./components/ui";

type Tab = "ledger" | "builder" | "clients";

const NAV: { key: Tab; label: string; icon: typeof LayoutList }[] = [
  { key: "ledger", label: "Ledger", icon: LayoutList },
  { key: "builder", label: "New Invoice", icon: FilePlus2 },
  { key: "clients", label: "Clients", icon: Users },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);
  const [schemaChecking, setSchemaChecking] = useState(false);
  const [schemaIssues, setSchemaIssues] = useState<string[] | null>(null);

  const [clients, setClients] = useState<Client[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [note, setNote] = useState("");
  const [defaultStyle, setDefaultStyle] = useState<InvoiceStyle>(DEFAULT_INVOICE_STYLE);
  const [defaultSender, setDefaultSender] = useState<SenderDetails>(DEFAULT_SENDER_DETAILS);
  const [paidPreviewStyles, setPaidPreviewStyles] = useState<Record<string, InvoiceStyle>>({});
  const [paidPreviewSenders, setPaidPreviewSenders] = useState<Record<string, SenderDetails>>({});
  const [cfg, setCfg] = useWebhookConfig();

  const [tab, setTab] = useState<Tab>("ledger");
  const [legalDoc, setLegalDoc] = useState<LegalDocKey | null>(() => parseLegalHash(window.location.hash));
  const [passwordRecoveryOpen, setPasswordRecoveryOpen] = useState(
    () => window.location.hash.includes("type=recovery") || window.location.search.includes("type=recovery"),
  );
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  const [duplicateTemplate, setDuplicateTemplate] = useState<Invoice | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [breakdown, setBreakdown] = useState<Invoice | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Invoice | null>(null);
  const [deletingInvoice, setDeletingInvoice] = useState(false);
  const [clearAllOpen, setClearAllOpen] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [webhookTestResult, setWebhookTestResult] = useState<{ ok: boolean; title: string; detail?: string } | null>(null);
  const [toast, setToast] = useState<{
    id: number;
    tone: "ok" | "err";
    title: string;
    body?: string;
    copySql?: string;
  } | null>(null);

  const pendingClientWrites = useRef<Map<string, Promise<void>>>(new Map());
  const userRef = useRef<User | null>(null);
  userRef.current = user;

  useEffect(() => {
    let mounted = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setUser(data.session?.user ?? null);
      setAuthReady(true);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const nextUser = session?.user ?? null;
      if (event === "PASSWORD_RECOVERY") {
        setPasswordRecoveryOpen(true);
      }
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setClients([]);
        setPresets([]);
        setInvoices([]);
        setNote("");
        setDefaultStyle(DEFAULT_INVOICE_STYLE);
        setDefaultSender(DEFAULT_SENDER_DETAILS);
        setEditingInvoiceId(null);
        setDuplicateTemplate(null);
        setBreakdown(null);
        setSchemaIssues(null);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const uid = user?.id ?? null;

  const refreshFromSupabase = useCallback(async () => {
    const activeUser = userRef.current;
    if (!activeUser) return;
    const data = await fetchAllStudioData(activeUser);
    setNote(data.note);
    setDefaultStyle(data.invoiceStyle);
    setDefaultSender(data.senderProfile);
    setClients(data.clients);
    setPresets(data.presets);
    setInvoices(data.invoices);
  }, []);

  const verifyAndLoadStudio = useCallback(async () => {
    const activeUser = userRef.current;
    if (!activeUser) return;
    setSchemaChecking(true);
    try {
      const status = await checkSupabaseSchema();
      if (!status.ready) {
        setSchemaIssues(status.issues);
        return;
      }
      setSchemaIssues(null);
      await refreshFromSupabase();
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setSchemaChecking(false);
    }
  }, [refreshFromSupabase]);

  useEffect(() => {
    if (!authReady || !uid) return;
    let active = true;
    let unsubscribeRealtime: (() => void) | null = null;

    void (async () => {
      setSchemaChecking(true);
      try {
        const status = await checkSupabaseSchema();
        if (!active) return;
        if (!status.ready) {
          setSchemaIssues(status.issues);
          return;
        }
        setSchemaIssues(null);
        await refreshFromSupabase();
        if (!active) return;
        unsubscribeRealtime = subscribeStudioRealtime(uid, () => {
          void refreshFromSupabase().catch(() => {
            /* transient realtime refresh error */
          });
        });
      } catch (err) {
        if (active) setFatalError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        if (active) setSchemaChecking(false);
      }
    })();

    return () => {
      active = false;
      if (unsubscribeRealtime) unsubscribeRealtime();
    };
  }, [authReady, uid, refreshFromSupabase]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const onHashChange = () => setLegalDoc(parseLegalHash(window.location.hash));
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const openLegal = (doc: LegalDocKey) => {
    setLegalDoc(doc);
    window.history.pushState(null, "", legalHashFor(doc));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const closeLegal = () => {
    setLegalDoc(null);
    window.history.pushState(null, "", `${window.location.pathname}${window.location.search}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (fatalError) {
    throw fatalError;
  }

  if (legalDoc) {
    return (
      <LegalPage
        docKey={legalDoc}
        onSwitchDoc={openLegal}
        onBack={closeLegal}
        userEmail={user?.email}
      />
    );
  }

  if (!authReady) {
    return <AuthGate loading onOpenLegal={openLegal} />;
  }

  if (passwordRecoveryOpen) {
    return (
      <AuthGate
        recoveryMode
        onRecoveryDone={() => {
          setPasswordRecoveryOpen(false);
          if (window.location.hash.includes("type=recovery") || window.location.search.includes("type=recovery")) {
            window.history.replaceState(null, "", window.location.pathname);
          }
        }}
        onOpenLegal={openLegal}
      />
    );
  }

  if (!user || !uid) {
    return <AuthGate onOpenLegal={openLegal} />;
  }

  if (schemaIssues && schemaIssues.length > 0) {
    return (
      <SupabaseSetupCard
        userEmail={user.email ?? undefined}
        issues={schemaIssues}
        checking={schemaChecking}
        onRecheck={() => void verifyAndLoadStudio()}
      />
    );
  }

  const notify = (tone: "ok" | "err", title: string, body?: string, copySql?: string) =>
    setToast({ id: Date.now(), tone, title, body, copySql });

  const formatErr = (err: unknown) => (err instanceof Error ? err.message : "Request failed.");

  const notifyDbError = (title: string, err: unknown) => {
    const msg = formatErr(err);
    const needsStatusSql = msg.includes("invoices_status_check") || msg.includes("23514");
    const needsDeleteSql = msg.includes("invoices_delete_own_or_n8n") || msg.includes("42501");
    notify(
      "err",
      title,
      msg,
      needsStatusSql ? STATUS_CONSTRAINT_FIX_SQL : needsDeleteSql ? DELETE_POLICY_FIX_SQL : undefined,
    );
  };

  const scheduleWebhookSync = () => {
    const safeRefresh = () => {
      void refreshFromSupabase().catch(() => {
        /* transient post-webhook refresh error */
      });
    };
    window.setTimeout(safeRefresh, 3000);
    window.setTimeout(safeRefresh, 8000);
    window.setTimeout(safeRefresh, 15000);
  };

  /* ------------------------------------------------------------ mutations */

  const handleSaveNote = (next: string) => {
    setNote(next);
    void saveWorkspaceNote(uid, next).catch((err) => notify("err", "Could not save note", formatErr(err)));
  };

  const markPaid = (id: string) => {
    const target = invoices.find((i) => i.id === id);
    if (!target || target.status === "paid") return;
    const created = new Date(target.created_at).getTime();
    const paidAt = new Date().toISOString();
    const turnaroundDays = Math.max(1, Math.round((Date.now() - created) / 86_400_000));
    setInvoices((prev) =>
      prev.map((i) => (i.id === id ? { ...i, status: "paid", paid_at: paidAt, turnaround_days: turnaroundDays } : i)),
    );
    void markInvoicePaidRow(id, paidAt, turnaroundDays)
      .then(() => {
        notify("ok", `${id} marked as paid`, "Synced to Supabase invoices table.");
        return refreshFromSupabase();
      })
      .catch((err) => {
        notify("err", `Could not update ${id}`, formatErr(err));
        void refreshFromSupabase();
      });
  };

  const handleDownloadPdf = (inv: Invoice) => {
    const client = clients.find((c) => c.id === inv.client_id);
    const effective =
      inv.status === "paid"
        ? {
            ...inv,
            style: paidPreviewStyles[inv.id] ?? inv.style,
            sender: paidPreviewSenders[inv.id] ?? inv.sender,
          }
        : inv;
    downloadInvoicePdf(effective, client, defaultStyle, defaultSender);
    notify("ok", `${inv.id}.pdf downloaded`, client ? `Billed to ${client.name}` : undefined);
  };

  const handleSaveDefaultStyle = (style: InvoiceStyle) => {
    const clean = normalizeInvoiceStyle(style);
    setDefaultStyle(clean);
    void saveWorkspaceDefaultStyle(uid, clean)
      .then(() => notify("ok", "Default invoice style saved", "Applied automatically to new invoices."))
      .catch((err) => notify("err", "Could not save style", formatErr(err)));
  };

  const handleSaveDefaultSender = (sender: SenderDetails) => {
    const clean = normalizeSenderDetails(sender);
    setDefaultSender(clean);
    void saveWorkspaceSenderProfile(uid, clean)
      .then(() => notify("ok", "Default user & bank details saved", "Applied automatically to new invoices."))
      .catch((err) => notify("err", "Could not save user details", formatErr(err)));
  };

  const handleUpdateInvoiceStyle = (
    invoiceId: string,
    updater: InvoiceStyle | ((prev: InvoiceStyle) => InvoiceStyle),
  ) => {
    const currentInv = invoices.find((i) => i.id === invoiceId);
    if (!currentInv) return;
    const current = normalizeInvoiceStyle(
      (currentInv.status === "paid" ? paidPreviewStyles[invoiceId] : undefined) ??
        currentInv.style ??
        defaultStyle,
    );
    const next = normalizeInvoiceStyle(typeof updater === "function" ? updater(current) : updater);

    if (currentInv.status === "paid") {
      setPaidPreviewStyles((prev) => ({ ...prev, [invoiceId]: next }));
      return;
    }

    setInvoices((prev) => prev.map((i) => (i.id === invoiceId ? { ...i, style: next } : i)));
    void updateInvoiceStyleRow(invoiceId, next).catch((err) =>
      notify("err", "Could not update invoice style", formatErr(err)),
    );
  };

  const handleUpdateInvoiceSender = (
    invoiceId: string,
    updater: SenderDetails | ((prev: SenderDetails) => SenderDetails),
  ) => {
    const currentInv = invoices.find((i) => i.id === invoiceId);
    if (!currentInv) return;
    const current = normalizeSenderDetails(
      (currentInv.status === "paid" ? paidPreviewSenders[invoiceId] : undefined) ??
        currentInv.sender ??
        defaultSender,
    );
    const next = normalizeSenderDetails(typeof updater === "function" ? updater(current) : updater);

    if (currentInv.status === "paid") {
      setPaidPreviewSenders((prev) => ({ ...prev, [invoiceId]: next }));
      return;
    }

    setInvoices((prev) => prev.map((i) => (i.id === invoiceId ? { ...i, sender: next } : i)));
    void updateInvoiceSenderRow(invoiceId, next).catch((err) =>
      notify("err", "Could not update invoice user details", formatErr(err)),
    );
  };

  const handleSaveDraft = (draftInvoice: Invoice, isUpdate: boolean) => {
    const waitClient = pendingClientWrites.current.get(draftInvoice.client_id) ?? Promise.resolve();
    const exists = isUpdate && invoices.some((i) => i.id === draftInvoice.id);
    const client = clients.find((c) => c.id === draftInvoice.client_id);
    void waitClient
      .then(() => (exists ? updateDraftRow(uid, draftInvoice, client) : createInvoiceRow(uid, draftInvoice, client)))
      .then(() => refreshFromSupabase())
      .then(() => {
        setHighlight(draftInvoice.id);
        notify(
          "ok",
          exists ? `${draftInvoice.id} draft updated` : `${draftInvoice.id} saved as draft`,
          "Saved in Supabase — edit anytime or convert to a final invoice.",
        );
        window.setTimeout(() => setHighlight(null), 5000);
      })
      .catch((err) => notifyDbError("Could not save draft", err));
  };

  const handleEditInvoice = (inv: Invoice) => {
    if (inv.status === "paid") {
      notify("err", "Paid invoice is locked", `${inv.id} is already paid and cannot be edited.`);
      return;
    }
    setBreakdown(null);
    setDuplicateTemplate(null);
    setEditingInvoiceId(inv.id);
    setTab("builder");
  };

  const handleDuplicateInvoice = (inv: Invoice) => {
    setBreakdown(null);
    setEditingInvoiceId(null);
    setDuplicateTemplate(cloneInvoiceAsNewDraftTemplate(inv, uuid()));
    setTab("builder");
    notify("ok", `Duplicated ${inv.id}`, "Customize dates or line items and send.");
  };

  const handleUpdateInvoice = async (updated: Invoice, notifyWebhook: boolean) => {
    const client = clients.find((c) => c.id === updated.client_id);
    const waitClient = pendingClientWrites.current.get(updated.client_id) ?? Promise.resolve();
    try {
      await waitClient;
      await updateInvoiceRow(uid, updated, client);
      if (notifyWebhook && client) {
        const res = await dispatchInvoice(
          buildPayload({
            idempotency_key: `${updated.idempotency_key || updated.id}_upd_${Date.now()}`,
            invoice_number: updated.id,
            sender: updated.sender ?? defaultSender,
            client,
            line_items: updated.line_items,
            currency: updated.currency,
            tax_rate: updated.tax_rate,
            discount: updated.discount,
            due_days: updated.due_days,
            issue_date: updated.created_at.slice(0, 10),
            due_date: updated.due_date.slice(0, 10),
            project_context: updated.project_context,
            billing_email: updated.billing_email,
            billing_phone: updated.billing_phone,
            billing_address: updated.billing_address,
          }),
          cfg,
        );
        if (!res.ok) {
          notify("err", `${updated.id} updated in Supabase, webhook failed`, res.detail || res.message);
        }
      }
      await refreshFromSupabase();
      setEditingInvoiceId(null);
      setDuplicateTemplate(null);
      setHighlight(updated.id);
      notify(
        "ok",
        `${updated.id} updated`,
        notifyWebhook && !cfg.demo ? "Saved to Supabase and synced with n8n webhook." : "Saved changes to Supabase.",
      );
      window.setTimeout(() => setHighlight(null), 7000);
    } catch (err) {
      notifyDbError(`Could not update ${updated.id}`, err);
      throw err;
    }
  };

  const handleDeleteDraft = (id: string) => {
    void deleteDraftRow(uid, id)
      .then(() => refreshFromSupabase())
      .then(() => {
        if (editingInvoiceId === id) setEditingInvoiceId(null);
        if (breakdown?.id === id) setBreakdown(null);
        notify("ok", `${id} deleted`, "Draft removed from Supabase.");
      })
      .catch((err) => notifyDbError(`Could not delete ${id}`, err));
  };

  const confirmDeleteInvoice = async () => {
    if (!deleteTarget || deletingInvoice) return;
    const target = deleteTarget;
    setDeletingInvoice(true);
    try {
      if (target.status === "draft") {
        await deleteDraftRow(uid, target.id);
      } else {
        await deleteInvoiceRow(target.id);
      }
      await refreshFromSupabase();
      if (editingInvoiceId === target.id) {
        setEditingInvoiceId(null);
        setDuplicateTemplate(null);
        setTab("ledger");
      }
      if (breakdown?.id === target.id) setBreakdown(null);
      setDeleteTarget(null);
      notify("ok", `${target.id} deleted`, "Invoice removed permanently.");
    } catch (err) {
      notifyDbError(`Could not delete ${target.id}`, err);
    } finally {
      setDeletingInvoice(false);
    }
  };

  const confirmClearAllData = async () => {
    if (clearingAll) return;
    setClearingAll(true);
    try {
      await clearAllStudioData(uid);
      try {
        window.localStorage.removeItem("cutroom.displayCurrency");
      } catch {
        /* ignore local storage access error */
      }
      setInvoices([]);
      setClients([]);
      setPresets([]);
      setNote("");
      setEditingInvoiceId(null);
      setDuplicateTemplate(null);
      setBreakdown(null);
      setDeleteTarget(null);
      setClearAllOpen(false);
      setSettingsOpen(false);
      setTab("ledger");
      await refreshFromSupabase();
      notify("ok", "Workspace cleared", "All invoices, clients, presets, and notes have been deleted.");
    } catch (err) {
      notifyDbError("Could not clear all data", err);
    } finally {
      setClearingAll(false);
    }
  };

  const handleConvertDraft = async (draft: Invoice) => {
    const client = clients.find((c) => c.id === draft.client_id);
    if (!client) {
      notify("err", "Client missing", "Select a valid client before converting this draft.");
      return;
    }
    const finalized = convertDraftToFinalInvoice(draft, invoices);
    const res = await dispatchInvoice(
      buildPayload({
        idempotency_key: draft.idempotency_key || uuid(),
        invoice_number: finalized.id,
        sender: draft.sender ?? defaultSender,
        client,
        line_items: draft.line_items,
        currency: draft.currency,
        tax_rate: draft.tax_rate,
        discount: draft.discount,
        due_days: finalized.due_days,
        issue_date: finalized.created_at.slice(0, 10),
        due_date: finalized.due_date.slice(0, 10),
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
    try {
      if (cfg.demo) {
        await convertDraftToFinalRow(uid, draft.id, finalized, client);
      } else {
        await deleteDraftRow(uid, draft.id);
        scheduleWebhookSync();
      }
      await refreshFromSupabase();
      if (editingInvoiceId === draft.id) setEditingInvoiceId(null);
      if (breakdown?.id === draft.id) setBreakdown(null);
      setHighlight(finalized.id);
      notify(
        "ok",
        cfg.demo ? `${draft.id} converted to ${finalized.id}` : `${draft.id} sent to n8n workflow`,
        cfg.demo
          ? "Final invoice recorded in Supabase invoices table."
          : "n8n is writing the final invoice directly into your shared Supabase database.",
      );
      window.setTimeout(() => setHighlight(null), 7000);
    } catch (err) {
      notifyDbError("Could not convert draft", err);
    }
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
        invoice_number: inv.id,
        sender: inv.sender ?? defaultSender,
        client,
        line_items: inv.line_items,
        currency: inv.currency,
        tax_rate: inv.tax_rate,
        discount: inv.discount,
        due_days: inv.due_days,
        issue_date: inv.created_at.slice(0, 10),
        due_date: inv.due_date.slice(0, 10),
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
      const inv = r.invoice;
      const client = clients.find((c) => c.id === inv.client_id);
      const waitClient = pendingClientWrites.current.get(inv.client_id) ?? Promise.resolve();

      const persistOp = () => {
        if (!cfg.demo) {
          if (r.convertedFromDraftId) {
            return deleteDraftRow(uid, r.convertedFromDraftId);
          }
          return Promise.resolve();
        }
        return r.convertedFromDraftId
          ? convertDraftToFinalRow(uid, r.convertedFromDraftId, inv, client)
          : createInvoiceRow(uid, inv, client);
      };

      void waitClient
        .then(() => persistOp())
        .then(() => refreshFromSupabase())
        .then(() => {
          if (r.convertedFromDraftId) setEditingInvoiceId(null);
          setDuplicateTemplate(null);
          if (!cfg.demo) {
            scheduleWebhookSync();
          }
          setHighlight(inv.id);
          notify(
            "ok",
            !cfg.demo
              ? "Dispatched to n8n workflow"
              : r.convertedFromDraftId
                ? `${r.convertedFromDraftId} converted to ${inv.id}`
                : `${inv.id} saved to Supabase`,
            !cfg.demo ? "n8n will insert the final row into your shared Supabase database." : r.detail || r.message,
          );
          window.setTimeout(() => setTab("ledger"), 1200);
          window.setTimeout(() => setHighlight(null), 7000);
        })
        .catch((err) => notifyDbError("Could not save invoice", err));
    } else {
      notify("err", r.message, r.detail);
    }
  };

  const addClient = (c: Omit<Client, "id">) => {
    const id = `cli_${String(clients.length + 1).padStart(3, "0")}_${Math.random().toString(36).slice(2, 6)}`;
    const next: Client = {
      ...c,
      id,
      name: c.name.trim().slice(0, 120) || "Client",
      company: c.company.trim().slice(0, 120) || "—",
      email: c.email.trim().slice(0, 160) || "—",
      phone: c.phone.trim().slice(0, 60),
      address: c.address.trim().slice(0, 240),
      tax_rate: Math.min(100, Math.max(0, Number(c.tax_rate) || 0)),
    };
    setClients((prev) => [...prev, next]);
    const writePromise = createClientRow(uid, next)
      .then(() => refreshFromSupabase())
      .then(() => notify("ok", `${next.name} saved`, "Saved to Supabase clients table."))
      .catch((err) => {
        setClients((prev) => prev.filter((x) => x.id !== id));
        notify("err", "Could not save client", formatErr(err));
      })
      .finally(() => {
        pendingClientWrites.current.delete(id);
      });
    pendingClientWrites.current.set(id, writePromise);
    return next;
  };

  const updateClient = (c: Client) => {
    void updateClientRow(uid, c)
      .then(() => refreshFromSupabase())
      .then(() => notify("ok", `${c.name} updated`))
      .catch((err) => notify("err", "Could not update client", formatErr(err)));
  };

  const deleteClient = (id: string) => {
    void deleteClientRow(uid, id)
      .then(() => refreshFromSupabase())
      .then(() => notify("ok", "Client deleted"))
      .catch((err) => notify("err", "Could not delete client", formatErr(err)));
  };

  const addPreset = (p: Omit<Preset, "id">) => {
    const next: Preset = { ...p, id: `svc_${Date.now()}` };
    void createPresetRow(uid, next)
      .then(() => refreshFromSupabase())
      .then(() => notify("ok", `${next.name} added to rate card`))
      .catch((err) => notify("err", "Could not add preset", formatErr(err)));
  };

  const updatePreset = (p: Preset) => {
    void updatePresetRow(uid, p)
      .then(() => refreshFromSupabase())
      .catch((err) => notify("err", "Could not update preset", formatErr(err)));
  };

  const deletePreset = (id: string) => {
    void deletePresetRow(uid, id)
      .then(() => refreshFromSupabase())
      .then(() => notify("ok", "Service preset deleted"))
      .catch((err) => notify("err", "Could not delete preset", formatErr(err)));
  };

  /* --------------------------------------------------------------- render */

  const editingInvoice = editingInvoiceId
    ? invoices.find((i) => i.id === editingInvoiceId) ?? null
    : duplicateTemplate;

  const openBuilder = () => {
    setEditingInvoiceId(null);
    setDuplicateTemplate(null);
    setTab("builder");
  };

  const rawDisplayName = (user.user_metadata?.display_name as string | undefined)?.trim();
  const studioName = rawDisplayName && rawDisplayName !== "Studio" ? rawDisplayName : "Ravi";

  const liveBreakdown = breakdown ? invoices.find((i) => i.id === breakdown.id) ?? breakdown : null;

  return (
    <div className="min-h-screen overflow-x-hidden bg-paper text-ink">
      <div className="dot-grid pointer-events-none fixed inset-0 z-0" aria-hidden />

      {/* ------------------------------------------------------- left rail */}
      <nav className="fixed bottom-0 left-0 top-0 z-40 hidden w-[76px] flex-col items-center border-r border-hair bg-white md:flex">
        <div className="mt-5 flex h-11 w-11 items-center justify-center rounded-lg bg-ink" aria-hidden>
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

        <div className="mt-auto flex flex-col items-center gap-3 pb-5">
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
            title="Workspace & Webhook settings"
            aria-label="Workspace & Webhook settings"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-hair text-mute transition hover:border-ink hover:text-ink"
          >
            <Settings2 size={18} />
          </button>
          <button
            onClick={() => void signOutUser()}
            title={`Sign out (${user.email ?? "account"})`}
            aria-label="Sign out"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-hair text-mute transition hover:border-overdue hover:text-overdue"
          >
            <LogOut size={17} />
          </button>
        </div>
      </nav>

      {/* ------------------------------------------------------------ main */}
      <main className="relative z-10 min-h-screen md:pl-[76px]">
        {/* Timecode ruler bar */}
        <div
          aria-hidden
          className="relative hidden h-7 w-full grid-cols-9 border-b border-hair bg-white/95 backdrop-blur-sm sm:grid"
        >
          {[
            "00:00:00:00",
            "00:01:00:00",
            "00:02:00:00",
            "00:03:00:00",
            "00:04:00:00",
            "00:05:00:00",
            "00:06:00:00",
            "00:07:00:00",
            "00:08:00:00",
          ].map((tc, i) => (
            <div
              key={tc}
              className={`flex items-center px-3 font-mono text-[9.5px] tracking-wider text-mute/75 ${
                i < 8 ? "border-r border-hair/80" : ""
              }`}
            >
              {tc}
            </div>
          ))}
          <div className="pointer-events-none absolute inset-y-0 left-[30.5%] flex flex-col items-center">
            <span className="h-0 w-0 border-x-[4px] border-t-[5px] border-x-transparent border-t-overdue" />
            <span className="w-[1.5px] flex-1 bg-overdue" />
          </div>
        </div>

        <div className="mx-auto max-w-[1460px] px-3.5 py-5 pb-28 sm:px-6 md:px-8 md:py-6 md:pb-10">
          <AnimatePresence mode="wait">
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            >
              {tab === "ledger" && (
                <Ledger
                  invoices={invoices}
                  clients={clients}
                  note={note}
                  studioName={studioName}
                  onSaveNote={handleSaveNote}
                  highlight={highlight}
                  onNew={openBuilder}
                  onMarkPaid={markPaid}
                  onBreakdown={setBreakdown}
                  onDownloadPdf={handleDownloadPdf}
                  onExportClientsCsv={handleExportClientsCsv}
                  onResend={(i) => void resend(i)}
                  onEditInvoice={handleEditInvoice}
                  onConvertDraft={(d) => void handleConvertDraft(d)}
                  onDeleteInvoice={(inv) => setDeleteTarget(inv)}
                  onClearAllData={() => setClearAllOpen(true)}
                />
              )}
              {tab === "builder" && (
                <Builder
                  clients={clients}
                  presets={presets}
                  invoices={invoices}
                  cfg={cfg}
                  defaultStyle={defaultStyle}
                  defaultSender={defaultSender}
                  editingInvoice={editingInvoice}
                  onSaveDefaultStyle={handleSaveDefaultStyle}
                  onSaveDefaultSender={handleSaveDefaultSender}
                  onSelectDraft={(d) => {
                    setDuplicateTemplate(null);
                    setEditingInvoiceId(d?.id ?? null);
                  }}
                  onSaveDraft={handleSaveDraft}
                  onUpdateInvoice={handleUpdateInvoice}
                  onDeleteDraft={handleDeleteDraft}
                  onRequestDeleteInvoice={(inv) => setDeleteTarget(inv)}
                  onAddClient={addClient}
                  onResult={handleBuilderResult}
                  onDownloadDraftPdf={handleDownloadPdf}
                  onOpenSettings={() => {
                    setUrlError(null);
                    setSettingsOpen(true);
                  }}
                  onCancel={() => {
                    setEditingInvoiceId(null);
                    setDuplicateTemplate(null);
                    setTab("ledger");
                  }}
                />
              )}
              {tab === "clients" && (
                <ClientsTab
                  clients={clients}
                  presets={presets}
                  onAddClient={addClient}
                  onUpdateClient={updateClient}
                  onDeleteClient={deleteClient}
                  onAddPreset={addPreset}
                  onUpdatePreset={updatePreset}
                  onDeletePreset={deletePreset}
                  onExportCsv={handleExportClientsCsv}
                  onExportExcel={handleExportClientsExcel}
                />
              )}
            </motion.div>
          </AnimatePresence>

          <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-hair pt-5 pb-4">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-mute">
              <span className="font-mono font-bold text-ink">CUT/ROOM</span>
              <span>·</span>
              <span>Powered by Aivora AI</span>
              <span className="hidden sm:inline">·</span>
              <span className="hidden sm:inline">{user.email}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openLegal("privacy")}
                className="inline-flex items-center gap-1.5 rounded-md border border-hair bg-white px-3 py-1.5 text-[11.5px] font-bold text-ink transition hover:border-ink"
              >
                <ShieldCheck size={13} /> Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => openLegal("terms")}
                className="inline-flex items-center gap-1.5 rounded-md border border-hair bg-white px-3 py-1.5 text-[11.5px] font-bold text-ink transition hover:border-ink"
              >
                <FileText size={13} /> Terms of Service
              </button>
            </div>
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
        <button
          onClick={() => void signOutUser()}
          aria-label="Sign out"
          className="relative flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-bold text-mute"
        >
          <LogOut size={18} />
          <span>Sign out</span>
        </button>
      </nav>

      {/* -------------------------------------------------------- breakdown */}
      <Modal
        open={Boolean(liveBreakdown)}
        onClose={() => setBreakdown(null)}
        kicker={liveBreakdown ? `${liveBreakdown.currency} · ${liveBreakdown.due_days === 0 ? "due on receipt" : `Net ${liveBreakdown.due_days}`}` : ""}
        title={liveBreakdown ? `${liveBreakdown.status === "draft" ? "Draft" : "Invoice"} ${liveBreakdown.id}` : ""}
        width="max-w-xl"
      >
        {liveBreakdown && (
          <Breakdown
            inv={
              liveBreakdown.status === "paid"
                ? {
                    ...liveBreakdown,
                    style: paidPreviewStyles[liveBreakdown.id] ?? liveBreakdown.style,
                    sender: paidPreviewSenders[liveBreakdown.id] ?? liveBreakdown.sender,
                  }
                : liveBreakdown
            }
            client={clients.find((c) => c.id === liveBreakdown.client_id)}
            defaultStyle={defaultStyle}
            defaultSender={defaultSender}
            onUpdateStyle={(nextStyle) => handleUpdateInvoiceStyle(liveBreakdown.id, nextStyle)}
            onUpdateSender={(nextSender) => handleUpdateInvoiceSender(liveBreakdown.id, nextSender)}
            onSaveDefaultStyle={handleSaveDefaultStyle}
            onSaveDefaultSender={handleSaveDefaultSender}
            onDownloadPdf={() => handleDownloadPdf(liveBreakdown)}
            onResend={() => void resend(liveBreakdown)}
            onEditInvoice={() => handleEditInvoice(liveBreakdown)}
            onDuplicate={() => handleDuplicateInvoice(liveBreakdown)}
            onConvertDraft={() => void handleConvertDraft(liveBreakdown)}
            onDeleteInvoice={() => {
              setBreakdown(null);
              setDeleteTarget(liveBreakdown);
            }}
            onMarkPaid={(id) => {
              markPaid(id);
              setBreakdown(null);
            }}
          />
        )}
      </Modal>

      {/* --------------------------------------------------------- settings */}
      <Modal
        open={settingsOpen}
        onClose={() => {
          setWebhookTestResult(null);
          setSettingsOpen(false);
        }}
        kicker="Outbound automation"
        title="Webhook Settings"
      >
        <div className="space-y-4">
          <label className="block">
            <Label hint="n8n Production or Test URL">Webhook URL</Label>
            <input
              className={`${inputCls} font-mono text-[13px]`}
              placeholder="http://localhost:5678/webhook/v1/invoice/create"
              value={cfg.url}
              onChange={(e) => {
                const nextUrl = e.target.value;
                setUrlError(null);
                setWebhookTestResult(null);
                const autoLive = nextUrl.trim() !== "" && validateWebhookUrl(nextUrl).valid;
                setCfg({
                  ...cfg,
                  url: nextUrl,
                  demo: nextUrl.trim() === "" ? true : autoLive ? false : cfg.demo,
                });
              }}
            />
            {urlError ? (
              <p className="mt-1.5 text-[12px] text-overdue">{urlError}</p>
            ) : (
              <p className="mt-1.5 text-[11.5px] text-mute">
                Supports n8n Cloud (<span className="font-mono">https://…/webhook/v1/invoice/create</span>) and local self-hosted n8n (<span className="font-mono">http://localhost:5678/webhook-test/v1/invoice/create</span>).
              </p>
            )}
          </label>
          <label className="block">
            <Label hint="x-api-key · session only">Webhook token (optional)</Label>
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
            onClick={() => {
              const nextDemo = !cfg.demo;
              if (!nextDemo) {
                const check = validateWebhookUrl(cfg.url);
                if (!check.valid) {
                  setUrlError(check.reason ?? "Enter a valid webhook URL before turning off Demo mode.");
                  return;
                }
              }
              setUrlError(null);
              setCfg({ ...cfg, demo: nextDemo });
            }}
            className="flex w-full items-center justify-between rounded-lg border border-hair bg-paper/70 px-4 py-3 text-left transition hover:border-ink"
          >
            <span>
              <span className="block text-[13px] font-bold">
                {cfg.demo ? "Demo webhook mode (ON)" : "Live n8n webhook (ACTIVE)"}
              </span>
              <span className="block text-[12px] text-mute">
                {cfg.demo
                  ? "Invoices save directly to Supabase without calling n8n."
                  : "Invoices POST directly to your n8n webhook URL above."}
              </span>
            </span>
            <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${cfg.demo ? "bg-ink" : "bg-paid"}`}>
              <motion.span layout transition={{ type: "spring", stiffness: 500, damping: 34 }} className={`absolute top-1 h-4 w-4 rounded-full bg-white ${cfg.demo ? "left-6" : "left-1"}`} />
            </span>
          </button>

          {webhookTestResult && (
            <div
              role="status"
              className={`rounded-lg border px-3.5 py-2.5 text-[12px] ${
                webhookTestResult.ok
                  ? "border-paid/30 bg-paidsoft text-paid"
                  : "border-overdue/30 bg-overduesoft text-overdue"
              }`}
            >
              <p className="font-bold">{webhookTestResult.title}</p>
              {webhookTestResult.detail && (
                <p className="mt-1 break-words font-mono text-[11px] opacity-90">{webhookTestResult.detail}</p>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={testingWebhook || !cfg.url.trim()}
              onClick={async () => {
                const check = validateWebhookUrl(cfg.url);
                if (!check.valid) {
                  setUrlError(check.reason ?? "Invalid webhook URL");
                  return;
                }
                setUrlError(null);
                setTestingWebhook(true);
                setWebhookTestResult(null);
                try {
                  const res = await sendWebhookTestPing(cfg.url, cfg.api_key);
                  setWebhookTestResult({ ok: res.ok, title: res.message, detail: res.detail });
                } finally {
                  setTestingWebhook(false);
                }
              }}
              className="rounded-md border border-ink px-3.5 py-2.5 text-[13px] font-bold text-ink transition hover:bg-paper disabled:opacity-40"
            >
              {testingWebhook ? "Testing…" : "Test Webhook"}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!cfg.demo || cfg.url.trim() !== "") {
                  const check = validateWebhookUrl(cfg.url);
                  if (!check.valid) {
                    setUrlError(check.reason ?? "Invalid webhook URL");
                    return;
                  }
                }
                setWebhookTestResult(null);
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
                setWebhookTestResult(null);
                setCfg(DEFAULT_WEBHOOK);
              }}
              className="rounded-md border border-hair px-4 py-2.5 text-[13px] font-bold text-mute"
            >
              Reset
            </button>
          </div>

          <div className="border-t border-hair pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-overdue/25 bg-overduesoft/50 px-4 py-3">
              <div>
                <p className="text-[12.5px] font-bold text-overdue">Clear Workspace Data</p>
                <p className="text-[11.5px] text-mute">Remove all invoices, clients, presets, and notes cleanly.</p>
              </div>
              <button
                type="button"
                onClick={() => setClearAllOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-overdue bg-white px-3 py-1.5 text-[12px] font-bold text-overdue transition hover:bg-overdue hover:text-white"
              >
                <Trash2 size={13} /> Clear All Data
              </button>
            </div>
          </div>
        </div>
      </Modal>

      {/* --------------------------------------------- delete invoice confirm */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deletingInvoice) setDeleteTarget(null);
        }}
        kicker="Confirm deletion"
        title={deleteTarget ? `Delete ${deleteTarget.id}?` : ""}
        width="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-[13.5px] leading-relaxed text-ink/80">
              This will permanently remove <strong className="font-mono text-ink">{deleteTarget.id}</strong> (
              {money(totalsOf(deleteTarget).total, deleteTarget.currency)}, status: {deleteTarget.status}) from your
              workspace. This action cannot be undone.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={deletingInvoice}
                onClick={() => void confirmDeleteInvoice()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-overdue px-4 py-2.5 text-[13px] font-bold text-white transition hover:opacity-90 disabled:opacity-50"
              >
                <Trash2 size={14} />
                {deletingInvoice ? "Deleting…" : "Delete Permanently"}
              </button>
              <button
                type="button"
                disabled={deletingInvoice}
                onClick={() => setDeleteTarget(null)}
                className="rounded-md border border-hair px-4 py-2.5 text-[13px] font-bold text-ink transition hover:border-ink disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* --------------------------------------------- clear all data confirm */}
      <Modal
        open={clearAllOpen}
        onClose={() => {
          if (!clearingAll) setClearAllOpen(false);
        }}
        kicker="Reset workspace"
        title="Clear All Data?"
        width="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-[13.5px] leading-relaxed text-ink/80">
            This will permanently delete all invoices, drafts, saved clients, service presets, and notes so you can start
            with a completely clean workspace. Your sign-in account remains active.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={clearingAll}
              onClick={() => void confirmClearAllData()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-overdue px-4 py-2.5 text-[13px] font-bold text-white transition hover:opacity-90 disabled:opacity-50"
            >
              <Trash2 size={14} />
              {clearingAll ? "Clearing Data…" : "Yes, Clear All Data"}
            </button>
            <button
              type="button"
              disabled={clearingAll}
              onClick={() => setClearAllOpen(false)}
              className="rounded-md border border-hair px-4 py-2.5 text-[13px] font-bold text-ink transition hover:border-ink disabled:opacity-50"
            >
              Cancel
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
            className="fixed right-4 top-4 z-[60] w-[min(360px,calc(100vw-2rem))] overflow-hidden rounded-lg border border-hair bg-white shadow-lift"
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
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-bold leading-tight">{toast.title}</p>
                {toast.body && <p className="mt-1 break-words font-mono text-[11px] leading-snug text-mute">{toast.body}</p>}
                {toast.copySql && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(toast.copySql!);
                      notify("ok", "SQL fix copied", "Paste and run in Supabase SQL Editor, then retry.");
                    }}
                    className="mt-2 rounded bg-ink px-2.5 py-1 font-mono text-[11px] font-bold text-white transition hover:bg-black"
                  >
                    Copy SQL Fix
                  </button>
                )}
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
  defaultSender,
  onUpdateStyle,
  onUpdateSender,
  onSaveDefaultStyle,
  onSaveDefaultSender,
  onDownloadPdf,
  onResend,
  onEditInvoice,
  onDuplicate,
  onConvertDraft,
  onDeleteInvoice,
  onMarkPaid,
}: {
  inv: Invoice;
  client?: Client;
  defaultStyle: InvoiceStyle;
  defaultSender: SenderDetails;
  onUpdateStyle: (updater: InvoiceStyle | ((prev: InvoiceStyle) => InvoiceStyle)) => void;
  onUpdateSender: (updater: SenderDetails | ((prev: SenderDetails) => SenderDetails)) => void;
  onSaveDefaultStyle: (style: InvoiceStyle) => void;
  onSaveDefaultSender: (sender: SenderDetails) => void;
  onDownloadPdf: () => void;
  onResend: () => void;
  onEditInvoice: () => void;
  onDuplicate: () => void;
  onConvertDraft: () => void;
  onDeleteInvoice: () => void;
  onMarkPaid: (id: string) => void;
}) {
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [senderEditOpen, setSenderEditOpen] = useState(false);
  const style = normalizeInvoiceStyle(inv.style ?? defaultStyle);
  const sender = normalizeSenderDetails(inv.sender ?? defaultSender);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <StatusPill status={inv.status} />
        <span className="font-mono text-[11px] text-mute">{inv.currency}</span>
      </div>

      <InvoiceDocumentPreview
        invoiceId={inv.id}
        currency={inv.currency}
        taxRate={inv.tax_rate}
        discount={inv.discount}
        issueDate={inv.created_at}
        dueDate={inv.due_date}
        projectContext={inv.project_context}
        client={client}
        billingEmail={inv.billing_email}
        billingPhone={inv.billing_phone}
        billingAddress={inv.billing_address}
        items={inv.line_items}
        style={style}
        sender={sender}
      />

      {/* Inline user & bank details customizer */}
      <div className="rounded-lg border border-hair bg-paper/50 p-3">
        <button
          type="button"
          onClick={() => setSenderEditOpen((v) => !v)}
          aria-expanded={senderEditOpen}
          className="flex w-full items-center justify-between gap-2 text-left text-[12.5px] font-bold text-ink"
        >
          <span className="inline-flex items-center gap-2">
            <Landmark size={14} />
            Customize Your Details &amp; Bank Info
          </span>
          <ChevronDown size={15} className={`text-mute transition ${senderEditOpen ? "rotate-180" : ""}`} />
        </button>
        {senderEditOpen && (
          <div className="mt-3 border-t border-hair pt-3">
            <SenderDetailsEditor
              sender={sender}
              onChange={onUpdateSender}
              onSaveDefault={onSaveDefaultSender}
              compact
            />
          </div>
        )}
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
            onClick={onEditInvoice}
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
            onClick={onDeleteInvoice}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-hair px-3.5 py-2.5 text-[13px] font-bold text-overdue transition hover:border-overdue"
          >
            <Trash2 size={15} /> Delete
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onDownloadPdf}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-md bg-ink px-4 py-2.5 text-[13px] font-bold text-white transition hover:bg-black"
          >
            <FileDown size={15} /> Download PDF
          </button>
          <button
            type="button"
            disabled={inv.status === "paid"}
            onClick={onEditInvoice}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-hair px-3.5 py-2.5 text-[13px] font-bold text-ink transition hover:border-ink disabled:opacity-40"
          >
            <FilePenLine size={15} /> Update
          </button>
          <button
            type="button"
            onClick={onDuplicate}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-hair px-3.5 py-2.5 text-[13px] font-bold text-ink transition hover:border-ink"
          >
            <Copy size={15} /> Duplicate
          </button>
          <button
            type="button"
            onClick={onResend}
            className="rounded-md border border-hair px-3.5 py-2.5 text-[13px] font-bold text-ink transition hover:border-ink"
          >
            Resend
          </button>
          <button
            type="button"
            onClick={() => onMarkPaid(inv.id)}
            disabled={inv.status === "paid"}
            className="rounded-md border border-hair px-3.5 py-2.5 text-[13px] font-bold text-mute transition hover:text-ink disabled:opacity-40"
          >
            Mark paid
          </button>
          <button
            type="button"
            onClick={onDeleteInvoice}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-hair px-3.5 py-2.5 text-[13px] font-bold text-overdue transition hover:border-overdue"
          >
            <Trash2 size={15} /> Delete
          </button>
        </div>
      )}
    </div>
  );
}
