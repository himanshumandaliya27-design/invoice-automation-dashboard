import type { User } from "@supabase/supabase-js";
import {
  DEFAULT_INVOICE_STYLE,
  DEFAULT_SENDER_DETAILS,
  hasCustomSenderData,
  normalizeSenderDetails,
  type Client,
  type Invoice,
  type InvoiceStyle,
  type Preset,
  type SenderDetails,
  type Status,
} from "./data";
import { supabase } from "./supabase";
import {
  buildInvoiceRowForDb,
  buildInvoiceUpdateForDb,
  clampCurrency,
  isSchemaSetupError,
  isStatusCheckViolation,
  mapClientRowToUi,
  mapInvoiceRowToUi,
  mapPresetRowToUi,
  sanitizeDocId,
  sanitizeSenderForDb,
  sanitizeStyleForDb,
  statusCandidatesForDb,
  type DbInvoiceRow,
} from "./supabaseMappers";

export interface WorkspaceData {
  note: string;
  invoiceStyle: InvoiceStyle;
  senderProfile: SenderDetails;
  clients: Client[];
  presets: Preset[];
  invoices: Invoice[];
}

export interface SchemaStatus {
  ready: boolean;
  issues: string[];
}

function formatSupabaseError(err: unknown, context: string): Error {
  if (err && typeof err === "object" && "message" in err) {
    const e = err as { message?: string; code?: string; hint?: string };
    const parts = [e.message, e.code ? `[${e.code}]` : "", e.hint].filter(Boolean);
    return new Error(`${context}: ${parts.join(" ")}`);
  }
  return new Error(`${context}: ${String(err)}`);
}

/* ----------------------------------------------------------- schema check */

export async function checkSupabaseSchema(): Promise<SchemaStatus> {
  const checks = [
    {
      table: "invoices",
      cols: "invoice_number,owner_id,client_phone,client_address,due_days,paid_at,turnaround_days,style,sender_profile",
    },
    { table: "clients", cols: "id,owner_id,name,email,phone,address,company,currency,tax_rate" },
    { table: "presets", cols: "id,owner_id,name,unit_price" },
    { table: "studio_settings", cols: "owner_id,note,invoice_style,user_profile" },
  ];

  const issues: string[] = [];
  for (const c of checks) {
    const { error } = await supabase.from(c.table).select(c.cols).limit(1);
    if (error) {
      if (isSchemaSetupError(error)) {
        issues.push(`${c.table}: ${error.message}`);
      } else {
        throw formatSupabaseError(error, `Checking ${c.table}`);
      }
    }
  }

  return { ready: issues.length === 0, issues };
}

/* -------------------------------------------------------------- bootstrap */

export async function ensureStudioSettings(
  user: User,
): Promise<{ note: string; invoiceStyle: InvoiceStyle; senderProfile: SenderDetails }> {
  const { data, error } = await supabase
    .from("studio_settings")
    .select("note,invoice_style,display_name,email,user_profile")
    .eq("owner_id", user.id)
    .maybeSingle();

  if (error) throw formatSupabaseError(error, "Loading studio settings");

  const ownerId = user.id;
  const displayName = String(user.user_metadata?.display_name || "Ravi").trim().slice(0, 120);
  const email = (user.email || "").trim().slice(0, 160);
  const seededSender = normalizeSenderDetails({
    ...DEFAULT_SENDER_DETAILS,
    name: displayName === "Studio" ? "" : displayName,
    email,
    accountHolderName: displayName === "Studio" ? "" : displayName,
  });

  if (!data) {
    const { error: insertErr } = await supabase.from("studio_settings").insert({
      owner_id: ownerId,
      display_name: displayName,
      email,
      note: "",
      invoice_style: sanitizeStyleForDb(DEFAULT_INVOICE_STYLE),
      user_profile: seededSender,
    });
    if (insertErr) throw formatSupabaseError(insertErr, "Initializing studio settings");
    return {
      note: "",
      invoiceStyle: sanitizeStyleForDb(DEFAULT_INVOICE_STYLE),
      senderProfile: seededSender,
    };
  }

  const storedProfile = (data.user_profile ?? null) as Partial<SenderDetails> | null;
  const senderProfile = hasCustomSenderData(storedProfile)
    ? normalizeSenderDetails(storedProfile)
    : normalizeSenderDetails({
        ...DEFAULT_SENDER_DETAILS,
        name: typeof data.display_name === "string" && data.display_name.trim() && data.display_name !== "Studio"
          ? data.display_name
          : seededSender.name,
        email: typeof data.email === "string" && data.email.trim() ? data.email : email,
      });

  return {
    note: typeof data.note === "string" ? data.note : "",
    invoiceStyle: sanitizeStyleForDb(data.invoice_style as Partial<InvoiceStyle> | undefined),
    senderProfile,
  };
}

