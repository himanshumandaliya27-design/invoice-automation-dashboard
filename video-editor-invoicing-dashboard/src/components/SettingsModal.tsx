import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FolderOpen,
  Landmark,
  Link2,
  Loader2,
  RefreshCw,
  Save,
  Trash2,
  Unlink,
} from "lucide-react";
import {
  BackendApiError,
  backendApi,
  type GoogleConnectionStatus,
  type NumberingMode,
  type StudioSettings,
  type TemplateMode,
} from "../lib/backendApi";
import type { Currency } from "../lib/data";
import { Label, Micro, Modal, inputCls } from "./ui";

interface Props {
  open: boolean;
  onClose: () => void;
  onSettingsSaved: (settings: StudioSettings) => void;
  onGoogleStatusChange: (status: GoogleConnectionStatus) => void;
  onNotify: (tone: "ok" | "err", title: string, body?: string) => void;
  onOpenClearAll: () => void;
}

const TEMPLATE_MODES: { key: TemplateMode; label: string; hint: string }[] = [
  { key: "bank_proforma", label: "Bank Proforma", hint: "Full bank header" },
  { key: "minimalist", label: "Minimalist", hint: "Clean editorial" },
  { key: "blank", label: "Blank", hint: "No bank block" },
];

function formatApiError(err: unknown, fallback: string): string {
  if (err instanceof BackendApiError) {
    if (err.isUnauthorized) {
      return `401 Unauthorized: ${err.message || "Your session expired. Please sign in again."}`;
    }
    return `${err.status}: ${err.message || fallback}`;
  }
  return err instanceof Error ? err.message : fallback;
}

