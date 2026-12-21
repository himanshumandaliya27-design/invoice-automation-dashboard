# React Dashboard Integration Guide

This patch connects the existing Vite + React + Netlify dashboard to the new multi-client Railway backend (`backend/`) using **Supabase Auth JWTs** only.

## 1. Environment Variables (Netlify + Local `.env`)

Add:

```env
VITE_BACKEND_URL=https://your-invoice-api.up.railway.app
```

Remove all legacy webhook environment variables and browser settings referencing `VITE_WEBHOOK_URL`, custom API-key headers, or `localStorage`-stored auth tokens.

## 2. Copy the Typed API Helper

Copy `frontend-patch/src/lib/backendApi.ts` to `video-editor-invoicing-dashboard/src/lib/backendApi.ts` and update its `supabase` import path to match your existing client file (e.g. `./supabase`).

Use `BackendApiError` in your UI handlers:
- `err.isUnauthorized` (`401`): prompt the user to sign in again.
- `err.isGoogleNotConnected` (`409` / `GOOGLE_NOT_CONNECTED`): display a clear button linking to **Settings → Google Gmail & Drive**.

## 3. Sync "Bank / Blank / Minimalist" Across Every Account

- Remove any `localStorage`-only storage for bank fields, `template_mode`, or feature visibility flags.
- Remove any hardcoded owner email checks or admin conditionals hiding the **Bank / Blank** selector.
- Load and save `bank_*` fields, `invoice_style.template_mode` (`'blank' | 'bank_proforma' | 'minimalist'`), and `invoice_style.show_bank_details` exclusively via:
  - `await backendApi.getSettings()` on Settings/Dashboard mount.
  - `await backendApi.updateSettings({ ... })` on Save.
- Always render the **Bank / Blank / Minimalist** selector for every signed-in user even when bank fields are empty.

## 4. Add "Google Gmail & Drive" Card in Settings

- On mount, call `backendApi.getGoogleStatus()`.
- If `connected === false`: show **Connect Gmail & Drive** button:
  ```ts
  const { authUrl } = await backendApi.connectGoogle();
  window.location.href = authUrl;
  ```
- If `connected === true`: show a Connected badge, `googleEmail`, editable `gdriveFolderId` input calling `backendApi.updateGoogleFolder(folderId)`, and **Disconnect** button calling `backendApi.disconnectGoogle()`.
- Read `?google=connected` (or `denied`, `missing_refresh_token`, `invalid_state`, `error`) on `/settings` return to show a toast notification and clean the query param.

## 5. Wire Create Invoice & Draft Promotion

- **Save Draft:** Insert new drafts with `owner_id: session.user.id` and persist a deterministic `idempotency_key` on the draft row. When updating an existing draft (`currentDraftId`), call `.update(...)` by `invoice_id` instead of `.insert(...)`.
- **Send Invoice:** Call `backendApi.createInvoice(...)`:
  - Pass `invoice_id: currentDraftId` when promoting an existing draft.
  - Pass `idempotency_key`, full `client` (`client_id`, `name`, `email`, `company`, `phone`, `address`), `invoice_meta`, and `line_items`.
- **Pending Approval rows:** When `invoice.status === 'Pending Approval'`, show:
  - **Approve & Send** → `await backendApi.approveInvoice(invoice.invoice_id)`
  - **Decline** → `await backendApi.rejectInvoice(invoice.invoice_id)`
