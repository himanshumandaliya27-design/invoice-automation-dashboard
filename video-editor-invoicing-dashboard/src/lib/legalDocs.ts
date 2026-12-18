export type LegalDocKey = "privacy" | "terms";

export interface LegalSection {
  id: string;
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  subsections?: {
    subheading: string;
    paragraphs?: string[];
    bullets?: string[];
  }[];
}

export interface LegalDocument {
  key: LegalDocKey;
  title: string;
  subtitle: string;
  agencyName: string;
  effectiveDate: string;
  lastUpdated: string;
  contactEmail: string;
  trialNotice?: {
    badge: string;
    summary: string;
  };
  intro: string[];
  sections: LegalSection[];
}

export function legalHashFor(doc: LegalDocKey): string {
  return doc === "privacy" ? "#/privacy-policy" : "#/terms-of-service";
}

export function parseLegalHash(hash: string): LegalDocKey | null {
  const normalized = String(hash || "").trim().toLowerCase();
  if (normalized === "#/privacy-policy" || normalized === "#privacy-policy") return "privacy";
  if (normalized === "#/terms-of-service" || normalized === "#terms-of-service") return "terms";
  return null;
}

export const PRIVACY_POLICY_DOC: LegalDocument = {
  key: "privacy",
  title: "Privacy Policy",
  subtitle: "CUT/ROOM Invoicing & Workflow Automation Platform",
  agencyName: "Aivora AI",
  effectiveDate: "18 December 2026",
  lastUpdated: "18 December 2026",
  contactEmail: "himanshumandaliya27@gmail.com",
  intro: [
    "At Aivora AI, we believe trust is just as important as the technology we build. When you contact us, become a client, or use a system we develop—including the CUT/ROOM invoicing dashboard and connected workflow automations—you may share information about yourself or your business. We take that responsibility seriously.",
    "This Privacy Policy explains what information we collect, how we use it, when it may be shared across connected infrastructure, and what choices you have.",
  ],
  sections: [
    {
      id: "who-we-are",
      heading: "1. Who We Are",
      paragraphs: [
        'Aivora AI ("Aivora", "we", "us" or "our") is an AI and technology agency that builds and maintains custom business software and automation systems, including:',
        "Aivora AI operates this platform from India for authorized client deployment and evaluation. For any privacy-related questions or data requests, contact us at himanshumandaliya27@gmail.com.",
      ],
      bullets: [
        "AI automation and workflow development (including n8n invoice orchestration).",
        "AI agents, chatbots and business assistants.",
        "Website and web application development (including the CUT/ROOM Studio Ledger).",
        "Custom software, PDF generation pipelines (Gotenberg), and dashboard development.",
        "API integrations and business process automation (Supabase, Google Drive, Gmail, and webhooks).",
        "AI consulting and related technical maintenance services.",
      ],
    },
    {
      id: "where-applies",
      heading: "2. Where This Policy Applies",
      paragraphs: [
        "This policy applies when you sign in to or operate the CUT/ROOM invoicing workspace, submit client or invoice records, trigger connected automation webhooks, contact us regarding proposals or support, or interact with any Aivora-operated service linking to this policy.",
        "It also explains how we handle information when delivering and maintaining automation services on behalf of our clients. Some engagements may include a separate Data Processing Agreement (DPA) or commercial scope sheet; where those documents apply, they should be read alongside this policy.",
      ],
    },
    {
      id: "information-collected",
      heading: "3. Information We May Collect",
      paragraphs: [
        "We collect information that is reasonably necessary to operate the invoicing dashboard, execute requested automations, and provide ongoing maintenance.",
      ],
      subsections: [
        {
          subheading: "A. Information You Share Directly",
          paragraphs: [
            "When you create an account, configure settings, or contact us for support, we may receive:",
          ],
          bullets: [
            "Your name, studio or company name, and workspace notes.",
            "Email address, phone number, or WhatsApp contact details.",
            "Project requirements, feedback, and technical support correspondence.",
            "Brand customization assets such as studio logos, colors, and invoice footer notes.",
          ],
        },
        {
          subheading: "B. Client, Invoice & Workflow Information",
          paragraphs: [
            "When you use the platform to create, update, or automate invoices, you store and process:",
          ],
          bullets: [
            "Client contact records (names, companies, email addresses, mobile numbers, billing addresses, tax rates, and currencies).",
            "Invoice line items, quantities, pricing, discounts, issue dates, custom due dates, statuses, and project context.",
            "Service rate-card presets and payment turnaround metrics.",
            "Webhook URLs and integration configuration details authorized by you to deliver PDFs or email notifications.",
          ],
        },
        {
          subheading: "C. Billing & Commercial Engagement Records",
          paragraphs: [
            "For trial onboarding, setup charges, and monthly maintenance billing between Aivora AI and the client, we retain billing names, invoice records, payment status, and transaction references. Third-party payment providers process payment-card or banking credentials under their own privacy policies; we do not store full payment-card numbers in this dashboard.",
          ],
        },
        {
          subheading: "D. Technical & Security Logs",
          paragraphs: [
            "Our hosting infrastructure, authentication provider (Supabase Auth), and automation runtime (n8n / Gotenberg) may automatically record IP addresses, session timestamps, HTTP request metadata, and error logs strictly as needed for authentication, security monitoring, and debugging.",
          ],
        },
      ],
    },
    {
      id: "how-we-use",
      heading: "4. How We Use Your Information",
      paragraphs: ["We use information strictly for genuine operational, service-delivery, and support purposes, including to:"],
      bullets: [
        "Authenticate studio users cleanly and enforce PostgreSQL Row-Level Security isolation.",
        "Create, store, update, duplicate, export (PDF/CSV/Excel), and delete client records, drafts, and invoices.",
        "Dispatch invoice payloads to your configured n8n webhook and Gotenberg PDF generation container.",
        "Monitor system health during the 10-day evaluation trial and subsequent monthly maintenance periods.",
        "Prevent misuse, unauthorized access, SSRF/loopback abuse, or data loss.",
        "Manage commercial billing, trial status, setup fees, and legal or tax recordkeeping.",
      ],
    },
    {
      id: "ai-and-automation",
      heading: "5. How AI & Automation Systems Handle Information",
      paragraphs: [
        "Depending on the connected workflow modules you enable, invoice and client records may flow through self-hosted or cloud providers of PostgreSQL databases (Supabase), workflow orchestration (n8n), headless HTML-to-PDF rendering (Gotenberg), cloud storage (Google Drive), and AI language models where configured.",
        "We do not use your private client or invoice records to train our own general-purpose AI models. Where an automation workflow calls an external AI API, only the minimum structured fields needed for that task are sent under that provider's enterprise API terms.",
        "Automated workflows and AI-assisted outputs may occasionally produce unexpected formatting or calculations; clients must verify invoice amounts, dates, taxes, and recipient details before final dispatch.",
      ],
    },
    {
      id: "client-controller",
      heading: "6. Information Processed on Behalf of Clients",
      paragraphs: [
        "You retain control over the client lists, recipient emails, and invoice contents you enter into the workspace. Depending on applicable law, you act as the data controller (or Data Fiduciary), while Aivora AI acts as a technology service provider operating the system on your instructions.",
        "You remain responsible for ensuring you have appropriate legal basis, permissions, and notices to store your customers' contact details and send them invoices or payment reminders.",
      ],
    },
    {
      id: "sharing-retention",
      heading: "7. Data Sharing, Retention & Deletion",
      paragraphs: [
        "We never sell or rent your data to advertisers or third-party data brokers. Data is shared only with essential infrastructure sub-processors required to run your workspace (such as Supabase for authentication/storage and your configured n8n/Gotenberg host) or where required by applicable law.",
        "You may delete individual line items, clients, drafts, or finalized invoices directly from the dashboard, or erase all workspace records permanently using the Clear All Data action in Settings. Backups or commercial billing records required for legal compliance may be retained for the statutory period before scheduled deletion.",
      ],
    },
    {
      id: "security-and-rights",
      heading: "8. Security, Rights & Contact",
      paragraphs: [
        "Access to the dashboard requires authenticated credentials backed by Row-Level Security policies, HTTPS transport, and input sanitization (including CSV/Excel formula injection protection). However, no internet transmission is completely immune from risk; safeguard your login credentials and webhook tokens carefully.",
        "You may request access, correction, export, or deletion of personal information held by Aivora AI at any time by writing to himanshumandaliya27@gmail.com. We may update this Privacy Policy from time to time and revise the 'Last updated' date above.",
      ],
    },
  ],
};

