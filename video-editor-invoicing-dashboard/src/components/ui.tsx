import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import type { Status } from "../lib/data";

/* ------------------------------------------------------------- typography */

export function Micro({ children, className = "" }: { children: ReactNode; className?: string }) {
  // callers may override the colour (e.g. text-ink) — only default to slate when they don't
  const hasColour = /(^|\s)text-/.test(className);
  return <span className={`micro ${hasColour ? className : `text-mute ${className}`}`}>{children}</span>;
}

/* ------------------------------------------------------- animated counters */

export function useCountUp(value: number, duration = 900) {
  const reduce = useReducedMotion();
  const [display, setDisplay] = useState(reduce ? value : 0);
  const from = useRef(reduce ? value : 0);

  useEffect(() => {
    if (reduce) {
      from.current = value;
      setDisplay(value);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 4);
      const cur = a + (value - a) * eased;
      from.current = cur;
      setDisplay(cur);
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, reduce]);

  return display;
}

export function Counter({ value, format }: { value: number; format: (n: number) => string }) {
  const v = useCountUp(value);
  return <>{format(v)}</>;
}

/* ----------------------------------------------------------- status pills */

const STATUS_STYLE: Record<Status, { label: string; fg: string; bg: string; dot: string }> = {
  draft: { label: "Draft", fg: "text-ink/75", bg: "bg-paper ring-1 ring-inset ring-hair", dot: "bg-mute" },
  paid: { label: "Paid", fg: "text-paid", bg: "bg-paidsoft", dot: "bg-paid" },
  sent: { label: "Sent", fg: "text-sent", bg: "bg-sentsoft", dot: "bg-sent" },
  pending: { label: "Pending Approval", fg: "text-pending", bg: "bg-pendingsoft", dot: "bg-pending" },
  overdue: { label: "Overdue", fg: "text-overdue", bg: "bg-overduesoft", dot: "bg-overdue" },
};

