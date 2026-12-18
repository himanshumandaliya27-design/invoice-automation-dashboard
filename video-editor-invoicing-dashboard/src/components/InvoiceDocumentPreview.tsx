import { AnimatePresence, motion } from "framer-motion";
import {
  amountToWords,
  formatSlashDate,
  money,
  normalizeInvoiceStyle,
  normalizeSenderDetails,
  totalsOf,
  type Client,
  type Currency,
  type InvoiceStyle,
  type LineItem,
  type SenderDetails,
} from "../lib/data";
import { InvoiceWatermarkLayer, fontClassForStyle } from "./InvoiceCustomizer";

interface Props {
  invoiceId: string;
  currency: Currency;
  taxRate: number;
  discount: number;
  issueDate: string;
  dueDate: string;
  projectContext?: string;
  client?: Client;
  billingEmail?: string;
  billingPhone?: string;
  billingAddress?: string;
  items: LineItem[];
  style: InvoiceStyle;
  sender: SenderDetails;
  animateItems?: boolean;
  testId?: string;
  footerAction?: React.ReactNode;
}

export default function InvoiceDocumentPreview({
  invoiceId,
  currency,
  taxRate,
  discount,
  issueDate,
  dueDate,
  projectContext,
  client,
  billingEmail,
  billingPhone,
  billingAddress,
  items,
  style: rawStyle,
  sender: rawSender,
  animateItems = false,
  testId,
  footerAction,
}: Props) {
  const style = normalizeInvoiceStyle(rawStyle);
  const sender = normalizeSenderDetails(rawSender);
  const visibleItems = items.filter((i) => i.description.trim());
  const totals = totalsOf({ line_items: visibleItems, discount, tax_rate: taxRate });

  const resolvedClientEmail = (billingEmail || client?.email || "").trim();
  const resolvedClientPhone = (billingPhone || client?.phone || "").trim();
  const resolvedClientAddress = (billingAddress || client?.address || "").trim();

  const hasBankInfo = Boolean(
    sender.accountHolderName || sender.accountNumber || sender.ifscCode || sender.bankName,
  );
  const topName = sender.name || style.brandName || "CUT/ROOM";
  const footerLeft = sender.email || style.footerNote || "Thank you for your business.";

  return (
    <div
      data-testid={testId}
      className={`relative overflow-hidden rounded-b-xl border border-t-0 border-hair px-4 pb-5 pt-4 shadow-lift sm:px-6 sm:pb-6 sm:pt-5 ${fontClassForStyle(style.fontStyle)}`}
      style={{ backgroundColor: style.paperColor }}
    >
      {/* Subtle decorative curves matching the Proforma Invoice reference */}
      <svg
        aria-hidden
        viewBox="0 0 240 200"
        className="pointer-events-none absolute right-0 top-0 h-36 w-44 opacity-20"
        style={{ color: style.accentColor }}
      >
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <path
            key={i}
            d={`M ${40 - i * 14} 0 Q ${120 - i * 10} ${78 - i * 6} 240 ${180 - i * 18}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.25"
          />
        ))}
      </svg>
      <svg
        aria-hidden
        viewBox="0 0 600 48"
        preserveAspectRatio="none"
        className="pointer-events-none absolute bottom-0 left-0 right-0 h-9 w-full opacity-20"
        style={{ color: style.accentColor }}
      >
        {[0, 1, 2, 3].map((i) => (
          <path
            key={i}
            d={`M 0 ${22 + i * 5} Q 150 ${6 + i * 5} 300 ${24 + i * 5} T 600 ${20 + i * 5}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.1"
          />
        ))}
      </svg>

      <InvoiceWatermarkLayer style={style} />

      <div className="relative z-10 text-[11.5px] leading-snug text-ink">
        {/* 1. Top-left User & Bank Details */}
        <div className="max-w-[75%] space-y-2.5">
          <div>
            <p className="font-semibold text-ink">{topName}</p>
            {sender.address && <p className="whitespace-pre-line text-ink/80">{sender.address}</p>}
            {sender.phone && <p className="font-mono text-[10.5px] text-ink/75">{sender.phone}</p>}
          </div>

          {hasBankInfo && (
            <div className="space-y-0.5 text-[11px] text-ink/90">
              {sender.accountHolderName && <p>A/c Holder Name : {sender.accountHolderName}</p>}
              {sender.accountNumber && <p>A/c No. - {sender.accountNumber}</p>}
              {sender.ifscCode && <p>Ifsc code - {sender.ifscCode}</p>}
              {sender.bankName && <p>Bank Name : {sender.bankName}</p>}
            </div>
          )}
        </div>

        {/* 2. Centered Invoice Heading */}
        <h3
          className="mt-5 text-center text-[17px] font-semibold leading-tight sm:text-[18.5px]"
          style={{ color: style.accentColor }}
        >
          <span>{sender.invoiceTitle || "Proforma Invoice"}</span>{" "}
          <span className="whitespace-nowrap">{invoiceId}</span>
        </h3>

        {/* 3. Billed To / Client Details */}
        <div className="mt-3.5 space-y-0.5">
          <p className="font-semibold text-ink">{client?.name ?? "— select a client —"}</p>
          {client?.company && client.company !== "—" && <p className="text-ink/80">{client.company}</p>}
          {resolvedClientAddress && resolvedClientAddress !== "—" && (
            <p className="whitespace-pre-line text-ink/80">{resolvedClientAddress}</p>
          )}
          {resolvedClientPhone && resolvedClientPhone !== "—" && (
            <p className="font-mono text-[10.5px] text-ink/75">{resolvedClientPhone}</p>
          )}
          {resolvedClientEmail && resolvedClientEmail !== "—" && (
            <p className="font-mono text-[10.5px] text-ink/75">{resolvedClientEmail}</p>
          )}
        </div>

        {/* 4. Soft Tinted Rounded Date Bar */}
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-[#F5EFEF] px-3.5 py-2.5">
          <div>
            <p className="text-[10.5px] font-bold text-ink">Invoice Date</p>
            <p className="mt-0.5 font-mono text-[11px] tabular text-ink/90">{formatSlashDate(issueDate)}</p>
          </div>
          <div>
            <p className="text-[10.5px] font-bold text-ink">Due Date</p>
            <p className="mt-0.5 font-mono text-[11px] tabular text-ink/90">{formatSlashDate(dueDate)}</p>
          </div>
        </div>

        {/* 5. Bordered Line Items Table */}
        <div className="mt-4">
          <div
            className="overflow-hidden rounded-t-md border"
            style={{ borderColor: `${style.accentColor}66` }}
          >
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="text-white" style={{ backgroundColor: style.accentColor }}>
                  <th className="px-2.5 py-2 text-left font-bold">Description</th>
                  <th className="px-2 py-2 text-right font-bold">Quantity</th>
                  <th className="px-2 py-2 text-right font-bold">Unit Price</th>
                  <th className="px-2.5 py-2 text-right font-bold">Amount</th>
                </tr>
              </thead>
              <tbody>
                <AnimatePresence initial={false}>
                  {visibleItems.map((i) => {
                    const rowBorder = `${style.accentColor}44`;
                    const rowContent = (
                      <>
                        <td className="px-2.5 py-1.5 text-ink">{i.description}</td>
                        <td
                          className="border-l px-2 py-1.5 text-right font-mono tabular text-ink/90"
                          style={{ borderColor: rowBorder }}
                        >
                          {(Number(i.quantity) || 0).toFixed(2)}
                        </td>
                        <td
                          className="border-l px-2 py-1.5 text-right font-mono tabular text-ink/90"
                          style={{ borderColor: rowBorder }}
                        >
                          {(Number(i.unit_price) || 0).toLocaleString("en-US", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td
                          className="border-l px-2.5 py-1.5 text-right font-mono font-semibold tabular text-ink"
                          style={{ borderColor: rowBorder }}
                        >
                          {money((Number(i.quantity) || 0) * (Number(i.unit_price) || 0), currency)}
                        </td>
                      </>
                    );

                    return animateItems ? (
                      <motion.tr
                        key={i.id}
                        layout
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        className="border-t"
                        style={{ borderColor: rowBorder }}
                      >
                        {rowContent}
                      </motion.tr>
                    ) : (
                      <tr key={i.id} className="border-t" style={{ borderColor: rowBorder }}>
                        {rowContent}
                      </tr>
                    );
                  })}
                </AnimatePresence>
                {visibleItems.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-3 py-5 text-center text-[11.5px] text-mute">
                      Add a line item to see it here.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Attached right-aligned breakdown + accent Total tab */}
          <div className="flex flex-col items-end">
            {(totals.discount > 0 || taxRate > 0) && (
              <div
                className="w-full max-w-[210px] border-x border-b bg-white/80 text-[11px]"
                style={{ borderColor: `${style.accentColor}66` }}
              >
                <div className="flex justify-between px-2.5 py-1">
                  <span className="text-mute">Subtotal</span>
                  <span className="font-mono tabular">{money(totals.subtotal, currency)}</span>
                </div>
                {totals.discount > 0 && (
                  <div className="flex justify-between border-t border-hair px-2.5 py-1">
                    <span className="text-mute">Discount</span>
                    <span className="font-mono tabular">− {money(totals.discount, currency)}</span>
                  </div>
                )}
                {taxRate > 0 && (
                  <div className="flex justify-between border-t border-hair px-2.5 py-1">
                    <span className="text-mute">Tax ({taxRate}%)</span>
                    <span className="font-mono tabular">{money(totals.tax, currency)}</span>
                  </div>
                )}
              </div>
            )}

            <div
              className="flex w-full max-w-[210px] items-center justify-between rounded-b-md px-3 py-2 text-[12px] font-bold text-white"
              style={{ backgroundColor: style.accentColor }}
            >
              <span>Total</span>
              <span className="font-mono tabular">{money(totals.total, currency)}</span>
            </div>
          </div>
        </div>

        {/* 6. Payment Communication & Amount in Words */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <p className="font-semibold text-ink">
              Payment Communication:{" "}
              <span className="whitespace-nowrap font-mono text-[11px]">{invoiceId}</span>
            </p>
            {projectContext && projectContext.trim() && projectContext.trim() !== "Untitled edit" && (
              <p className="mt-0.5 text-[10.5px] text-mute">{projectContext}</p>
            )}
          </div>
          <div className="sm:text-right">
            <p className="font-bold text-ink">Total amount in words:</p>
            <p className="mt-0.5 text-[10.5px] text-mute">{amountToWords(totals.total, currency)}</p>
          </div>
        </div>

        {/* 7. Bottom Footer */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-hair/70 pt-3 text-[10.5px]">
          <span className="font-medium text-ink/85">{footerLeft}</span>
          <span className="font-mono text-mute">Page 1 / 1</span>
        </div>

        {footerAction && <div className="mt-4 border-t border-hair pt-4">{footerAction}</div>}
      </div>
    </div>
  );
}