export async function fetchAllStudioData(user: User): Promise<WorkspaceData> {
  const settings = await ensureStudioSettings(user);

  const [clientsRes, presetsRes, invoicesRes] = await Promise.all([
    supabase.from("clients").select("*").eq("owner_id", user.id).order("name", { ascending: true }).limit(200),
    supabase.from("presets").select("*").eq("owner_id", user.id).order("name", { ascending: true }).limit(200),
    supabase
      .from("invoices")
      .select("*")
      .eq("owner_id", user.id)
      .order("created_at", { ascending: false })
      .limit(250),
  ]);

  if (clientsRes.error) throw formatSupabaseError(clientsRes.error, "Loading clients");
  if (presetsRes.error) throw formatSupabaseError(presetsRes.error, "Loading presets");
  if (invoicesRes.error) throw formatSupabaseError(invoicesRes.error, "Loading invoices");

  return {
    note: settings.note,
    invoiceStyle: settings.invoiceStyle,
    senderProfile: settings.senderProfile,
    clients: (clientsRes.data ?? []).map((r) => mapClientRowToUi(r as Record<string, unknown>)),
    presets: (presetsRes.data ?? []).map((r) => mapPresetRowToUi(r as Record<string, unknown>)),
    invoices: (invoicesRes.data ?? []).map((r) => mapInvoiceRowToUi(r as DbInvoiceRow)),
  };
}

