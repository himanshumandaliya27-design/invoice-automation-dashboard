# Railway Deployment Guide (`invoice-api` + Private `gotenberg`)

## 1. Run Supabase SQL Migration Once

1. Open your Supabase project (`https://mkpkvbhwyitgizljkgfr.supabase.co`) → **SQL Editor → New Query**.
2. Paste and run `backend/sql/001_multi_client_backend.sql`.
3. Confirm `public.google_integrations`, the safe view `public.google_integration_status`, and the strict `owner_id = auth.uid()` policies are created without dropping any existing rows.

## 2. Deploy Private Gotenberg 9 Service

1. In Railway, click **New Service → Docker Image**.
2. Set image to `gotenberg/gotenberg:9-chromium`.
3. Do **NOT** generate a public domain — keep it strictly on Railway private networking.
4. Internal URL from `invoice-api`: `http://gotenberg.railway.internal:3000`.
5. Optional: set Basic Auth flags on Gotenberg and mirror them in `GOTENBERG_BASIC_AUTH_USER` and `GOTENBERG_BASIC_AUTH_PASS` on `invoice-api`.

## 3. Deploy `invoice-api` Service

1. Create a new Railway service pointing to the `backend/` root directory (Railway will pick up `backend/Dockerfile` and `backend/railway.json`).
2. Generate three 64-character hex secrets locally:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
3. Configure every variable from `backend/.env.example` in Railway **Variables**.
4. Generate a public domain for `invoice-api`, then set `BACKEND_URL` and `GOOGLE_REDIRECT_URI` to match it.

## 4. Configure Google Cloud OAuth2

1. In Google Cloud Console, enable **Gmail API** and **Google Drive API**.
2. Create an OAuth 2.0 Web Application client and add the Authorized Redirect URI:
   `https://<your-invoice-api>.up.railway.app/api/v1/auth/google/callback`
3. Add scopes:
   - `https://www.googleapis.com/auth/gmail.send`
   - `https://www.googleapis.com/auth/drive.file`
   - `https://www.googleapis.com/auth/userinfo.email`
4. Set the OAuth consent screen publishing status to **In production** (so refresh tokens do not expire after 7 days).

## 5. Daily Overdue Dunning Cron

- **Default (in-process):** keep `ENABLE_IN_PROCESS_CRON=true` (`DUNNING_CRON_SCHEDULE="0 9 * * *"`, `DUNNING_TIMEZONE="Asia/Kolkata"`).
- **Optional external Railway Cron:** set `ENABLE_IN_PROCESS_CRON=false` and schedule a daily `09:00 Asia/Kolkata` `POST` request to `https://<your-invoice-api>.up.railway.app/internal/cron/dunning` with header `x-cron-secret: <CRON_SECRET>`.

## 6. Post-Deploy Checks

1. `GET /health` returns `{ "status": "ok", "gotenberg": "ok" }`.
2. Call `POST /api/v1/invoices/test-pdf` with a valid Supabase JWT and an INR amount (`36050`) to confirm the `₹` glyph renders cleanly in the generated A4 PDF (no missing box `□`).
3. Confirm two separate Supabase accounts cannot read each other's rows and can both start at `INV/26-27/0001`.
