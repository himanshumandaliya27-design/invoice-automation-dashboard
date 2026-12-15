import { useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import { ArrowRight, CheckCircle2, Database, Lock, Mail, ShieldCheck, User as UserIcon } from "lucide-react";
import { SUPABASE_PROJECT_URL, signInWithEmail, signUpWithEmail } from "../lib/supabase";
import { Label, Micro, RecPill, inputCls } from "./ui";

const TICKS = Array.from({ length: 24 }, (_, i) => `00:${String(i).padStart(2, "0")}:00:00`);

export default function AuthGate({ loading = false }: { loading?: boolean }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("Ravi");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  let hostLabel = "Supabase";
  try {
    hostLabel = new URL(SUPABASE_PROJECT_URL).host;
  } catch {
    /* keep default */
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setErr("Enter a valid email address.");
      return;
    }
    if (password.length < 6) {
      setErr("Password must be at least 6 characters.");
      return;
    }

    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      if (mode === "signin") {
        await signInWithEmail(trimmedEmail, password);
      } else {
        const res = await signUpWithEmail(trimmedEmail, password, name);
        if (!res.session) {
          setNotice("Account created! Check your inbox to confirm your email, then sign in below.");
          setMode("signin");
        }
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Authentication failed.";
      setErr(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden bg-paper text-ink">
      <div className="dot-grid pointer-events-none fixed inset-0 z-0" aria-hidden />

      <div className="fixed inset-x-0 top-0 z-50 h-7 overflow-hidden border-b border-hair bg-white/85 backdrop-blur-sm">
        <div className="flex h-full items-stretch">
          {TICKS.map((t, i) => (
            <span key={t} className="flex w-[168px] shrink-0 items-center gap-2 border-r border-hair pl-2">
              <span className={`h-full w-px ${i % 5 === 0 ? "bg-ink/40" : "bg-ink/10"}`} />
              <span className={`font-mono text-[9px] tracking-tight ${i % 5 === 0 ? "text-ink/70" : "text-mute/70"}`}>
                {t}
              </span>
            </span>
          ))}
        </div>
        <span className="absolute left-[34%] top-0 h-full w-[1.5px] bg-overdue" aria-hidden>
          <span className="absolute -left-[4px] top-0 h-0 w-0 border-x-[5px] border-t-[6px] border-x-transparent border-t-overdue" />
        </span>
      </div>

      <main className="relative z-10 flex flex-1 items-center justify-center px-4 pb-12 pt-16">
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-[460px] overflow-hidden rounded-2xl border border-hair bg-white shadow-lift"
        >
          <div className="h-1.5 w-full bg-ink" aria-hidden />
          <div className="p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex shrink-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-ink" aria-hidden>
                  <svg viewBox="0 0 24 24" className="h-5 w-5">
                    <path d="M8 5.5v13l11-6.5z" fill="#FAF9F6" />
                    <rect x="3" y="5" width="2" height="14" rx="1" fill="#DC2626" />
                  </svg>
                </div>
                <div className="whitespace-nowrap">
                  <p className="font-mono text-[11px] font-bold tracking-[0.2em] text-ink">CUT/ROOM</p>
                  <Micro>Studio Ledger</Micro>
                </div>
              </div>
              <div className="shrink-0 whitespace-nowrap">
                <RecPill />
              </div>
            </div>

            <h1 className="mt-6 text-[1.6rem] font-extrabold leading-[1.12] tracking-[-0.035em]">
              {mode === "signin" ? "Sign in to Ravi's Supabase ledger." : "Create your studio account."}
            </h1>
            <p className="mt-2 text-[13px] leading-relaxed text-mute">
              Connected to the same Supabase database as your n8n invoice automation — zero fake data.
            </p>

            {loading ? (
              <div className="mt-6 flex h-12 items-center justify-center rounded-lg border border-hair bg-paper font-mono text-[12px] text-mute">
                Checking Supabase session…
              </div>
            ) : (
              <>
                <div className="mt-5 grid grid-cols-2 rounded-lg border border-hair bg-paper/70 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signin");
                      setErr(null);
                    }}
                    className={`rounded-md py-2 text-[12.5px] font-bold transition ${
                      mode === "signin" ? "bg-ink text-white" : "text-mute hover:text-ink"
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signup");
                      setErr(null);
                      setNotice(null);
                    }}
                    className={`rounded-md py-2 text-[12.5px] font-bold transition ${
                      mode === "signup" ? "bg-ink text-white" : "text-mute hover:text-ink"
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3.5">
                  {mode === "signup" && (
                    <label className="block">
                      <Label>Studio Name</Label>
                      <div className="relative">
                        <UserIcon size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
                        <input
                          type="text"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Ravi"
                          className={`${inputCls} pl-9`}
                          autoComplete="name"
                        />
                      </div>
                    </label>
                  )}

                  <label className="block">
                    <Label>Email</Label>
                    <div className="relative">
                      <Mail size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@studio.com"
                        className={`${inputCls} pl-9`}
                        autoComplete="email"
                      />
                    </div>
                  </label>

                  <label className="block">
                    <Label hint={mode === "signup" ? "min 6 chars" : undefined}>Password</Label>
                    <div className="relative">
                      <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className={`${inputCls} pl-9`}
                        autoComplete={mode === "signin" ? "current-password" : "new-password"}
                      />
                    </div>
                  </label>

                  <button
                    type="submit"
                    disabled={busy}
                    className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-ink px-5 text-[13.5px] font-extrabold text-white transition hover:bg-black active:scale-[0.99] disabled:opacity-50"
                  >
                    <span>
                      {busy
                        ? mode === "signin"
                          ? "Signing in…"
                          : "Creating account…"
                        : mode === "signin"
                          ? "Sign In to Ledger"
                          : "Create Account"}
                    </span>
                    {!busy && <ArrowRight size={15} />}
                  </button>
                </form>
              </>
            )}

            {notice && (
              <p role="status" className="mt-3 flex items-start gap-2 rounded-md bg-paidsoft px-3 py-2 text-[12px] font-medium text-paid">
                <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
                <span>{notice}</span>
              </p>
            )}

            {err && (
              <p role="alert" className="mt-3 rounded-md bg-overduesoft px-3 py-2 text-[12px] font-medium text-overdue">
                {err}
              </p>
            )}

            <div className="mt-6 space-y-2 border-t border-hair pt-4 text-[11px] text-mute">
              <div className="flex items-center gap-2">
                <Database size={13} className="shrink-0 text-ink" />
                <span className="truncate font-mono">{hostLabel}</span>
              </div>
              <div className="flex items-center gap-2">
                <ShieldCheck size={13} className="shrink-0 text-paid" />
                <span>Protected by Supabase Auth &amp; PostgreSQL Row-Level Security.</span>
              </div>
            </div>
          </div>
        </motion.section>
      </main>
    </div>
  );
}