export function subscribeStudioRealtime(uid: string, onChange: () => void): () => void {
  const channel = supabase
    .channel(`cutroom-live-${uid}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "invoices", filter: `owner_id=eq.${uid}` }, () => onChange())
    .on("postgres_changes", { event: "*", schema: "public", table: "clients", filter: `owner_id=eq.${uid}` }, () => onChange())
    .on("postgres_changes", { event: "*", schema: "public", table: "presets", filter: `owner_id=eq.${uid}` }, () => onChange())
    .on("postgres_changes", { event: "*", schema: "public", table: "studio_settings", filter: `owner_id=eq.${uid}` }, () => onChange())
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

/* -------------------------------------------------------- studio settings */

export async function saveWorkspaceNote(uid: string, note: string): Promise<void> {
  const { error } = await supabase
    .from("studio_settings")
    .update({
      note: note.slice(0, 4000),
      updated_at: new Date().toISOString(),
    })
    .eq("owner_id", uid);
  if (error) throw formatSupabaseError(error, "Saving note");
}

export async function saveWorkspaceDefaultStyle(uid: string, style: InvoiceStyle): Promise<void> {
  const { error } = await supabase
    .from("studio_settings")
    .update({
      invoice_style: sanitizeStyleForDb(style),
      updated_at: new Date().toISOString(),
    })
    .eq("owner_id", uid);
  if (error) throw formatSupabaseError(error, "Saving default invoice style");
}

export async function saveWorkspaceSenderProfile(uid: string, sender: SenderDetails): Promise<void> {
  const clean = sanitizeSenderForDb(sender);
  const patch: Record<string, unknown> = {
    user_profile: clean,
    updated_at: new Date().toISOString(),
  };
  if (clean.name) patch.display_name = clean.name;
  if (clean.email) patch.email = clean.email;

  const { error } = await supabase
    .from("studio_settings")
    .update(patch)
    .eq("owner_id", uid);
  if (error) throw formatSupabaseError(error, "Saving default user & bank details");
}

/* ---------------------------------------------------------------- clients */

export async function createClientRow(uid: string, client: Client): Promise<void> {
  const id = sanitizeDocId(client.id, "cli");
  const { error } = await supabase.from("clients").insert({
    id,
    owner_id: uid,
    name: client.name.trim().slice(0, 120) || "Client",
    email: client.email.trim().slice(0, 160) || "—",
    phone: client.phone.trim().slice(0, 60),
    address: client.address.trim().slice(0, 240),
    company: client.company.trim().slice(0, 120) || "—",
    currency: clampCurrency(client.currency),
    tax_rate: Math.min(100, Math.max(0, Number(client.tax_rate) || 0)),
    updated_at: new Date().toISOString(),
  });
  if (error) throw formatSupabaseError(error, "Creating client");
}

export async function updateClientRow(uid: string, client: Client): Promise<void> {
  const id = sanitizeDocId(client.id, "cli");
  const { error } = await supabase
    .from("clients")
    .update({
      name: client.name.trim().slice(0, 120) || "Client",
      email: client.email.trim().slice(0, 160) || "—",
      phone: client.phone.trim().slice(0, 60),
      address: client.address.trim().slice(0, 240),
      company: client.company.trim().slice(0, 120) || "—",
      currency: clampCurrency(client.currency),
      tax_rate: Math.min(100, Math.max(0, Number(client.tax_rate) || 0)),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("owner_id", uid);
  if (error) throw formatSupabaseError(error, "Updating client");
}

export async function deleteClientRow(uid: string, clientId: string): Promise<void> {
  const id = sanitizeDocId(clientId, "cli");
  const { error } = await supabase.from("clients").delete().eq("id", id).eq("owner_id", uid);
  if (error) throw formatSupabaseError(error, "Deleting client");
}

/* ---------------------------------------------------------------- presets */

export async function createPresetRow(uid: string, preset: Preset): Promise<void> {
  const id = sanitizeDocId(preset.id, "svc");
  const { error } = await supabase.from("presets").insert({
    id,
    owner_id: uid,
    name: preset.name.trim().slice(0, 120) || "Service",
    unit_price: Math.min(10_000_000, Math.max(0, Number(preset.unit_price) || 0)),
    updated_at: new Date().toISOString(),
  });
  if (error) throw formatSupabaseError(error, "Creating preset");
}

export async function updatePresetRow(uid: string, preset: Preset): Promise<void> {
  const id = sanitizeDocId(preset.id, "svc");
  const { error } = await supabase
    .from("presets")
    .update({
      name: preset.name.trim().slice(0, 120) || "Service",
      unit_price: Math.min(10_000_000, Math.max(0, Number(preset.unit_price) || 0)),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("owner_id", uid);
  if (error) throw formatSupabaseError(error, "Updating preset");
}

export async function deletePresetRow(uid: string, presetId: string): Promise<void> {
  const id = sanitizeDocId(presetId, "svc");
  const { error } = await supabase.from("presets").delete().eq("id", id).eq("owner_id", uid);
  if (error) throw formatSupabaseError(error, "Deleting preset");
}

/* --------------------------------------------------------------- invoices */

export const STATUS_CONSTRAINT_FIX_SQL = `alter table public.invoices drop constraint if exists invoices_status_check;
alter table public.invoices
  add constraint invoices_status_check
  check (lower(status) in ('draft', 'pending approval', 'pending', 'sent', 'paid', 'overdue', 'rejected'));`;

export const DELETE_POLICY_FIX_SQL = `drop policy if exists "invoices_delete_own_drafts" on public.invoices;
drop policy if exists "invoices_delete_own_or_n8n" on public.invoices;
create policy "invoices_delete_own_or_n8n" on public.invoices
  for delete to authenticated
  using (owner_id = auth.uid() or owner_id is null);`;

async function runWithStatusFallback(
  status: Status,
  context: string,
  exec: (dbStatus: string) => Promise<{ error: unknown }>,
): Promise<void> {
  const candidates = statusCandidatesForDb(status);
  let lastErr: unknown = null;
  for (const candidate of candidates) {
    const { error } = await exec(candidate);
    if (!error) return;
    lastErr = error;
    if (!isStatusCheckViolation(error)) {
      throw formatSupabaseError(error, context);
    }
  }
  if (isStatusCheckViolation(lastErr)) {
    throw new Error(
      `${context}: Your Supabase table's invoices_status_check constraint blocks '${status}'. Run the updated SQL fix in Supabase SQL Editor to allow Drafts & all statuses.`,
    );
  }
  throw formatSupabaseError(lastErr, context);
}

export async function createInvoiceRow(uid: string, invoice: Invoice, client?: Client): Promise<void> {
  const baseRow = buildInvoiceRowForDb(uid, invoice, client);
  await runWithStatusFallback(invoice.status, "Creating invoice", async (dbStatus) =>
    supabase.from("invoices").insert({ ...baseRow, status: dbStatus }),
  );
}

export async function updateDraftRow(uid: string, draft: Invoice, client?: Client): Promise<void> {
  const id = sanitizeDocId(draft.id, "DRF");
  const patch = buildInvoiceUpdateForDb(uid, { ...draft, status: "draft" }, client);
  await runWithStatusFallback("draft", "Updating draft", async (dbStatus) =>
    supabase
      .from("invoices")
      .update({ ...patch, status: dbStatus })
      .eq("invoice_number", id)
      .eq("owner_id", uid),
  );
}

export async function updateInvoiceRow(uid: string, invoice: Invoice, client?: Client): Promise<void> {
  const id = sanitizeDocId(invoice.id, "INV");
  const patch = buildInvoiceUpdateForDb(uid, invoice, client);
  await runWithStatusFallback(invoice.status, "Updating invoice", async (dbStatus) =>
    supabase
      .from("invoices")
      .update({ ...patch, status: dbStatus })
      .eq("invoice_number", id),
  );
}

