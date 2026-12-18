import { useState } from "react";
import { Check, Landmark, Save } from "lucide-react";
import { type SenderDetails } from "../lib/data";
import { Label, Micro, inputCls } from "./ui";

interface Props {
  sender: SenderDetails;
  onChange: (updater: SenderDetails | ((prev: SenderDetails) => SenderDetails)) => void;
  onSaveDefault?: (sender: SenderDetails) => void;
  compact?: boolean;
}

export default function SenderDetailsEditor({ sender, onChange, onSaveDefault, compact = false }: Props) {
  const [savedFlag, setSavedFlag] = useState(false);

  const patch = (partial: Partial<SenderDetails>) => onChange((prev) => ({ ...prev, ...partial }));

  const handleSaveDefault = () => {
    if (!onSaveDefault) return;
    onSaveDefault(sender);
    setSavedFlag(true);
    window.setTimeout(() => setSavedFlag(false), 1800);
  };

  return (
    <div className={compact ? "space-y-3.5" : "space-y-4"}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <Label>Invoice Heading Title</Label>
          <input
            aria-label="Invoice Heading Title"
            className={inputCls}
            value={sender.invoiceTitle}
            onChange={(e) => patch({ invoiceTitle: e.target.value })}
            placeholder="Proforma Invoice"
          />
        </label>
        <label className="block">
          <Label>Your Name</Label>
          <input
            aria-label="Your Name"
            className={inputCls}
            value={sender.name}
            onChange={(e) => patch({ name: e.target.value })}
            placeholder="e.g. Ravi Rathod"
          />
        </label>
        <label className="block">
          <Label>Your Email</Label>
          <input
            type="email"
            aria-label="Your Email"
            className={inputCls}
            value={sender.email}
            onChange={(e) => patch({ email: e.target.value })}
            placeholder="you@studio.com"
          />
        </label>
        <label className="block">
          <Label>Your Mobile Number</Label>
          <input
            type="tel"
            aria-label="Your Mobile Number"
            className={inputCls}
            value={sender.phone}
            onChange={(e) => patch({ phone: e.target.value })}
            placeholder="+91 98765 43210"
          />
        </label>
        <label className="block sm:col-span-2">
          <Label>Your Address</Label>
          <input
            aria-label="Your Address"
            className={inputCls}
            value={sender.address}
            onChange={(e) => patch({ address: e.target.value })}
            placeholder="City, State - Postal Code, Country"
          />
        </label>
      </div>

      <div className="rounded-lg border border-hair bg-paper/60 p-3.5">
        <div className="mb-2.5 flex items-center gap-1.5">
          <Landmark size={13} className="text-mute" />
          <Micro>Bank Details</Micro>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <Label>A/c Holder Name</Label>
            <input
              aria-label="Account Holder Name"
              className={inputCls}
              value={sender.accountHolderName}
              onChange={(e) => patch({ accountHolderName: e.target.value })}
              placeholder="Full name on bank account"
            />
          </label>
          <label className="block">
            <Label>A/c No.</Label>
            <input
              aria-label="Account Number"
              className={`${inputCls} font-mono`}
              value={sender.accountNumber}
              onChange={(e) => patch({ accountNumber: e.target.value })}
              placeholder="Account number"
            />
          </label>
          <label className="block">
            <Label>IFSC Code</Label>
            <input
              aria-label="IFSC Code"
              className={`${inputCls} font-mono uppercase`}
              value={sender.ifscCode}
              onChange={(e) => patch({ ifscCode: e.target.value.toUpperCase() })}
              placeholder="e.g. BARB0DBPUNA"
            />
          </label>
          <label className="block">
            <Label>Bank Name &amp; Branch</Label>
            <input
              aria-label="Bank Name"
              className={inputCls}
              value={sender.bankName}
              onChange={(e) => patch({ bankName: e.target.value })}
              placeholder="e.g. Bank of Baroda Branch Punagam Surat"
            />
          </label>
        </div>
      </div>

      {onSaveDefault && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hair pt-3">
          <p className="text-[11.5px] text-mute">
            Save once to auto-fill all future invoices cleanly.
          </p>
          <button
            type="button"
            onClick={handleSaveDefault}
            className="inline-flex items-center gap-1.5 rounded-md border border-hair bg-paper px-3 py-1.5 text-[12px] font-bold text-ink transition hover:border-ink"
          >
            {savedFlag ? <Check size={13} className="text-paid" /> : <Save size={13} />}
            {savedFlag ? "Saved as Default Details" : "Save as Default Details"}
          </button>
        </div>
      )}
    </div>
  );
}
