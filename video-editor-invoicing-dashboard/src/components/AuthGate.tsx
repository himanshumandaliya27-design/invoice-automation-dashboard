import { useEffect, useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
} from "lucide-react";
import {
  SUPABASE_PROJECT_URL,
  requestPasswordReset,
  resendSignupConfirmation,
  signInWithEmail,
  signUpWithEmail,
  updateUserPassword,
  verifyRecoveryOtp,
} from "../lib/supabase";
import { analyzeSignupResult, formatAuthErrorMessage } from "../lib/supabaseMappers";
import type { LegalDocKey } from "../lib/legalDocs";
import { Label, Micro, inputCls } from "./ui";

type AuthMode = "signin" | "signup" | "forgot" | "recovery";

export default function AuthGate({
  loading = false,
  recoveryMode = false,
  onRecoveryDone,
  onOpenLegal,
}: {
  loading?: boolean;
  recoveryMode?: boolean;
  onRecoveryDone?: () => void;
  onOpenLegal?: (doc: LegalDocKey) => void;
}) {
  const [mode, setMode] = useState<AuthMode>(recoveryMode ? "recovery" : "signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [useOtpReset, setUseOtpReset] = useState(false);

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [errMeta, setErrMeta] = useState<{ needsEmailConfirm: boolean; suggestForgotOrSignup: boolean }>({
    needsEmailConfirm: false,
    suggestForgotOrSignup: false,
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [awaitingEmailHelp, setAwaitingEmailHelp] = useState(false);

  let projectRef = "";
  try {
    projectRef = new URL(SUPABASE_PROJECT_URL).host.split(".")[0] ?? "";
  } catch {
    /* ignore */
  }

  useEffect(() => {
    if (recoveryMode) {
      setMode("recovery");
      setErr(null);
      setNotice(null);
      setAwaitingEmailHelp(false);
    }
  }, [recoveryMode]);

  const resetFeedback = () => {
    setErr(null);
    setErrMeta({ needsEmailConfirm: false, suggestForgotOrSignup: false });
    setNotice(null);
    setAwaitingEmailHelp(false);
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    resetFeedback();

    if (mode === "recovery") {
      if (password.length < 6) {
        setErr("New password must be at least 6 characters.");
        return;
      }
      if (password !== confirmPassword) {
        setErr("Passwords do not match. Click the eye icon to verify both fields.");
        return;
      }
      setBusy(true);
      try {
        await updateUserPassword(password);
        setPassword("");
        setConfirmPassword("");
        setNotice("Password updated! Signing you in…");
        onRecoveryDone?.();
      } catch (error) {
        const parsed = formatAuthErrorMessage(error);
        setErr(parsed.message);
      } finally {
        setBusy(false);
      }
      return;
    }

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setErr("Enter a valid email address.");
      return;
    }

    if (mode === "forgot") {
      if (useOtpReset) {
        if (otpCode.trim().length < 6) {
          setErr("Enter the 6-digit recovery code sent to your email.");
          return;
        }
        if (password.length < 6) {
          setErr("New password must be at least 6 characters.");
          return;
        }
        setBusy(true);
        try {
          await verifyRecoveryOtp(trimmedEmail, otpCode);
          await updateUserPassword(password);
          setOtpCode("");
          setPassword("");
          setUseOtpReset(false);
          setMode("signin");
          setNotice("Password reset complete! You can now sign in with your new password.");
          onRecoveryDone?.();
        } catch (error) {
          const parsed = formatAuthErrorMessage(error);
          setErr(parsed.message);
        } finally {
          setBusy(false);
        }
        return;
      }

      setBusy(true);
      try {
        await requestPasswordReset(trimmedEmail);
        setAwaitingEmailHelp(true);
        setNotice(
          `Password reset requested for ${trimmedEmail}. Check Inbox & Spam, or enter the 6-digit recovery code below.`,
        );
      } catch (error) {
        const parsed = formatAuthErrorMessage(error);
        setErr(parsed.message);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (password.length < 6) {
      setErr("Password must be at least 6 characters.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "signin") {
        await signInWithEmail(trimmedEmail, password);
      } else {
        const res = await signUpWithEmail(trimmedEmail, password, name);
        const outcome = analyzeSignupResult(res);
        if (outcome === "already_registered") {
          setMode("signin");
          setAwaitingEmailHelp(true);
          setErr(
            `An account for ${trimmedEmail} already exists in Supabase, so no new email was sent. Sign in with your original password, use Forgot Password, or confirm/reset this user in Supabase Auth Users.`,
          );
          setErrMeta({ needsEmailConfirm: true, suggestForgotOrSignup: false });
        } else if (outcome === "confirmation_sent") {
          setMode("signin");
          setAwaitingEmailHelp(true);
          setNotice(
            `Account created for ${trimmedEmail}. Check Inbox & Spam for the confirmation link — or disable "Confirm email" in Supabase Auth to sign in immediately.`,
          );
        }
      }
    } catch (error) {
      const parsed = formatAuthErrorMessage(error);
      setErr(parsed.message);
      setErrMeta({
        needsEmailConfirm: parsed.needsEmailConfirm,
        suggestForgotOrSignup: parsed.suggestForgotOrSignup,
      });
      if (parsed.needsEmailConfirm) setAwaitingEmailHelp(true);
    } finally {
      setBusy(false);
    }
  };

  const handleResendConfirmation = async () => {
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes("@") || busy) {
      setErr("Enter your email address above first.");
      return;
    }
    setBusy(true);
    resetFeedback();
    setAwaitingEmailHelp(true);
    try {
      await resendSignupConfirmation(trimmedEmail);
      setNotice(`Confirmation email re-sent to ${trimmedEmail}. Check Inbox & Spam, or use the quick Supabase steps below if it doesn't arrive.`);
    } catch (error) {
      const parsed = formatAuthErrorMessage(error);
      setErr(parsed.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden bg-paper text-ink">
      <div className="dot-grid pointer-events-none fixed inset-0 z-0" aria-hidden />

      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-10">
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-[450px] overflow-hidden rounded-2xl border border-hair bg-white shadow-lift"
        >
          <div className="h-1.5 w-full bg-ink" aria-hidden />
          <div className="p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-ink" aria-hidden>
                <svg viewBox="0 0 24 24" className="h-5 w-5">
                  <path d="M8 5.5v13l11-6.5z" fill="#FAF9F6" />
                  <rect x="3" y="5" width="2" height="14" rx="1" fill="#DC2626" />
                </svg>
              </div>
              <div>
                <p className="font-mono text-[11px] font-bold tracking-[0.2em] text-ink">CUT/ROOM</p>
                <Micro>Client Invoicing Desk</Micro>
              </div>
            </div>

            <h1 className="mt-6 text-[1.55rem] font-extrabold leading-[1.15] tracking-[-0.035em]">
              {mode === "signin"
                ? "Sign in to your workspace."
                : mode === "signup"
                  ? "Create your studio account."
                  : mode === "forgot"
                    ? "Reset your password."
                    : "Set a new password."}
            </h1>
            <p className="mt-2 text-[13px] leading-relaxed text-mute">
              {mode === "forgot"
                ? "Enter your account email to receive a password reset link or code."
                : mode === "recovery"
                  ? "Choose a new password (minimum 6 characters) to unlock your account."
                  : "Manage clients, customize invoices, and track payments in one place."}
            </p>

            {loading ? (
              <div className="mt-6 flex h-12 items-center justify-center rounded-lg border border-hair bg-paper font-mono text-[12px] text-mute">
                Checking session…
              </div>
            ) : (
              <>
                {(mode === "signin" || mode === "signup") && (
                  <div className="mt-5 grid grid-cols-2 rounded-lg border border-hair bg-paper/70 p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMode("signin");
                        resetFeedback();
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
                        resetFeedback();
                      }}
                      className={`rounded-md py-2 text-[12.5px] font-bold transition ${
                        mode === "signup" ? "bg-ink text-white" : "text-mute hover:text-ink"
                      }`}
                    >
                      Create Account
                    </button>
                  </div>
                )}

                {mode === "forgot" && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signin");
                      setUseOtpReset(false);
                      resetFeedback();
                    }}
                    className="mt-4 inline-flex items-center gap-1.5 text-[12.5px] font-bold text-ink underline-offset-2 hover:underline"
                  >
                    <ArrowLeft size={13} /> Back to Sign In
                  </button>
                )}

                <form onSubmit={(e) => void handleAuthSubmit(e)} className="mt-4 space-y-3.5">
                  {mode === "signup" && (
                    <label className="block">
                      <Label>Studio Name</Label>
                      <div className="relative">
                        <UserIcon size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
                        <input
                          type="text"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Your business or studio name"
                          className={`${inputCls} pl-9`}
                          autoComplete="name"
                        />
                      </div>
                    </label>
                  )}

                  {mode !== "recovery" && (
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
                  )}

                  {(mode === "signin" || mode === "signup") && (
                    <div>
                      <div className="mb-1.5 flex items-baseline justify-between gap-2">
                        <Micro>Password</Micro>
                        {mode === "signin" ? (
                          <button
                            type="button"
                            onClick={() => {
                              setMode("forgot");
                              resetFeedback();
                            }}
                            className="text-[11.5px] font-bold text-ink underline-offset-2 hover:underline"
                          >
                            Forgot password?
                          </button>
                        ) : (
                          <span className="font-mono text-[10px] text-mute/80">min 6 chars</span>
                        )}
                      </div>
                      <div className="relative">
                        <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
                        <input
                          type={showPassword ? "text" : "password"}
                          required
                          minLength={6}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={showPassword ? "Enter password" : "••••••••"}
                          className={`${inputCls} pl-9 pr-10`}
                          autoComplete={mode === "signin" ? "current-password" : "new-password"}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          title={showPassword ? "Hide password" : "Show password"}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-mute transition hover:text-ink"
                        >
                          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>
                  )}

                  {mode === "forgot" && useOtpReset && (
                    <>
                      <label className="block">
                        <Label hint="6-digit token">Recovery Code</Label>
                        <div className="relative">
                          <KeyRound size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
                          <input
                            type="text"
                            inputMode="numeric"
                            value={otpCode}
                            onChange={(e) => setOtpCode(e.target.value)}
                            placeholder="123456"
                            className={`${inputCls} pl-9 font-mono`}
                          />
                        </div>
                      </label>
                      <div>
                        <Label hint="min 6 chars">New Password</Label>
                        <div className="relative">
                          <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
                          <input
                            type={showPassword ? "text" : "password"}
                            minLength={6}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder={showPassword ? "Enter new password" : "••••••••"}
                            className={`${inputCls} pl-9 pr-10`}
                            autoComplete="new-password"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? "Hide password" : "Show password"}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-mute transition hover:text-ink"
                          >
                            {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {mode === "recovery" && (
                    <>
                      <div>
                        <Label hint="min 6 chars">New Password</Label>
                        <div className="relative">
                          <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
                          <input
                            type={showPassword ? "text" : "password"}
                            required
                            minLength={6}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder={showPassword ? "Enter new password" : "••••••••"}
                            className={`${inputCls} pl-9 pr-10`}
                            autoComplete="new-password"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? "Hide password" : "Show password"}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-mute transition hover:text-ink"
                          >
                            {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <Label>Confirm Password</Label>
                        <div className="relative">
                          <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
                          <input
                            type={showConfirmPassword ? "text" : "password"}
                            required
                            minLength={6}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder={showConfirmPassword ? "Re-enter password" : "••••••••"}
                            className={`${inputCls} pl-9 pr-10`}
                            autoComplete="new-password"
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPassword((v) => !v)}
                            aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-mute transition hover:text-ink"
                          >
                            {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-ink px-5 text-[13.5px] font-extrabold text-white transition hover:bg-black active:scale-[0.99] disabled:opacity-50"
                  >
                    <span>
                      {busy
                        ? mode === "signin"
                          ? "Signing in…"
                          : mode === "signup"
                            ? "Creating account…"
                            : mode === "forgot"
                              ? useOtpReset
                                ? "Updating password…"
                                : "Sending reset email…"
                              : "Saving password…"
                        : mode === "signin"
                          ? "Sign In"
                          : mode === "signup"
                            ? "Create Account"
                            : mode === "forgot"
                              ? useOtpReset
                                ? "Verify Code & Update Password"
                                : "Send Reset Link / Code"
                              : "Save New Password"}
                    </span>
                    {!busy && <ArrowRight size={15} />}
                  </button>

                  {mode === "forgot" && (
                    <button
                      type="button"
                      onClick={() => {
                        setUseOtpReset((v) => !v);
                        resetFeedback();
                      }}
                      className="w-full pt-1 text-center text-[12px] font-semibold text-mute transition hover:text-ink"
                    >
                      {useOtpReset
                        ? "Send password reset email link instead"
                        : "Already have a 6-digit recovery code from email?"}
                    </button>
                  )}
                </form>
              </>
            )}

            {notice && (
              <p role="status" className="mt-3 flex items-start gap-2 rounded-md bg-paidsoft px-3 py-2.5 text-[12px] font-medium text-paid">
                <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
                <span>{notice}</span>
              </p>
            )}

            {err && (
              <div role="alert" className="mt-3 space-y-2 rounded-md bg-overduesoft px-3 py-2.5 text-[12px] font-medium text-overdue">
                <p>{err}</p>
                {errMeta.suggestForgotOrSignup && (
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMode("forgot");
                        resetFeedback();
                      }}
                      className="rounded border border-overdue/30 bg-white px-2.5 py-1 text-[11px] font-bold text-ink transition hover:border-ink"
                    >
                      Forgot password?
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode("signup");
                        resetFeedback();
                      }}
                      className="rounded border border-overdue/30 bg-white px-2.5 py-1 text-[11px] font-bold text-ink transition hover:border-ink"
                    >
                      Create Account instead
                    </button>
                    <button
                      type="button"
                      onClick={() => setAwaitingEmailHelp((v) => !v)}
                      className="rounded border border-overdue/30 bg-white px-2.5 py-1 text-[11px] font-bold text-ink transition hover:border-ink"
                    >
                      {awaitingEmailHelp ? "Hide Supabase fix" : "Why isn't my login working?"}
                    </button>
                  </div>
                )}
                {errMeta.needsEmailConfirm && !awaitingEmailHelp && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResendConfirmation()}
                    className="rounded border border-overdue/30 bg-white px-2.5 py-1 text-[11px] font-bold text-ink transition hover:border-ink disabled:opacity-50"
                  >
                    Resend confirmation email
                  </button>
                )}
              </div>
            )}

            {awaitingEmailHelp && (
              <div
                data-testid="email-delivery-help"
                className="mt-3 space-y-2.5 rounded-md border border-hair bg-paper px-3.5 py-3 text-[11.5px] leading-relaxed text-ink"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-ink">Fix account login &amp; email confirmation</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResendConfirmation()}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-hair bg-white px-2.5 py-1 text-[11px] font-bold text-ink transition hover:border-ink disabled:opacity-50"
                  >
                    <RefreshCw size={11} />
                    Resend confirmation
                  </button>
                </div>
                <ul className="list-disc space-y-1 pl-4 text-mute">
                  <li>
                    <strong className="text-ink">Turn off email confirmation:</strong> Open <strong className="text-ink">Email Settings</strong> below and switch <strong className="text-ink">Confirm email OFF</strong> (default Supabase sends max 2 emails/hour and Gmail often blocks them).
                  </li>
                  <li>
                    <strong className="text-ink">&ldquo;Invalid email or password&rdquo; after signup?</strong> If this email already existed in Supabase (even unconfirmed), <strong className="text-ink">Create Account</strong> will not overwrite its old password.
                  </li>
                  <li>
                    <strong className="text-ink">Quickest fix:</strong> Open <strong className="text-ink">Auth Users</strong>, delete the old/unconfirmed user for your email (or click <strong className="text-ink">Add user &rarr; Create new user</strong> with <strong className="text-ink">Auto Confirm User</strong> checked), then sign in.
                  </li>
                </ul>
                {projectRef && (
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    <a
                      href={`https://supabase.com/dashboard/project/${projectRef}/auth/providers`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-hair bg-white px-2.5 py-1 text-[11px] font-bold text-ink transition hover:border-ink"
                    >
                      Open Email Settings <ExternalLink size={11} />
                    </a>
                    <a
                      href={`https://supabase.com/dashboard/project/${projectRef}/auth/users`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-hair bg-white px-2.5 py-1 text-[11px] font-bold text-ink transition hover:border-ink"
                    >
                      Open Auth Users <ExternalLink size={11} />
                    </a>
                  </div>
                )}
              </div>
            )}

            <div className="mt-6 flex items-center gap-2 border-t border-hair pt-4 text-[11px] text-mute">
              <ShieldCheck size={13} className="shrink-0 text-paid" />
              <span>10-day trial deployment by Aivora AI · Protected session authentication.</span>
            </div>
          </div>
        </motion.section>
      </main>

      {onOpenLegal && (
        <footer className="relative z-10 mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-3 border-t border-hair px-4 py-5 text-[11.5px] text-mute">
          <span className="font-mono text-[10.5px]">CUT/ROOM · Powered by Aivora AI</span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenLegal("privacy")}
              className="inline-flex items-center gap-1.5 rounded-md border border-hair bg-white px-3 py-1.5 text-[11.5px] font-bold text-ink transition hover:border-ink"
            >
              <ShieldCheck size={13} /> Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal("terms")}
              className="inline-flex items-center gap-1.5 rounded-md border border-hair bg-white px-3 py-1.5 text-[11.5px] font-bold text-ink transition hover:border-ink"
            >
              <FileText size={13} /> Terms of Service
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}
