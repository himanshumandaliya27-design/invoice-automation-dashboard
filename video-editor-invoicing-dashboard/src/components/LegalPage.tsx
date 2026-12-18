import { motion } from "framer-motion";
import { ArrowLeft, CalendarClock, FileText, Mail, ShieldCheck } from "lucide-react";
import { LEGAL_DOCS, type LegalDocKey } from "../lib/legalDocs";
import { Micro } from "./ui";

interface Props {
  docKey: LegalDocKey;
  onSwitchDoc: (next: LegalDocKey) => void;
  onBack: () => void;
  userEmail?: string | null;
}

export default function LegalPage({ docKey, onSwitchDoc, onBack, userEmail }: Props) {
  const doc = LEGAL_DOCS[docKey];
  const isTerms = docKey === "terms";

  return (
    <div className="min-h-screen overflow-x-hidden bg-paper text-ink">
      <div className="dot-grid pointer-events-none fixed inset-0 z-0" aria-hidden />

      <div className="relative z-10 mx-auto max-w-4xl px-4 py-8 sm:px-6 md:py-12">
        {/* Top Navigation Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-6">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-lg border border-hair bg-white px-3.5 py-2 text-[13px] font-bold text-ink shadow-sheet transition hover:border-ink"
          >
            <ArrowLeft size={15} />
            {userEmail ? "Back to Dashboard" : "Back to Sign In"}
          </button>

          <div className="flex items-center gap-1.5 rounded-lg border border-hair bg-white p-1 shadow-sheet">
            <button
              type="button"
              onClick={() => onSwitchDoc("privacy")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-bold transition ${
                docKey === "privacy" ? "bg-ink text-white" : "text-mute hover:text-ink"
              }`}
            >
              <ShieldCheck size={14} /> Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => onSwitchDoc("terms")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-bold transition ${
                docKey === "terms" ? "bg-ink text-white" : "text-mute hover:text-ink"
              }`}
            >
              <FileText size={14} /> Terms of Service
            </button>
          </div>
        </div>

        {/* Main Document Card */}
        <motion.article
          key={docKey}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="overflow-hidden rounded-2xl border border-hair bg-white shadow-lift"
        >
          <div className="h-1.5 w-full bg-ink" aria-hidden />

          <header className="border-b border-hair bg-paper/50 px-5 py-6 sm:px-8 sm:py-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Micro className="text-ink">{doc.agencyName} · Legal Notice</Micro>
              <span className="font-mono text-[11px] text-mute">
                Effective: {doc.effectiveDate} · Updated: {doc.lastUpdated}
              </span>
            </div>

            <h1 className="mt-3 text-[clamp(1.65rem,3.4vw,2.35rem)] font-extrabold leading-tight tracking-[-0.035em]">
              {doc.title}
            </h1>
            <p className="mt-1.5 text-sm font-medium text-mute">{doc.subtitle}</p>

            {doc.trialNotice && (
              <div className="mt-5 rounded-xl border border-pending/30 bg-pendingsoft/70 p-4">
                <div className="flex items-center gap-2 text-pending">
                  <CalendarClock size={16} className="shrink-0" />
                  <span className="font-mono text-[11px] font-bold uppercase tracking-wider">
                    {doc.trialNotice.badge}
                  </span>
                </div>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink">
                  {doc.trialNotice.summary}
                </p>
              </div>
            )}

            <div className="mt-5 space-y-2.5 text-[14px] leading-relaxed text-ink/85">
              {doc.intro.map((para) => (
                <p key={para}>{para}</p>
              ))}
            </div>
          </header>

          <div className="divide-y divide-hair px-5 py-2 sm:px-8">
            {doc.sections.map((section) => (
              <section key={section.id} id={section.id} className="py-6">
                <h2 className="text-[17px] font-extrabold tracking-tight text-ink">{section.heading}</h2>

                {section.paragraphs && (
                  <div className="mt-2.5 space-y-2.5 text-[13.5px] leading-relaxed text-ink/80">
                    {section.paragraphs.map((p) => (
                      <p key={p}>{p}</p>
                    ))}
                  </div>
                )}

                {section.bullets && (
                  <ul className="mt-3 space-y-1.5 pl-4 text-[13.5px] leading-relaxed text-ink/80">
                    {section.bullets.map((b) => (
                      <li key={b} className="list-disc pl-1 marker:text-ink/50">
                        {b}
                      </li>
                    ))}
                  </ul>
                )}

                {section.subsections && (
                  <div className="mt-4 space-y-4">
                    {section.subsections.map((sub) => (
                      <div key={sub.subheading} className="rounded-xl border border-hair bg-paper/45 p-4">
                        <h3 className="text-[14px] font-bold text-ink">{sub.subheading}</h3>
                        {sub.paragraphs && (
                          <div className="mt-1.5 space-y-2 text-[13px] leading-relaxed text-ink/80">
                            {sub.paragraphs.map((sp) => (
                              <p key={sp}>{sp}</p>
                            ))}
                          </div>
                        )}
                        {sub.bullets && (
                          <ul className="mt-2 space-y-1 pl-4 text-[13px] leading-relaxed text-ink/80">
                            {sub.bullets.map((sb) => (
                              <li key={sb} className="list-disc pl-1 marker:text-ink/50">
                                {sb}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            ))}
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-hair bg-paper/55 px-5 py-5 sm:px-8">
            <div className="flex items-center gap-2 text-[12.5px] text-mute">
              <Mail size={14} className="shrink-0 text-ink" />
              <span>
                Questions? Contact <strong className="text-ink">{doc.agencyName}</strong> at{" "}
                <a href={`mailto:${doc.contactEmail}`} className="font-mono font-bold text-ink underline underline-offset-2">
                  {doc.contactEmail}
                </a>
              </span>
            </div>

            <button
              type="button"
              onClick={() => onSwitchDoc(isTerms ? "privacy" : "terms")}
              className="rounded-lg border border-hair bg-white px-3.5 py-2 text-[12px] font-bold text-ink transition hover:border-ink"
            >
              Read {isTerms ? "Privacy Policy" : "Terms of Service"}
            </button>
          </footer>
        </motion.article>
      </div>
    </div>
  );
}
