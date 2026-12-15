import { useRef, useState } from "react";
import { Check, ImagePlus, Palette, RotateCcw, Save, Trash2 } from "lucide-react";
import {
  DEFAULT_INVOICE_STYLE,
  INVOICE_ACCENT_PRESETS,
  INVOICE_PAPER_PRESETS,
  type InvoiceFontStyle,
  type InvoiceLogoPosition,
  type InvoiceStyle,
} from "../lib/data";
import { Label, Micro, inputCls } from "./ui";

const POSITIONS: { key: InvoiceLogoPosition; label: string }[] = [
  { key: "center", label: "Center" },
  { key: "top-right", label: "Top Right" },
  { key: "top-left", label: "Top Left" },
  { key: "bottom-right", label: "Bottom Right" },
];

const FONTS: { key: InvoiceFontStyle; label: string; sample: string }[] = [
  { key: "sans", label: "Clean Sans", sample: "Aa" },
  { key: "serif", label: "Classic Serif", sample: "Aa" },
  { key: "mono", label: "Editorial Mono", sample: "Aa" },
];

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/svg+xml"]);

/**
 * Safely converts an uploaded logo image (PNG/JPG/WebP/SVG) into a compact PNG data URL
 * so it persists cleanly in localStorage and embeds seamlessly in jsPDF.
 */
function normalizeLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_TYPES.has(file.type)) {
      reject(new Error("Please upload a PNG, JPG, WebP, or SVG image."));
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      reject(new Error("Logo image must be under 5 MB."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.onload = () => {
      const rawUrl = String(reader.result || "");
      const img = new Image();
      img.onerror = () => reject(new Error("Could not decode image file."));
      img.onload = () => {
        const maxDim = 360;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || 240) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || 240) * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable for image processing."));
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        try {
          let encoded = canvas.toDataURL("image/png");
          if (encoded.length > 180_000) {
            encoded = canvas.toDataURL("image/webp", 0.82);
          }
          if (encoded.length > 180_000) {
            encoded = canvas.toDataURL("image/jpeg", 0.78);
          }
          if (encoded.length > 195_000) {
            reject(new Error("Logo image is too detailed. Try a simpler PNG or JPG."));
            return;
          }
          resolve(encoded);
        } catch {
          reject(new Error("Could not encode logo image."));
        }
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function fontClassForStyle(fontStyle: InvoiceFontStyle): string {
  if (fontStyle === "serif") return "font-serif";
  if (fontStyle === "mono") return "font-mono";
  return "font-sans";
}

export function InvoiceWatermarkLayer({ style }: { style: InvoiceStyle }) {
  if (!style.logoDataUrl) return null;

  const posCls: Record<InvoiceLogoPosition, string> = {
    center: "inset-0 items-center justify-center p-6",
    "top-right": "inset-0 items-start justify-end p-5",
    "top-left": "inset-0 items-start justify-start p-5",
    "bottom-right": "inset-0 items-end justify-end p-5",
  };

  return (
    <div
      aria-hidden
      data-testid="invoice-background-logo"
      className={`pointer-events-none absolute z-0 flex select-none overflow-hidden ${posCls[style.logoPosition]}`}
    >
      <img
        src={style.logoDataUrl}
        alt=""
        className="max-h-[75%] object-contain"
        style={{
          width: `${style.logoSize}%`,
          opacity: style.logoOpacity,
        }}
      />
    </div>
  );
}

interface Props {
  style: InvoiceStyle;
  onChange: (updater: InvoiceStyle | ((prev: InvoiceStyle) => InvoiceStyle)) => void;
  onSaveDefault?: (style: InvoiceStyle) => void;
  compact?: boolean;
}

export default function InvoiceCustomizer({ style, onChange, onSaveDefault, compact = false }: Props) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [savedFlag, setSavedFlag] = useState(false);

  const patch = (partial: Partial<InvoiceStyle>) => onChange((prev) => ({ ...prev, ...partial }));

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadErr(null);
    try {
      const dataUrl = await normalizeLogoFile(file);
      patch({ logoDataUrl: dataUrl });
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : "Could not load logo.");
    }
  };

  const handleSaveDefault = () => {
    if (!onSaveDefault) return;
    onSaveDefault(style);
    setSavedFlag(true);
    window.setTimeout(() => setSavedFlag(false), 1800);
  };

  return (
    <div className={compact ? "space-y-4" : "space-y-4 pt-1"}>
      {/* Accent Color & Paper Background */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label hint={style.accentColor}>Accent Color</Label>
          <div className="flex flex-wrap items-center gap-2">
            {INVOICE_ACCENT_PRESETS.map((p) => {
              const active = style.accentColor.toUpperCase() === p.hex.toUpperCase();
              return (
                <button
                  key={p.hex}
                  type="button"
                  title={`Accent ${p.name}`}
                  aria-label={`Accent color ${p.name}`}
                  aria-pressed={active}
                  onClick={() => patch({ accentColor: p.hex })}
                  className={`flex h-7 w-7 items-center justify-center rounded-full border transition ${
                    active ? "scale-110 border-ink ring-2 ring-ink/20" : "border-black/15 hover:scale-105"
                  }`}
                  style={{ backgroundColor: p.hex }}
                >
                  {active && <Check size={13} className="text-white" strokeWidth={3} />}
                </button>
              );
            })}
            <label
              title="Pick custom accent color"
              className="relative flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-hair bg-paper px-2.5 text-[11px] font-bold text-ink transition hover:border-ink"
            >
              <Palette size={12} />
              <span>Custom</span>
              <input
                type="color"
                aria-label="Custom accent color"
                value={style.accentColor}
                onChange={(e) => patch({ accentColor: e.target.value.toUpperCase() })}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        <div>
          <Label hint={style.paperColor}>Invoice Background</Label>
          <div className="flex flex-wrap items-center gap-2">
            {INVOICE_PAPER_PRESETS.map((p) => {
              const active = style.paperColor.toUpperCase() === p.hex.toUpperCase();
              return (
                <button
                  key={p.hex}
                  type="button"
                  title={`Background ${p.name}`}
                  aria-label={`Background color ${p.name}`}
                  aria-pressed={active}
                  onClick={() => patch({ paperColor: p.hex })}
                  className={`flex h-7 w-7 items-center justify-center rounded-full border transition ${
                    active ? "scale-110 border-ink ring-2 ring-ink/20" : "border-hair hover:scale-105"
                  }`}
                  style={{ backgroundColor: p.hex }}
                >
                  {active && <Check size={13} className="text-ink" strokeWidth={3} />}
                </button>
              );
            })}
            <label
              title="Pick custom background color"
              className="relative flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-hair bg-paper px-2.5 text-[11px] font-bold text-ink transition hover:border-ink"
            >
              <Palette size={12} />
              <span>Custom</span>
              <input
                type="color"
                aria-label="Custom background color"
                value={style.paperColor}
                onChange={(e) => patch({ paperColor: e.target.value.toUpperCase() })}
                className="sr-only"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Background Logo / Watermark */}
      <div className="rounded-lg border border-hair bg-paper/60 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <Micro>Background Logo / Watermark</Micro>
            <p className="mt-0.5 text-[11.5px] text-mute">
              Add your studio logo behind the invoice (PNG, JPG, WebP, or SVG).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              onChange={(e) => void handleFile(e)}
              aria-label="Upload background logo"
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-hair bg-white px-3 py-1.5 text-[12px] font-bold text-ink transition hover:border-ink"
            >
              <ImagePlus size={14} />
              {style.logoDataUrl ? "Replace Logo" : "Upload Logo"}
            </button>
            {style.logoDataUrl && (
              <button
                type="button"
                onClick={() => patch({ logoDataUrl: null })}
                aria-label="Remove background logo"
                className="inline-flex items-center gap-1 rounded-md border border-hair bg-white px-2.5 py-1.5 text-[12px] font-bold text-mute transition hover:border-overdue hover:text-overdue"
              >
                <Trash2 size={13} />
                Remove
              </button>
            )}
          </div>
        </div>

        {uploadErr && <p className="mt-2 text-[11.5px] font-medium text-overdue">{uploadErr}</p>}

        {style.logoDataUrl && (
          <div className="mt-3.5 space-y-3 border-t border-hair pt-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border border-hair bg-white p-1.5">
                <img src={style.logoDataUrl} alt="Uploaded logo preview" className="max-h-full max-w-full object-contain" />
              </div>
              <div className="min-w-0 flex-1">
                <Label>Logo Position</Label>
                <div className="flex flex-wrap gap-1.5">
                  {POSITIONS.map((pos) => {
                    const active = style.logoPosition === pos.key;
                    return (
                      <button
                        key={pos.key}
                        type="button"
                        onClick={() => patch({ logoPosition: pos.key })}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                          active
                            ? "bg-ink text-white"
                            : "border border-hair bg-white text-mute hover:border-ink hover:text-ink"
                        }`}
                      >
                        {pos.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <Label hint={`${Math.round(style.logoOpacity * 100)}%`}>Logo Opacity</Label>
                <input
                  type="range"
                  aria-label="Logo Opacity"
                  min={5}
                  max={40}
                  step={1}
                  value={Math.round(style.logoOpacity * 100)}
                  onChange={(e) => patch({ logoOpacity: Number(e.target.value) / 100 })}
                  className="w-full accent-ink"
                />
              </label>
              <label className="block">
                <Label hint={`${style.logoSize}%`}>Logo Size</Label>
                <input
                  type="range"
                  aria-label="Logo Size"
                  min={25}
                  max={85}
                  step={1}
                  value={style.logoSize}
                  onChange={(e) => patch({ logoSize: Number(e.target.value) })}
                  className="w-full accent-ink"
                />
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Typography & Studio Branding */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label>Typography</Label>
          <div className="grid grid-cols-3 gap-2">
            {FONTS.map((f) => {
              const active = style.fontStyle === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => patch({ fontStyle: f.key })}
                  className={`flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-[12px] font-bold transition ${
                    active
                      ? "border-ink bg-ink text-white"
                      : "border-hair bg-white text-mute hover:border-ink hover:text-ink"
                  }`}
                >
                  <span className={fontClassForStyle(f.key)}>{f.sample}</span>
                  <span>{f.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <label className="block">
          <Label>Studio / Header Name</Label>
          <input
            aria-label="Studio / Header Name"
            className={inputCls}
            value={style.brandName}
            onChange={(e) => patch({ brandName: e.target.value })}
            placeholder="CUT/ROOM"
          />
        </label>
        <label className="block">
          <Label>Header Tagline</Label>
          <input
            aria-label="Header Tagline"
            className={inputCls}
            value={style.brandTagline}
            onChange={(e) => patch({ brandTagline: e.target.value })}
            placeholder="Post-production · editing & grade"
          />
        </label>
        <label className="block sm:col-span-2">
          <Label>Footer Note</Label>
          <input
            aria-label="Footer Note"
            className={inputCls}
            value={style.footerNote}
            onChange={(e) => patch({ footerNote: e.target.value })}
            placeholder="Thank you for your business."
          />
        </label>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hair pt-3">
        <button
          type="button"
          onClick={() => onChange({ ...DEFAULT_INVOICE_STYLE })}
          className="inline-flex items-center gap-1.5 rounded-md border border-hair bg-white px-3 py-1.5 text-[12px] font-bold text-mute transition hover:border-ink hover:text-ink"
        >
          <RotateCcw size={13} /> Reset Style
        </button>

        {onSaveDefault && (
          <button
            type="button"
            onClick={handleSaveDefault}
            className="inline-flex items-center gap-1.5 rounded-md border border-hair bg-paper px-3 py-1.5 text-[12px] font-bold text-ink transition hover:border-ink"
          >
            {savedFlag ? <Check size={13} className="text-paid" /> : <Save size={13} />}
            {savedFlag ? "Saved as Default" : "Save as Default"}
          </button>
        )}
      </div>
    </div>
  );
}