export default function SettingsModal({
  open,
  onClose,
  onSettingsSaved,
  onGoogleStatusChange,
  onNotify,
  onOpenClearAll,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [googleStatus, setGoogleStatus] = useState<GoogleConnectionStatus | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [folderIdDraft, setFolderIdDraft] = useState("");
  const [savingFolder, setSavingFolder] = useState(false);

  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [tagline, setTagline] = useState("");
  const [paymentInstructions, setPaymentInstructions] = useState("");

  const [templateMode, setTemplateMode] = useState<TemplateMode>("bank_proforma");
  const [showBankDetails, setShowBankDetails] = useState(true);

  const [bankHolder, setBankHolder] = useState("");
  const [bankAccount, setBankAccount] = useState("");
  const [bankIfsc, setBankIfsc] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankBranch, setBankBranch] = useState("");

  const [invoicePrefix, setInvoicePrefix] = useState("INV");
  const [numberingMode, setNumberingMode] = useState<NumberingMode>("indian_fy");
  const [defaultCurrency, setDefaultCurrency] = useState<Currency>("INR");
  const [defaultDocType, setDefaultDocType] = useState("Proforma Invoice");
  const [approvalThreshold, setApprovalThreshold] = useState("");
  const [dunningEnabled, setDunningEnabled] = useState(true);

  const fetchGoogleStatus = useCallback(async () => {
    setGoogleLoading(true);
    setGoogleError(null);
    try {
      const statusRes = await backendApi.getGoogleStatus();
      setGoogleStatus(statusRes);
      setFolderIdDraft(statusRes.gdriveFolderId || "");
      onGoogleStatusChange(statusRes);
    } catch (err) {
      setGoogleError(formatApiError(err, "Could not check Google Gmail & Drive connection."));
    } finally {
      setGoogleLoading(false);
    }
  }, [onGoogleStatusChange]);

  const fetchStudioSettings = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const settingsRes = await backendApi.getSettings();
      const s = settingsRes.settings;
      setDisplayName(s.display_name || "");
      setEmail(s.email || "");
      setAddress(s.address || "");
      setTagline(s.tagline || "");
      setPaymentInstructions(s.payment_instructions || s.note || "");

      const rawMode = s.invoice_style?.template_mode;
      setTemplateMode(
        rawMode === "minimalist" || rawMode === "blank" || rawMode === "bank_proforma"
          ? rawMode
          : "bank_proforma",
      );
      setShowBankDetails(s.invoice_style?.show_bank_details !== false);

      setBankHolder(s.bank_account_holder || "");
      setBankAccount(s.bank_account_number || "");
      setBankIfsc(s.bank_ifsc_code || "");
      setBankName(s.bank_name || "");
      setBankBranch(s.bank_branch || "");

      setInvoicePrefix(s.invoice_prefix || "INV");
      setNumberingMode(s.numbering_mode === "calendar_year" ? "calendar_year" : "indian_fy");
      const cur = (s.default_currency || "INR").toUpperCase();
      setDefaultCurrency(
        cur === "USD" || cur === "EUR" || cur === "GBP" ? cur : "INR",
      );
      setDefaultDocType(s.default_document_type || "Proforma Invoice");
      setApprovalThreshold(
        s.approval_threshold !== null && s.approval_threshold !== undefined
          ? String(s.approval_threshold)
          : "",
      );
      setDunningEnabled(s.dunning_enabled !== false);
    } catch (err) {
      setLoadError(formatApiError(err, "Could not load settings from server."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void fetchGoogleStatus();
    void fetchStudioSettings();
  }, [open, fetchGoogleStatus, fetchStudioSettings]);

  const handleConnectGoogle = async () => {
    setGoogleBusy(true);
    setGoogleError(null);
    try {
      const { authUrl } = await backendApi.connectGoogle();
      window.location.href = authUrl;
    } catch (err) {
      const msg = formatApiError(err, "Could not start Google connection.");
      setGoogleError(msg);
      onNotify("err", "Google Connect Failed", msg);
      setGoogleBusy(false);
    }
  };

  const handleSaveFolder = async () => {
    const trimmed = folderIdDraft.trim();
    if (!trimmed) {
      onNotify("err", "Folder ID required", "Paste a valid Google Drive folder ID.");
      return;
    }
    setSavingFolder(true);
    try {
      const updated = await backendApi.updateGoogleFolder(trimmed);
      setGoogleStatus(updated);
      onGoogleStatusChange(updated);
      onNotify("ok", "Drive folder updated", `Archiving invoices to ${updated.gdriveFolderId}.`);
    } catch (err) {
      const msg = formatApiError(err, "Could not update Drive folder.");
      onNotify("err", "Folder update failed", msg);
    } finally {
      setSavingFolder(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    setGoogleBusy(true);
    setGoogleError(null);
    try {
      await backendApi.disconnectGoogle();
      const empty: GoogleConnectionStatus = {
        connected: false,
        googleEmail: null,
        gdriveFolderId: null,
        gdriveFolderName: null,
        connectedAt: null,
      };
      setGoogleStatus(empty);
      setFolderIdDraft("");
      onGoogleStatusChange(empty);
      onNotify("ok", "Google disconnected", "Reconnect anytime to send invoices and archive PDFs.");
    } catch (err) {
      const msg = formatApiError(err, "Could not disconnect Google account.");
      setGoogleError(msg);
      onNotify("err", "Disconnect failed", msg);
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleSaveSettings = async () => {
    setSaving(true);
    try {
      const parsedThreshold =
        approvalThreshold.trim() === "" ? null : Math.max(0, Number(approvalThreshold) || 0);
      const res = await backendApi.updateSettings({
        display_name: displayName.trim() || "Studio",
        email: email.trim(),
        address: address.trim() || null,
        tagline: tagline.trim() || null,
        payment_instructions: paymentInstructions.trim() || null,
        bank_account_holder: bankHolder.trim() || null,
        bank_account_number: bankAccount.trim() || null,
        bank_ifsc_code: bankIfsc.trim().toUpperCase() || null,
        bank_name: bankName.trim() || null,
        bank_branch: bankBranch.trim() || null,
        invoice_prefix: invoicePrefix.trim().toUpperCase() || "INV",
        numbering_mode: numberingMode,
        default_currency: defaultCurrency,
        default_document_type: defaultDocType.trim() || "Proforma Invoice",
        approval_threshold: parsedThreshold,
        dunning_enabled: dunningEnabled,
        invoice_style: {
          template_mode: templateMode,
          show_bank_details: templateMode === "blank" ? false : showBankDetails,
        },
      });
      onSettingsSaved(res.settings);
      onGoogleStatusChange(res.googleConnection);
      setGoogleStatus(res.googleConnection);
      onNotify("ok", "Settings saved", "Synced across your studio workspace.");
      onClose();
    } catch (err) {
      const msg = formatApiError(err, "Could not save settings.");
      onNotify("err", "Save failed", msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      kicker="Multi-client workspace"
      title="Studio & Automation Settings"
      width="max-w-2xl"
    >
      <div className="space-y-5">
        {/* -------------------------------------------- Google Gmail & Drive (ALWAYS VISIBLE AT TOP) */}
        <section
          aria-label="Google Gmail and Drive integration"
          className="rounded-xl border border-ink/15 bg-paper/80 p-4 shadow-sheet"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <Micro className="text-ink">Google Gmail &amp; Drive</Micro>
              <p className="mt-1 text-[12.5px] text-mute">
                Connect your Google account to email PDF invoices from Gmail and archive copies to Google Drive.
              </p>
            </div>
            {googleLoading ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[11.5px] font-bold text-mute border border-hair">
                <Loader2 size={12} className="animate-spin" /> Checking…
              </span>
            ) : googleError ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-overduesoft px-3 py-1 text-[11.5px] font-bold text-overdue">
                <AlertCircle size={13} /> Status Error
              </span>
            ) : googleStatus?.connected ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-paidsoft px-3 py-1 text-[11.5px] font-bold text-paid">
                <CheckCircle2 size={13} /> Connected
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-pendingsoft px-3 py-1 text-[11.5px] font-bold text-pending">
                Not Connected
              </span>
            )}
          </div>

          {googleLoading ? (
            <div className="mt-3.5 flex items-center gap-2 border-t border-hair pt-3.5 text-[12.5px] text-mute">
              <Loader2 size={14} className="animate-spin" />
              Checking Gmail &amp; Drive connection status…
            </div>
          ) : googleError ? (
            <div className="mt-3.5 space-y-2.5 border-t border-hair pt-3.5">
              <div className="rounded-lg border border-overdue/30 bg-overduesoft px-3.5 py-2.5 text-[12px] text-overdue">
                <p className="font-bold">Could not load Google connection status</p>
                <p className="mt-0.5 break-words font-mono text-[11px]">{googleError}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void fetchGoogleStatus()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-ink bg-white px-3.5 py-2 text-[12.5px] font-bold text-ink transition hover:bg-ink hover:text-white"
                >
                  <RefreshCw size={13} /> Retry
                </button>
                <button
                  type="button"
                  disabled={googleBusy}
                  onClick={() => void handleConnectGoogle()}
                  className="inline-flex items-center gap-2 rounded-md bg-ink px-4 py-2 text-[12.5px] font-bold text-white transition hover:bg-black disabled:opacity-50"
                >
                  {googleBusy ? <Loader2 size={13} className="animate-spin" /> : <Link2 size={13} />}
                  Connect Gmail &amp; Drive
                </button>
              </div>
            </div>
          ) : googleStatus?.connected ? (
            <div className="mt-3.5 space-y-3 border-t border-hair pt-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[12.5px]">
                  <span className="text-mute">Connected account: </span>
                  <span className="font-mono font-bold text-ink">{googleStatus.googleEmail}</span>
                </div>
                <button
                  type="button"
                  disabled={googleBusy}
                  onClick={() => void handleDisconnectGoogle()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-hair bg-white px-3 py-1.5 text-[12px] font-bold text-overdue transition hover:border-overdue disabled:opacity-50"
                >
                  <Unlink size={13} /> {googleBusy ? "Disconnecting…" : "Disconnect"}
                </button>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <label className="block flex-1">
                  <Label hint={googleStatus.gdriveFolderName || "Client Invoices"}>
                    Google Drive Folder ID
                  </Label>
                  <input
                    className={`${inputCls} font-mono text-[12.5px]`}
                    value={folderIdDraft}
                    onChange={(e) => setFolderIdDraft(e.target.value)}
                    placeholder="Auto-created Client Invoices folder ID"
                  />
                </label>
                <button
                  type="button"
                  disabled={savingFolder || !folderIdDraft.trim()}
                  onClick={() => void handleSaveFolder()}
                  className="inline-flex h-[42px] items-center justify-center gap-1.5 rounded-md border border-ink bg-white px-3.5 text-[12px] font-bold text-ink transition hover:bg-ink hover:text-white disabled:opacity-40"
                >
                  <FolderOpen size={14} /> {savingFolder ? "Saving…" : "Save Folder"}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-3.5 border-t border-hair pt-3.5">
              <button
                type="button"
                disabled={googleBusy}
                onClick={() => void handleConnectGoogle()}
                className="inline-flex items-center gap-2 rounded-md bg-ink px-4 py-2.5 text-[13px] font-bold text-white transition hover:bg-black disabled:opacity-50"
              >
                {googleBusy ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
                Connect Gmail &amp; Drive
              </button>
            </div>
          )}
        </section>

        {loading && (
          <div className="flex items-center gap-2 rounded-lg border border-hair bg-paper px-4 py-3 text-[12.5px] text-mute">
            <Loader2 size={15} className="animate-spin" />
            Loading workspace settings…
          </div>
        )}

        {loadError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-overdue/30 bg-overduesoft px-4 py-3 text-[12.5px] text-overdue">
            <div className="min-w-0 flex-1">
              <p className="font-bold">Could not load settings</p>
              <p className="mt-0.5 break-words font-mono text-[11px]">{loadError}</p>
            </div>
            <button
              type="button"
              onClick={() => void fetchStudioSettings()}
              className="inline-flex items-center gap-1.5 rounded-md border border-overdue bg-white px-3 py-1.5 text-[12px] font-bold text-overdue transition hover:bg-overdue hover:text-white"
            >
              <RefreshCw size={12} /> Retry
            </button>
          </div>
        )}

        {/* -------------------------------------------- Bank / Blank Selector */}
        <section className="space-y-3 rounded-xl border border-hair bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <Micro>Invoice Template Mode</Micro>
              <p className="mt-0.5 text-[12px] text-mute">
                Choose whether generated PDFs include your bank header block or stay minimal.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {TEMPLATE_MODES.map((m) => {
              const active = templateMode === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => {
                    setTemplateMode(m.key);
                    setShowBankDetails(m.key !== "blank");
                  }}
                  className={`rounded-lg border px-3 py-2.5 text-left transition ${
                    active
                      ? "border-ink bg-ink text-white"
                      : "border-hair bg-paper/60 text-ink hover:border-ink"
                  }`}
                >
                  <span className="block text-[12.5px] font-bold">{m.label}</span>
                  <span className={`block text-[11px] ${active ? "text-white/75" : "text-mute"}`}>
                    {m.hint}
                  </span>
                </button>
              );
            })}
          </div>

          {templateMode !== "blank" && (
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-hair bg-paper/50 px-3.5 py-2.5">
              <span className="text-[12.5px] font-bold text-ink">
                Show bank details on PDF
              </span>
              <input
                type="checkbox"
                checked={showBankDetails}
                onChange={(e) => setShowBankDetails(e.target.checked)}
                className="h-4 w-4 accent-ink"
              />
            </label>
          )}
        </section>

        {/* ----------------------------------------- Studio Profile & Bank */}
        <section className="space-y-3">
          <div className="flex items-center gap-1.5">
            <Landmark size={13} className="text-mute" />
            <Micro>Studio Profile &amp; Bank Details</Micro>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <Label>Studio / Display Name</Label>
              <input
                className={inputCls}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Ravi Rathod"
              />
            </label>
            <label className="block">
              <Label>Alert &amp; Billing Email</Label>
              <input
                type="email"
                className={inputCls}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@studio.com"
              />
            </label>
            <label className="block sm:col-span-2">
              <Label>Studio Address</Label>
              <input
                className={inputCls}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="City, State - Postal Code, Country"
              />
            </label>
            <label className="block">
              <Label>Tagline</Label>
              <input
                className={inputCls}
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="Editorial · Color Grade · Sound Design"
              />
            </label>
            <label className="block">
              <Label>Document Title</Label>
              <input
                className={inputCls}
                value={defaultDocType}
                onChange={(e) => setDefaultDocType(e.target.value)}
                placeholder="Proforma Invoice"
              />
            </label>
            <label className="block">
              <Label>A/c Holder Name</Label>
              <input
                className={inputCls}
                value={bankHolder}
                onChange={(e) => setBankHolder(e.target.value)}
                placeholder="Full name on account"
              />
            </label>
            <label className="block">
              <Label>A/c Number</Label>
              <input
                className={`${inputCls} font-mono`}
                value={bankAccount}
                onChange={(e) => setBankAccount(e.target.value)}
                placeholder="Bank account number"
              />
            </label>
            <label className="block">
              <Label>IFSC Code</Label>
              <input
                className={`${inputCls} font-mono uppercase`}
                value={bankIfsc}
                onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                placeholder="BARB0DBPUNA"
              />
            </label>
            <label className="block">
              <Label>Bank Name</Label>
              <input
                className={inputCls}
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. Bank of Baroda"
              />
            </label>
            <label className="block sm:col-span-2">
              <Label>Bank Branch</Label>
              <input
                className={inputCls}
                value={bankBranch}
                onChange={(e) => setBankBranch(e.target.value)}
                placeholder="Branch name & city"
              />
            </label>
            <label className="block sm:col-span-2">
              <Label>Payment Instructions / Footer Note</Label>
              <input
                className={inputCls}
                value={paymentInstructions}
                onChange={(e) => setPaymentInstructions(e.target.value)}
                placeholder="Optional note shown at bottom of PDF invoices"
              />
            </label>
          </div>
        </section>

        {/* --------------------------------------- Numbering & Automation */}
        <section className="grid gap-3 border-t border-hair pt-4 sm:grid-cols-2">
          <label className="block">
            <Label>Invoice Prefix</Label>
            <input
              className={`${inputCls} font-mono uppercase`}
              value={invoicePrefix}
              onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
              placeholder="INV"
            />
          </label>
          <label className="block">
            <Label>Numbering Mode</Label>
            <select
              className={inputCls}
              value={numberingMode}
              onChange={(e) =>
                setNumberingMode(e.target.value === "calendar_year" ? "calendar_year" : "indian_fy")
              }
            >
              <option value="indian_fy">Indian FY (INV/26-27/0001)</option>
              <option value="calendar_year">Calendar Year (INV-2026-0001)</option>
            </select>
          </label>
          <label className="block">
            <Label>Default Currency</Label>
            <select
              className={inputCls}
              value={defaultCurrency}
              onChange={(e) => setDefaultCurrency(e.target.value as Currency)}
            >
              <option value="INR">INR (₹)</option>
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
            </select>
          </label>
          <label className="block">
            <Label hint="Blank = ₹50k / $1k auto">Approval Threshold</Label>
            <input
              type="number"
              min="0"
              className={`${inputCls} font-mono`}
              value={approvalThreshold}
              onChange={(e) => setApprovalThreshold(e.target.value)}
              placeholder="Auto (₹50,000 INR / $1,000 USD)"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-hair bg-paper/50 px-3.5 py-2.5 sm:col-span-2">
            <span>
              <span className="block text-[12.5px] font-bold text-ink">
                Daily Overdue Dunning Reminders
              </span>
              <span className="block text-[11px] text-mute">
                Automated Day 1, Day 7 (with PDF), and Day 14 escalation at 09:00 IST.
              </span>
            </span>
            <input
              type="checkbox"
              checked={dunningEnabled}
              onChange={(e) => setDunningEnabled(e.target.checked)}
              className="h-4 w-4 accent-ink"
            />
          </label>
        </section>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            disabled={saving || loading}
            onClick={() => void handleSaveSettings()}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-md bg-ink px-4 py-2.5 text-[13px] font-bold text-white transition hover:bg-black disabled:opacity-50"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {saving ? "Saving…" : "Save Settings"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-hair px-4 py-2.5 text-[13px] font-bold text-mute transition hover:border-ink hover:text-ink"
          >
            Close
          </button>
        </div>

        <div className="border-t border-hair pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-overdue/25 bg-overduesoft/50 px-4 py-3">
            <div>
              <p className="text-[12.5px] font-bold text-overdue">Clear Workspace Data</p>
              <p className="text-[11.5px] text-mute">
                Remove all invoices, clients, presets, and notes cleanly.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenClearAll}
              className="inline-flex items-center gap-1.5 rounded-md border border-overdue bg-white px-3 py-1.5 text-[12px] font-bold text-overdue transition hover:bg-overdue hover:text-white"
            >
              <Trash2 size={13} /> Clear All Data
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