export function StatusPill({ status, compact = false }: { status: Status; compact?: boolean }) {
  const s = STATUS_STYLE[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full ${s.bg} ${s.fg} px-2.5 py-1 text-[11px] font-bold tracking-[0.04em]`}
    >
      <span className={`relative flex h-1.5 w-1.5 ${s.dot} rounded-full`}>
        {status === "overdue" && (
          <span className={`absolute inline-flex h-full w-full animate-ping rounded-full ${s.dot} opacity-70`} />
        )}
      </span>
      {compact ? s.label.split(" ")[0] : s.label}
    </span>
  );
}

export function RecPill() {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-hair bg-white px-3 py-1.5 shadow-[0_1px_1px_rgba(17,17,17,0.04)]">
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-overdue opacity-75" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-overdue" />
      </span>
      <span className="micro text-ink">REC · Studio Active</span>
    </span>
  );
}

/* ------------------------------------------------------- tactile desk bits */

export function Tape({ className = "", width = 74 }: { className?: string; width?: number }) {
  return <span aria-hidden className={`tape pointer-events-none absolute block h-6 ${className}`} style={{ width }} />;
}

export function Polaroid({
  src,
  caption,
  className = "",
  rotate = -3,
}: {
  src: string;
  caption: string;
  className?: string;
  rotate?: number;
}) {
  return (
    <motion.figure
      initial={{ opacity: 0, y: 14, rotate: rotate - 3 }}
      animate={{ opacity: 1, y: 0, rotate }}
      whileHover={{ rotate: 0, y: -6, scale: 1.03 }}
      transition={{ type: "spring", stiffness: 260, damping: 18 }}
      className={`w-[132px] bg-white p-2 pb-6 shadow-lift ${className}`}
    >
      <div className="relative h-[74px] w-full overflow-hidden bg-paper">
        <img src={src} alt={caption} referrerPolicy="no-referrer" className="h-full w-full object-cover" loading="lazy" />
        <span className="absolute inset-0 ring-1 ring-inset ring-ink/10" />
      </div>
      <figcaption className="mt-1.5 truncate font-mono text-[9px] tracking-tight text-mute">{caption}</figcaption>
    </motion.figure>
  );
}

/* die-cut stickers -------------------------------------------------------- */

const dieCut = { stroke: "#ffffff", strokeWidth: 7, strokeLinejoin: "round" as const, style: { paintOrder: "stroke" as const } };

export function ClapperSticker({ className = "" }: { className?: string }) {
  return (
    <motion.svg
      viewBox="0 0 64 64"
      className={`h-14 w-14 drop-shadow-[0_6px_10px_rgba(17,17,17,0.18)] ${className}`}
      whileHover={{ rotate: 0, scale: 1.06 }}
      initial={{ rotate: -8 }}
      transition={{ type: "spring", stiffness: 300, damping: 16 }}
      aria-hidden
    >
      <g {...dieCut} fill="#111111">
        <path d="M9 30h46v24a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3z" />
        <g transform="rotate(-9 11 30)">
          <rect x="9" y="16" width="46" height="13" rx="2" />
        </g>
      </g>
      <g fill="#FAF9F6">
        <g transform="rotate(-9 11 30)">
          <path d="M13 16.5l7 0-5 12-7 0z" />
          <path d="M27 16.5l7 0-5 12-7 0z" />
          <path d="M41 16.5l7 0-5 12-7 0z" />
        </g>
        <rect x="14" y="38" width="24" height="3" rx="1.5" opacity="0.65" />
        <rect x="14" y="45" width="15" height="3" rx="1.5" opacity="0.45" />
      </g>
    </motion.svg>
  );
}

export function ScissorsSticker({ className = "" }: { className?: string }) {
  return (
    <motion.svg
      viewBox="0 0 64 64"
      className={`h-11 w-11 drop-shadow-[0_6px_10px_rgba(17,17,17,0.16)] ${className}`}
      whileHover={{ rotate: 0, scale: 1.08 }}
      initial={{ rotate: 10 }}
      transition={{ type: "spring", stiffness: 300, damping: 16 }}
      aria-hidden
    >
      <g {...dieCut} fill="none" stroke="#111111" strokeWidth="5" strokeLinecap="round">
        <path d="M18 12 L46 46" />
        <path d="M46 12 L18 46" />
        <circle cx="16" cy="50" r="7" />
        <circle cx="48" cy="50" r="7" />
      </g>
      <circle cx="16" cy="50" r="7" fill="none" stroke="#DC2626" strokeWidth="4" />
      <circle cx="48" cy="50" r="7" fill="none" stroke="#111111" strokeWidth="4" />
    </motion.svg>
  );
}

export function WheelSticker({ className = "" }: { className?: string }) {
  const slices = ["#10B981", "#2563EB", "#D97706", "#DC2626"];
  return (
    <motion.svg
      viewBox="0 0 64 64"
      className={`h-12 w-12 drop-shadow-[0_6px_10px_rgba(17,17,17,0.16)] ${className}`}
      whileHover={{ rotate: 0, scale: 1.07 }}
      initial={{ rotate: -12 }}
      transition={{ type: "spring", stiffness: 300, damping: 16 }}
      aria-hidden
    >
      <g {...dieCut}>
        <circle cx="32" cy="32" r="24" fill="#FFFFFF" />
      </g>
      {slices.map((c, i) => (
        <path
          key={c}
          d="M32 32 L32 8 A24 24 0 0 1 56 32 Z"
          fill={c}
          transform={`rotate(${i * 90} 32 32)`}
          opacity={0.9}
        />
      ))}
      <circle cx="32" cy="32" r="9" fill="#FFFFFF" stroke="#111111" strokeWidth="2.5" />
      <circle cx="32" cy="32" r="2.5" fill="#111111" />
    </motion.svg>
  );
}

export function WaveformStrip({ className = "" }: { className?: string }) {
  const bars = [6, 14, 9, 22, 30, 18, 11, 26, 34, 20, 12, 8, 17, 25, 13, 7, 21, 29, 15, 9];
  return (
    <div className={`flex h-9 items-center gap-[3px] ${className}`} aria-hidden>
      {bars.map((h, i) => (
        <motion.span
          key={i}
          initial={{ scaleY: 0.2, opacity: 0 }}
          animate={{ scaleY: 1, opacity: 1 }}
          transition={{ delay: i * 0.02, type: "spring", stiffness: 220, damping: 18 }}
          className="block w-[3px] rounded-full bg-ink/70"
          style={{ height: h }}
        />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ modal */

export function Modal({
  open,
  onClose,
  title,
  kicker,
  children,
  width = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  kicker?: string;
  children: ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:items-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-ink/35"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.99 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
            className={`relative my-8 w-full ${width} overflow-hidden rounded-xl border border-hair bg-white shadow-lift`}
          >
            <div className="flex items-start justify-between gap-4 border-b border-hair px-6 py-4">
              <div>
                {kicker && <Micro>{kicker}</Micro>}
                <h3 className="mt-1.5 text-lg font-extrabold tracking-tight">{title}</h3>
              </div>
              <button
                onClick={onClose}
                aria-label="Close"
                className="-mr-1 rounded-md p-1.5 text-mute transition hover:bg-paper hover:text-ink"
              >
                <X size={18} />
              </button>
            </div>
            <div className="px-6 py-5">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/* ------------------------------------------------------------- form atoms */

export const inputCls =
  "w-full rounded-md border border-hair bg-white px-3 py-2.5 text-sm text-ink placeholder:text-mute/70 transition focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10";

export function Label({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <span className="mb-1.5 flex items-baseline justify-between gap-2">
      <Micro>{children}</Micro>
      {hint && <span className="font-mono text-[10px] text-mute/80">{hint}</span>}
    </span>
  );
}