export async function deleteDraftRow(uid: string, draftId: string): Promise<void> {
  const id = sanitizeDocId(draftId, "DRF");
  const { error } = await supabase
    .from("invoices")
    .delete()
    .eq("invoice_number", id)
    .eq("owner_id", uid);
  if (error) throw formatSupabaseError(error, "Deleting draft");
}

export async function deleteInvoiceRow(invoiceNumber: string): Promise<void> {
  const id = sanitizeDocId(invoiceNumber, "INV");
  const { error, count } = await supabase
    .from("invoices")
    .delete({ count: "exact" })
    .eq("invoice_number", id);
  if (error) throw formatSupabaseError(error, "Deleting invoice");
  if (count === 0) {
    throw new Error(
      `Deleting invoice: Supabase RLS blocked deleting '${id}' (invoices_delete_own_or_n8n). Run the SQL fix in Supabase SQL Editor to enable deleting any invoice.`,
    );
  }
}

export async function clearAllStudioData(uid: string): Promise<void> {
  const invCountRes = await supabase
    .from("invoices")
    .select("invoice_number", { count: "exact", head: true })
    .eq("owner_id", uid);
  if (invCountRes.error) throw formatSupabaseError(invCountRes.error, "Checking invoices");

  const totalInvoices = invCountRes.count ?? 0;
  if (totalInvoices > 0) {
    const { error: invErr, count: deletedInvCount } = await supabase
      .from("invoices")
      .delete({ count: "exact" })
      .eq("owner_id", uid)
      .neq("invoice_number", "");
    if (invErr) throw formatSupabaseError(invErr, "Clearing invoices");
    if ((deletedInvCount ?? 0) < totalInvoices) {
      throw new Error(
        "Clearing invoices: Supabase RLS blocked deleting finalized invoices (invoices_delete_own_or_n8n). Run the SQL fix in Supabase SQL Editor, then retry Clear All Data.",
      );
    }
  }

  const [cliRes, preRes, noteRes] = await Promise.all([
    supabase.from("clients").delete().eq("owner_id", uid),
    supabase.from("presets").delete().eq("owner_id", uid),
    supabase
      .from("studio_settings")
      .update({ note: "", updated_at: new Date().toISOString() })
      .eq("owner_id", uid),
  ]);
  if (cliRes.error) throw formatSupabaseError(cliRes.error, "Clearing clients");
  if (preRes.error) throw formatSupabaseError(preRes.error, "Clearing presets");
  if (noteRes.error) throw formatSupabaseError(noteRes.error, "Clearing workspace notes");
}

export async function convertDraftToFinalRow(
  uid: string,
  draftId: string,
  finalInvoice: Invoice,
  client?: Client,
): Promise<void> {
  await createInvoiceRow(uid, finalInvoice, client);

  const cleanDraftId = sanitizeDocId(draftId, "DRF");
  const { error: delErr } = await supabase
    .from("invoices")
    .delete()
    .eq("invoice_number", cleanDraftId)
    .eq("owner_id", uid);
  if (delErr) throw formatSupabaseError(delErr, "Removing converted draft");
}

export async function markInvoicePaidRow(
  invoiceNumber: string,
  paidAt: string,
  turnaroundDays: number,
): Promise<void> {
  const id = sanitizeDocId(invoiceNumber, "INV");
  await runWithStatusFallback("paid", "Marking invoice paid", async (dbStatus) =>
    supabase
      .from("invoices")
      .update({
        status: dbStatus,
        paid_at: paidAt.slice(0, 40),
        turnaround_days: Math.min(3650, Math.max(0, Math.round(turnaroundDays))),
        updated_at: new Date().toISOString(),
      })
      .eq("invoice_number", id),
  );
}

export async function updateInvoiceStyleRow(invoiceNumber: string, style: InvoiceStyle): Promise<void> {
  const id = sanitizeDocId(invoiceNumber, "INV");
  const { error } = await supabase
    .from("invoices")
    .update({
      style: sanitizeStyleForDb(style),
      updated_at: new Date().toISOString(),
    })
    .eq("invoice_number", id);
  if (error) throw formatSupabaseError(error, "Updating invoice appearance");
}

export async function updateInvoiceSenderRow(invoiceNumber: string, sender: SenderDetails): Promise<void> {
  const id = sanitizeDocId(invoiceNumber, "INV");
  const { error } = await supabase
    .from("invoices")
    .update({
      sender_profile: sanitizeSenderForDb(sender),
      updated_at: new Date().toISOString(),
    })
    .eq("invoice_number", id);
  if (error) throw formatSupabaseError(error, "Updating invoice user & bank details");
}
