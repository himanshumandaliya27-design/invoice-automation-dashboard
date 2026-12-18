import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { Check, Download, FileSpreadsheet, Mail, MapPin, Pencil, Phone, Plus, Trash2, X } from "lucide-react";
import { money, type Client, type Currency, type Preset } from "../lib/data";
import { Label, Micro, inputCls } from "./ui";

interface Props {
  clients: Client[];
  presets: Preset[];
  onAddClient: (c: Omit<Client, "id">) => void;
  onUpdateClient: (c: Client) => void;
  onDeleteClient: (id: string) => void;
  onAddPreset: (p: Omit<Preset, "id">) => void;
  onUpdatePreset: (p: Preset) => void;
  onDeletePreset: (id: string) => void;
  onExportCsv: () => void;
  onExportExcel: () => void;
}

const CURRENCIES: Currency[] = ["INR", "USD", "EUR", "GBP"];

export default function Clients({
  clients,
  presets,
  onAddClient,
  onUpdateClient,
  onDeleteClient,
  onAddPreset,
  onUpdatePreset,
  onDeletePreset,
  onExportCsv,
  onExportExcel,
}: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Client | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [addingClient, setAddingClient] = useState(false);
  const [draft, setDraft] = useState({
    name: "",
    email: "",
    phone: "",
    address: "",
    company: "",
    currency: "INR" as Currency,
    tax_rate: 0,
  });
  const [newPreset, setNewPreset] = useState({ name: "", unit_price: 500 });
  const [addingPreset, setAddingPreset] = useState(false);

  const startEdit = (c: Client) => {
    setConfirmDeleteId(null);
    setEditing(c.id);
    setEditDraft({ ...c });
  };

  const commitEdit = () => {
    if (editDraft && editDraft.name.trim()) {
      onUpdateClient({
        ...editDraft,
        name: editDraft.name.trim(),
        company: editDraft.company.trim() || "—",
        email: editDraft.email.trim() || "—",
        phone: editDraft.phone.trim() || "—",
        address: editDraft.address.trim() || "—",
      });
    }
    setEditing(null);
    setEditDraft(null);
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Micro>Rate card &amp; address book</Micro>
          <h2 className="mt-1.5 text-[clamp(1.5rem,3vw,2.1rem)] font-extrabold leading-none tracking-[-0.035em]">
            Clients &amp; Service Presets
          </h2>
          <p className="mt-2 max-w-lg text-sm text-mute">
            Manage client contact details, billing defaults, tax rates, and reusable service presets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-hair bg-white px-3 py-2 text-[12px] font-bold text-ink transition hover:border-ink"
          >
            <Download size={14} /> Export CSV
          </button>
          <button
            type="button"
            onClick={onExportExcel}
            className="inline-flex items-center gap-1.5 rounded-md border border-hair bg-white px-3 py-2 text-[12px] font-bold text-ink transition hover:border-ink"
          >
            <FileSpreadsheet size={14} /> Export Excel
          </button>
          <span className="rounded-md border border-hair bg-white px-3 py-2 font-mono text-[11.5px] text-mute">
            {clients.length} clients · {presets.length} presets
          </span>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* -------------------------------------------------------- clients */}
        <section className="overflow-hidden rounded-xl border border-hair bg-white shadow-sheet">
          <div className="flex items-center justify-between border-b-2 border-ink px-4 py-3.5 sm:px-5">
            <Micro>Saved clients</Micro>
            <button
              onClick={() => setAddingClient((v) => !v)}
              className="flex items-center gap-1.5 rounded-full bg-ink px-3.5 py-1.5 text-[12px] font-bold text-white transition hover:bg-black"
            >
              {addingClient ? <X size={13} /> : <Plus size={13} />} {addingClient ? "Cancel" : "Add client"}
            </button>
          </div>

          <AnimatePresence initial={false}>
            {addingClient && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden border-b border-hair bg-paper/70"
              >
                <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
                  <label className="block">
                    <Label>Contact name</Label>
                    <input className={inputCls} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Client full name" />
                  </label>
                  <label className="block">
                    <Label>Company</Label>
                    <input className={inputCls} value={draft.company} onChange={(e) => setDraft({ ...draft, company: e.target.value })} placeholder="Company or studio name" />
                  </label>
                  <label className="block">
                    <Label>Email-ID</Label>
                    <input className={inputCls} type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} placeholder="client@company.com" />
                  </label>
                  <label className="block">
                    <Label>Mobile Number</Label>
                    <input className={inputCls} type="tel" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} placeholder="+91 98765 43210" />
                  </label>
                  <label className="block sm:col-span-2">
                    <Label>Address</Label>
                    <input className={inputCls} value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} placeholder="Street address, suite, city, postal code" />
                  </label>
                  <div className="grid grid-cols-2 gap-3 sm:col-span-2">
                    <label className="block">
                      <Label>Currency</Label>
                      <select className={inputCls} value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value as Currency })}>
                        {CURRENCIES.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <Label hint="%">Tax</Label>
                      <input className={`${inputCls} font-mono`} type="number" min={0} max={100} value={draft.tax_rate} onChange={(e) => setDraft({ ...draft, tax_rate: Number(e.target.value) })} />
                    </label>
                  </div>
                  <button
                    onClick={() => {
                      if (!draft.name.trim()) return;
                      onAddClient({
                        name: draft.name.trim(),
                        email: draft.email.trim() || "—",
                        phone: draft.phone.trim() || "—",
                        address: draft.address.trim() || "—",
                        company: draft.company.trim() || "—",
                        currency: draft.currency,
                        tax_rate: draft.tax_rate,
                      });
                      setDraft({ name: "", email: "", phone: "", address: "", company: "", currency: "INR", tax_rate: 0 });
                      setAddingClient(false);
                    }}
                    className="rounded-md bg-ink px-4 py-2.5 text-[13px] font-bold text-white sm:col-span-2"
                  >
                    Save client
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <ul>
            {clients.map((c, i) => {
              const isEditing = editing === c.id;
              const confirmingDelete = confirmDeleteId === c.id;
              return (
                <motion.li
                  key={c.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(i * 0.04, 0.3) }}
                  className="group border-b border-hair px-4 py-4 transition-colors last:border-b-0 hover:bg-paper/60 sm:px-5"
                >
                  {isEditing && editDraft ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block">
                        <Label>Name</Label>
                        <input className={inputCls} value={editDraft.name} onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })} />
                      </label>
                      <label className="block">
                        <Label>Company</Label>
                        <input className={inputCls} value={editDraft.company} onChange={(e) => setEditDraft({ ...editDraft, company: e.target.value })} />
                      </label>
                      <label className="block">
                        <Label>Email-ID</Label>
                        <input className={inputCls} value={editDraft.email} onChange={(e) => setEditDraft({ ...editDraft, email: e.target.value })} />
                      </label>
                      <label className="block">
                        <Label>Mobile Number</Label>
                        <input className={inputCls} value={editDraft.phone ?? ""} onChange={(e) => setEditDraft({ ...editDraft, phone: e.target.value })} />
                      </label>
                      <label className="block sm:col-span-2">
                        <Label>Address</Label>
                        <input className={inputCls} value={editDraft.address ?? ""} onChange={(e) => setEditDraft({ ...editDraft, address: e.target.value })} />
                      </label>
                      <div className="grid grid-cols-2 gap-3 sm:col-span-2">
                        <label className="block">
                          <Label>Currency</Label>
                          <select className={inputCls} value={editDraft.currency} onChange={(e) => setEditDraft({ ...editDraft, currency: e.target.value as Currency })}>
                            {CURRENCIES.map((cur) => (
                              <option key={cur}>{cur}</option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <Label hint="%">Tax</Label>
                          <input className={`${inputCls} font-mono`} type="number" min={0} max={100} value={editDraft.tax_rate} onChange={(e) => setEditDraft({ ...editDraft, tax_rate: Number(e.target.value) })} />
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-2 sm:col-span-2">
                        <button
                          type="button"
                          onClick={commitEdit}
                          disabled={!editDraft.name.trim()}
                          className="flex items-center gap-1.5 rounded-md bg-ink px-3.5 py-2 text-[12.5px] font-bold text-white disabled:opacity-40"
                        >
                          <Check size={14} /> Update Client
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(null);
                            setEditDraft(null);
                          }}
                          className="rounded-md border border-hair px-3.5 py-2 text-[12.5px] font-bold text-mute transition hover:text-ink"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteClient(c.id);
                            setEditing(null);
                            setEditDraft(null);
                          }}
                          className="ml-auto flex items-center gap-1.5 rounded-md border border-hair px-3.5 py-2 text-[12.5px] font-bold text-overdue transition hover:border-overdue"
                        >
                          <Trash2 size={14} /> Delete
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-3 sm:gap-4">
                      <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-[13px] font-extrabold text-white">
                        {c.name.charAt(0)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-[14px] font-bold leading-snug">{c.name}</p>
                            <p className="text-[12.5px] text-mute">{c.company}</p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="shrink-0 rounded-md bg-paper px-2 py-1 font-mono text-[11px] text-mute">
                              {c.currency} · tax {c.tax_rate}%
                            </span>
                            <button
                              type="button"
                              onClick={() => startEdit(c)}
                              aria-label={`Update ${c.name}`}
                              className="inline-flex items-center gap-1 rounded-md border border-hair bg-white px-2.5 py-1.5 text-[11.5px] font-bold text-ink transition hover:border-ink"
                            >
                              <Pencil size={12} /> Update
                            </button>
                            {confirmingDelete ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteClient(c.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md bg-overdue px-2.5 py-1.5 text-[11.5px] font-bold text-white transition hover:opacity-90"
                                >
                                  Confirm Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded-md border border-hair bg-white px-2 py-1.5 text-[11.5px] font-bold text-mute hover:text-ink"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(c.id)}
                                aria-label={`Delete ${c.name}`}
                                className="inline-flex items-center gap-1 rounded-md border border-hair bg-white px-2.5 py-1.5 text-[11.5px] font-bold text-overdue transition hover:border-overdue"
                              >
                                <Trash2 size={12} /> Delete
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="mt-2.5 grid gap-1 text-[12px] text-mute sm:grid-cols-2">
                          <p className="flex items-center gap-1.5 truncate font-mono text-[11.5px]">
                            <Mail size={12} className="shrink-0 text-mute/80" />
                            <span className="truncate">{c.email}</span>
                          </p>
                          <p className="flex items-center gap-1.5 font-mono text-[11.5px]">
                            <Phone size={12} className="shrink-0 text-mute/80" />
                            <span>{c.phone || "—"}</span>
                          </p>
                          <p className="flex items-start gap-1.5 text-[11.5px] sm:col-span-2">
                            <MapPin size={12} className="mt-0.5 shrink-0 text-mute/80" />
                            <span>{c.address || "—"}</span>
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </motion.li>
              );
            })}
          </ul>

          {clients.length === 0 && (
            <p className="px-5 py-10 text-center text-[13px] text-mute">No clients yet — add one to start invoicing.</p>
          )}
        </section>

        {/* -------------------------------------------------------- presets */}
        <section className="h-fit overflow-hidden rounded-xl border border-hair bg-white shadow-sheet">
          <div className="flex items-center justify-between border-b-2 border-ink px-4 py-3.5 sm:px-5">
            <Micro>Service menu &amp; prices</Micro>
            <span className="font-mono text-[10px] text-mute">INR base</span>
          </div>

          <ul>
            {presets.map((p, i) => (
              <PresetRow
                key={p.id}
                preset={p}
                index={i}
                onUpdate={onUpdatePreset}
                onDelete={onDeletePreset}
              />
            ))}
          </ul>

          {presets.length === 0 && (
            <p className="px-5 py-8 text-center text-[13px] text-mute">
              No service presets yet — add your editing rates below.
            </p>
          )}

          <div className="border-t border-hair bg-paper/70 p-4">
            <AnimatePresence initial={false} mode="wait">
              {addingPreset ? (
                <motion.div key="form" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                  <div className="grid gap-2 sm:grid-cols-[1fr_110px]">
                    <input className={inputCls} placeholder="Service name" value={newPreset.name} onChange={(e) => setNewPreset({ ...newPreset, name: e.target.value })} />
                    <div className="flex items-center gap-1 rounded-md border border-hair bg-white px-3">
                      <span className="font-mono text-[12px] text-mute">₹</span>
                      <input type="number" value={newPreset.unit_price} onChange={(e) => setNewPreset({ ...newPreset, unit_price: Number(e.target.value) })} className="w-full bg-transparent py-2.5 font-mono text-sm font-bold tabular focus:outline-none" />
                    </div>
                  </div>
                  <div className="mt-2 flex gap-2">
                    <button
                      onClick={() => {
                        if (!newPreset.name.trim()) return;
                        onAddPreset({ name: newPreset.name.trim(), unit_price: newPreset.unit_price });
                        setNewPreset({ name: "", unit_price: 500 });
                        setAddingPreset(false);
                      }}
                      className="flex-1 rounded-md bg-ink px-4 py-2.5 text-[13px] font-bold text-white"
                    >
                      Add to menu
                    </button>
                    <button onClick={() => setAddingPreset(false)} className="rounded-md border border-hair px-4 py-2.5 text-[13px] font-bold text-mute">
                      Cancel
                    </button>
                  </div>
                </motion.div>
              ) : (
                <motion.button
                  key="btn"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setAddingPreset(true)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-hair py-2.5 text-[13px] font-bold text-mute transition hover:border-ink hover:text-ink"
                >
                  <Plus size={14} /> Add service preset
                </motion.button>
              )}
            </AnimatePresence>
            <p className="mt-3 font-mono text-[10.5px] text-mute">
              Menu total {money(presets.reduce((s, p) => s + p.unit_price, 0), "INR")}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}

