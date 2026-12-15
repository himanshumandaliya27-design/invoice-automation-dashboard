import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const rulesPath = path.resolve(process.cwd(), "firestore.rules");
const blueprintPath = path.resolve(process.cwd(), "firebase-blueprint.json");

const rules = fs.readFileSync(rulesPath, "utf8");
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, "utf8")) as {
  entities: Record<string, { required?: string[] }>;
  firestore: Record<string, { schema: { $ref: string } }>;
};

test("firestore.rules starts with global default-deny catch-all and rules_version 2", () => {
  assert.ok(rules.includes("rules_version = '2';"));
  assert.ok(rules.includes("match /{document=**} {\n      allow read, write: if false;\n    }"));
});

test("every blueprint collection is matched and enforces verified owner isolation", () => {
  const paths = Object.keys(blueprint.firestore);
  assert.deepEqual(paths, [
    "/users/{userId}",
    "/users/{userId}/clients/{clientId}",
    "/users/{userId}/presets/{presetId}",
    "/users/{userId}/invoices/{invoiceId}",
  ]);
  assert.ok(rules.includes("match /users/{userId}"));
  assert.ok(rules.includes("match /clients/{clientId}"));
  assert.ok(rules.includes("match /presets/{presetId}"));
  assert.ok(rules.includes("match /invoices/{invoiceId}"));
  assert.ok(rules.includes("request.auth.token.email_verified == true"));
  assert.ok(!rules.includes("allow list: if isSignedIn();"));
  assert.ok(!rules.includes("allow read: if isSignedIn();"));
});

test("Dirty Dozen invariants are enforced in firestore.rules", () => {
  // 1-3: Verified owner isolation & query enforcement
  assert.ok(rules.includes("allow list: if isVerifiedOwner(userId) && resource.data.ownerId == request.auth.uid;"));
  // 4-5: Owner matching & shadow field protection via hasOnly
  assert.ok(rules.includes("data.ownerId == request.auth.uid"));
  assert.ok(rules.includes("data.keys().hasOnly("));
  // 6: Path ID hardening
  assert.ok(rules.includes("id.matches('^[a-zA-Z0-9_\\\\-]+$')"));
  // 7: Referential integrity on invoice creation
  assert.ok(rules.includes("exists(/databases/$(database)/documents/users/$(userId)/clients/$(incoming().client_id))"));
  // 8: Server timestamp enforcement
  assert.ok(rules.includes("incoming().createdAt == request.time"));
  assert.ok(rules.includes("incoming().updatedAt == request.time"));
  // 9: Immutable fields on update
  assert.ok(rules.includes("incoming().ownerId == existing().ownerId"));
  assert.ok(rules.includes("incoming().createdAt == existing().createdAt"));
  assert.ok(rules.includes("incoming().idempotency_key == existing().idempotency_key"));
  // 10-11: Terminal paid state locking and draft-only deletion
  assert.ok(rules.includes("existing().status != 'paid'"));
  assert.ok(rules.includes("existing().status == 'draft'"));
  // 12: Bounded arrays and logo payload size
  assert.ok(rules.includes("data.line_items.size() >= 1 && data.line_items.size() <= 50"));
  assert.ok(rules.includes("s.logoDataUrl.size() <= 200000"));
});
