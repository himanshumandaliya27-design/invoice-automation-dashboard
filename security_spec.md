# Firestore Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Data Invariants
1. **Strict Owner Isolation (PII Protection):** Every workspace, client record (containing email, mobile number, and street address), service preset, and invoice lives under `/users/{userId}` and is readable and writable ONLY by the authenticated, email-verified user whose `request.auth.uid == userId`.
2. **Master Gate Consistency:** Subcollections (`/clients`, `/presets`, `/invoices`) verify that the parent `/users/{userId}` workspace document exists and is owned by `request.auth.uid`.
3. **Referential Integrity on Invoice Creation:** Every invoice created under `/users/{userId}/invoices/{invoiceId}` must reference an existing client document at `/users/{userId}/clients/{client_id}`.
4. **Immutable Ownership & Timestamps:** `ownerId`, `createdAt`, and invoice `idempotency_key` can never be altered after creation. `createdAt` and `updatedAt` must equal `request.time`.
5. **Terminal State Locking:** Once an invoice reaches `status == "paid"`, no further updates or deletions are allowed. Only `draft` invoices may be deleted.
6. **Bounded Payloads & Strict Allowlists:** Every string, number, list (`line_items.size() <= 50`), and document ID (`^[a-zA-Z0-9_\-]+$`, max 128 chars) is strictly bounded; shadow/ghost fields are rejected via `hasOnly`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read:** Unauthenticated `get`/`list` on `/users/u1/clients/cli_1` -> `PERMISSION_DENIED`.
2. **Unverified Email Write:** Signed-in user with `email_verified: false` creating `/users/u1` -> `PERMISSION_DENIED`.
3. **Cross-Tenant PII Read:** User `u2` reading `/users/u1/clients/cli_1` -> `PERMISSION_DENIED`.
4. **Owner Spoofing:** User `u1` creating `/users/u1/clients/cli_1` with `ownerId: "u2"` -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection:** User `u1` creating a client with extra field `isAdmin: true` -> `PERMISSION_DENIED`.
6. **ID Poisoning:** Creating a document with an oversized or non-alphanumeric ID (`../admin` or 200-char ID) -> `PERMISSION_DENIED`.
7. **Orphaned Invoice:** Creating an invoice referencing a non-existent `client_id: "cli_missing"` -> `PERMISSION_DENIED`.
8. **Backdated Timestamp Forgery:** Creating a client with a client-supplied past `createdAt` instead of `serverTimestamp()` -> `PERMISSION_DENIED`.
9. **Immutable Field Mutation:** Updating an invoice to alter `ownerId`, `createdAt`, or `idempotency_key` -> `PERMISSION_DENIED`.
10. **Terminal Paid State Tampering:** Attempting to update `status` or `discount` on an invoice whose `existing().status == "paid"` -> `PERMISSION_DENIED`.
11. **Issued Invoice Deletion:** Attempting to `delete` an invoice whose `status == "sent"` or `"paid"` -> `PERMISSION_DENIED`.
12. **Array / Payload Exhaustion:** Creating an invoice with 51+ `line_items`, invalid element types (`line_items: ["not-a-map"]`), or a 500KB `logoDataUrl` -> `PERMISSION_DENIED`.