function PresetRow({
  preset,
  index,
  onUpdate,
  onDelete,
}: {
  preset: Preset;
  index: number;
  onUpdate: (p: Preset) => void;
  onDelete: (id: string) => void;
}) {
  const [name, setName] = useState(preset.name);
  const [price, setPrice] = useState(preset.unit_price);

  const commit = () => {
    const cleanName = name.trim() || preset.name;
    const cleanPrice = Math.max(0, Number(price) || 0);
    if (cleanName !== preset.name || cleanPrice !== preset.unit_price) {
      onUpdate({ ...preset, name: cleanName, unit_price: cleanPrice });
    }
  };

  return (
    <motion.li
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.04, 0.3) }}
      className="group flex items-center gap-2 border-b border-hair px-4 py-3.5 last:border-b-0 hover:bg-paper/60 sm:gap-3 sm:px-5"
    >
      <span className="font-mono text-[10px] text-mute/70">{String(index + 1).padStart(2, "0")}</span>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={commit}
        className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1.5 text-[13.5px] font-semibold transition hover:border-hair focus:border-ink focus:bg-white focus:outline-none"
      />
      <div className="flex shrink-0 items-center gap-1 rounded-md border border-hair bg-paper/70 px-2 py-1.5">
        <span className="font-mono text-[11px] text-mute">₹</span>
        <input
          type="number"
          value={price}
          onChange={(e) => setPrice(Number(e.target.value))}
          onBlur={commit}
          className="w-14 sm:w-16 bg-transparent text-right font-mono text-[13px] font-bold tabular focus:outline-none"
        />
      </div>
      <button
        onClick={() => onDelete(preset.id)}
        aria-label={`Delete ${preset.name}`}
        className="rounded-md p-2 text-mute transition hover:text-overdue sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
      >
        <Trash2 size={14} />
      </button>
    </motion.li>
  );
}