export const TERMS_OF_SERVICE_DOC: LegalDocument = {
  key: "terms",
  title: "Terms of Service",
  subtitle: "CUT/ROOM Invoicing & Workflow Automation Platform",
  agencyName: "Aivora AI",
  effectiveDate: "18 December 2026",
  lastUpdated: "18 December 2026",
  contactEmail: "himanshumandaliya27@gmail.com",
  trialNotice: {
    badge: "10-Day Trial · Setup Charge & Monthly Maintenance",
    summary:
      "This software platform and automation setup are provided on a 10-day trial (18 December 2026 – 28 December 2026). To continue production access, hosting, and ongoing support after the 10-day trial expires, the client must pay the agreed one-time Setup Charge and recurring Monthly Maintenance fee.",
  },
  intro: [
    "These Terms of Service govern your access to and use of the CUT/ROOM invoicing application, connected n8n/Gotenberg workflow automations, and related technical services provided by Aivora AI ('Aivora', 'we', 'us', or 'our').",
    "By signing in, evaluating the trial deployment, or using any part of this system, you agree to these Terms on behalf of yourself or the business organization you represent.",
  ],
  sections: [
    {
      id: "trial-and-commercials",
      heading: "1. 10-Day Trial Period, Setup Charge & Monthly Maintenance",
      paragraphs: [
        "Aivora AI is providing this customized invoicing dashboard and automation stack strictly on a 10-day evaluation trial starting on the Effective Date (18 December 2026) and ending on 28 December 2026.",
        "During the 10-day trial, the client may test creating, updating, exporting, and deleting invoices, client records, and connected webhooks. Continued commercial use after day 10 is conditional upon prompt settlement of the commercial fees below:",
      ],
      bullets: [
        "One-Time Setup Charge: Payable upon completion or acceptance of the 10-day trial to unlock permanent production handover, workflow configuration, and deployment.",
        "Monthly Maintenance Fee: Recurring monthly fee covering system uptime monitoring, Docker/n8n/Gotenberg maintenance, Supabase schema updates, minor bug fixes, and technical support.",
        "Non-Payment & Trial Expiry: If the Setup Charge or any subsequent Monthly Maintenance invoice remains unpaid past its due date, Aivora AI reserves the right to pause, restrict, or suspend dashboard access and automated webhook workflows until full payment is cleared.",
      ],
    },
    {
      id: "scope-of-service",
      heading: "2. Scope of Platform & Connected Integrations",
      paragraphs: [
        "The platform provides client management, itemized invoice creation and editing, customized issue/due date controls, INR/USD/EUR/GBP currency conversion summaries, PDF/CSV/Excel exports, and integration with your designated Supabase project and n8n/Gotenberg automation endpoints.",
        "Customizations, new feature modules, API credentials, or third-party cloud hosting upgrades outside the agreed maintenance scope require a separate written estimate or change order.",
      ],
    },
    {
      id: "client-responsibilities",
      heading: "3. Client Responsibilities & Financial Verification",
      paragraphs: [
        "You are responsible for keeping login credentials confidential, managing authorized user access, and verifying every invoice before finalizing or dispatching it to customers.",
      ],
      bullets: [
        "Accuracy Check: Always confirm client email addresses, billing details, tax rates, discounts, currency selections (INR, USD, EUR, GBP), and custom issue/due dates.",
        "Tax & Regulatory Compliance: Aivora AI provides software tools only and does not offer accounting, GST/VAT, or legal tax advice. You are solely responsible for statutory tax compliance on invoices you issue.",
        "Lawful Use: You agree not to use the platform for spam, fraudulent billing, unauthorized credential harvesting, or unlawful content.",
      ],
    },
    {
      id: "data-and-clear-action",
      heading: "4. Your Business Data & Deletion Controls",
      paragraphs: [
        "You retain ownership of the customer profiles, pricing presets, notes, and invoice records you input into the platform. You may export client data (CSV/Excel), download invoice PDFs, delete individual records, or wipe all workspace records via the in-app Clear All Data feature at any time.",
        "Deleted records cannot be automatically recovered once wiped from the live Supabase database unless separate database backups were enabled on your Supabase plan.",
      ],
    },
    {
      id: "intellectual-property",
      heading: "5. Intellectual Property & Licensing",
      paragraphs: [
        "Until the agreed one-time Setup Charge and all due fees are paid in full, all application source code, UI architecture, Supabase schema templates, and n8n automation workflows remain the exclusive intellectual property of Aivora AI, licensed solely for limited 10-day trial evaluation.",
        "Upon full payment of the Setup Charge and while Monthly Maintenance remains active in good standing, Aivora AI grants the client a non-exclusive license to operate the deployed workspace for its internal business operations according to the agreed commercial terms.",
      ],
    },
    {
      id: "third-party-services",
      heading: "6. Third-Party Services & AI Limitations",
      paragraphs: [
        "System functionality depends in part on third-party services such as Supabase, self-hosted or cloud n8n, Gotenberg, Google Drive/Gmail, and optional AI APIs. Aivora AI is not liable for outages, rate limits, quota exhaustion, or policy changes imposed by external service providers.",
        "Where AI or automated rules generate content or sync invoice statuses, outputs are provided as productivity aids and must be reviewed by a human before financial reliance.",
      ],
    },
    {
      id: "warranty-liability",
      heading: "7. Disclaimer & Limitation of Liability",
      paragraphs: [
        "The platform is provided on an 'as is' and 'as available' basis during both the 10-day trial and ongoing maintenance periods. To the maximum extent permitted by law, Aivora AI disclaims implied warranties of merchantability or fitness for a particular purpose.",
        "To the fullest extent permitted by applicable law, Aivora AI's aggregate liability arising out of or relating to the platform or services shall not exceed the total fees actually paid by the client to Aivora AI in the preceding one (1) month of maintenance (or INR 1,000 during the free trial).",
      ],
    },
    {
      id: "termination-law",
      heading: "8. Termination, Governing Law & Contact",
      paragraphs: [
        "Either party may discontinue Monthly Maintenance with 15 days' written notice prior to the next billing cycle. Aivora AI may immediately suspend access upon breach of these Terms or non-payment after the 10-day trial.",
        "These Terms are governed by the laws of India, without regard to conflict-of-law principles. For billing, trial activation, setup charges, maintenance renewals, or legal questions, contact Aivora AI at himanshumandaliya27@gmail.com.",
      ],
    },
  ],
};

export const LEGAL_DOCS: Record<LegalDocKey, LegalDocument> = {
  privacy: PRIVACY_POLICY_DOC,
  terms: TERMS_OF_SERVICE_DOC,
};
