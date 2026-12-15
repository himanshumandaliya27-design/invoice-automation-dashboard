import { useState } from "react";
import { Check, Copy, Database, LogOut, RefreshCw } from "lucide-react";
import schemaSql from "../../../supabase-schema.sql?raw";
import { SUPABASE_PROJECT_URL, signOutUser } from "../lib/supabase";
import { Micro } from "./ui";

export default function SupabaseSetupCard({
  userEmail,
  issues,
  checking,
  onRecheck,
}: {
  userEmail?: string;
  issues: string[];
  checking: boolean;
  onRecheck: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const copySql = async () => {
    try {
      await navigator.clipboard.writeText(schemaSql);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      /* clipboard fallback not available */
    }
  };

  let projectRef = "";
  try {
    projectRef = new URL(SUPABASE_PROJECT_URL).host.split(".")[0] ?? "";
  } catch {
    /* ignore */
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-paper px-4 py-10 text-ink">
      <div className="dot-grid pointer-events-none fixed inset-0 z-0" aria-hidden />
      <section className="relative z-10 w-full max-w-2xl overflow-hidden rounded-2xl border border-hair bg-white shadow-lift">
        <div className="h-1.5 w-full bg-ink" aria-hidden />
        <div className="p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-ink text-white">
                <Database size={17} />
              </span>
              <div>
                <p className="font-mono text-[11px] font-bold tracking-[0.18em] text-ink">CUT/ROOM · SUPABASE SETUP</p>
                <Micro>{userEmail || "Authenticated studio session"}</Micro>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="inline-flex items-center gap-1.5 rounded-md border border-hair px-3 py-1.5 text-[12px] font-bold text-mute transition hover:border-ink hover:text-ink"
            >
              <LogOut size={13} /> Sign out
            </button>
          </div>

          <h1 className="mt-5 text-[1.45rem] font-extrabold leading-tight tracking-[-0.03em]">
            Run the unified SQL setup once in Supabase
          </h1>
          <p className="mt-2 text-[13px] leading-relaxed text-mute">
            Your web dashboard is signed in to <span className="font-mono text-ink">{projectRef || "your Supabase project"}</span>,
            the exact same database used by your n8n workflow. Run the safe, idempotent SQL below in{" "}
            <strong className="text-ink">Supabase Dashboard → SQL Editor</strong> to add the companion tables (
            <span className="font-mono">clients</span>, <span className="font-mono">presets</span>,{" "}
            <span className="font-mono">studio_settings</span>), extend <span className="font-mono">invoices</span> without
            dropping any existing data, and enable Row-Level Security.
          </p>

          {issues.length > 0 && (
            <div className="mt-4 rounded-lg border border-hair bg-paper/80 p-3">
              <Micro>Detected missing tables or permissions</Micro>
              <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-overdue">
                {issues.map((issue) => (
                  <li key={issue}>• {issue}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 overflow-hidden rounded-lg border border-hair bg-[#111111] text-[#FAF9F6]">
            <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2">
              <span className="font-mono text-[11px] text-white/70">supabase-schema.sql</span>
              <button
                type="button"
                onClick={() => void copySql()}
                className="inline-flex items-center gap-1.5 rounded bg-white/10 px-2.5 py-1 font-mono text-[11px] font-bold text-white transition hover:bg-white/20"
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? "Copied SQL" : "Copy SQL"}
              </button>
            </div>
            <pre className="max-h-64 overflow-auto p-3.5 font-mono text-[11px] leading-relaxed text-white/85">
              {schemaSql}
            </pre>
          </div>

          <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              disabled={checking}
              onClick={onRecheck}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-ink px-4 py-2.5 text-[13px] font-extrabold text-white transition hover:bg-black disabled:opacity-50"
            >
              <RefreshCw size={14} className={checking ? "animate-spin" : ""} />
              {checking ? "Checking Supabase tables…" : "I Ran the SQL — Verify & Open Ledger"}
            </button>
            <button
              type="button"
              onClick={() => void copySql()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-hair px-4 py-2.5 text-[13px] font-bold text-ink transition hover:border-ink"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "Copied" : "Copy SQL"}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
