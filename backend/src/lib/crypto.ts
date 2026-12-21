import crypto from 'node:crypto';

const AES_ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;

function getEncryptionKeyBuffer(hexKey: string): Buffer {
  const buf = Buffer.from(hexKey, 'hex');
  if (buf.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes');
  }
  return buf;
}

/**
 * Encrypts a UTF-8 secret with AES-256-GCM.
 * Output format: base64(iv):base64(authTag):base64(ciphertext)
 */
export function encryptSecret(plaintext: string, hexKey: string): string {
  const key = getEncryptionKeyBuffer(hexKey);
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(AES_ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * Decrypts a secret produced by encryptSecret().
 */
export function decryptSecret(payload: string, hexKey: string): string {
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted payload');
  }
  const [ivB64, tagB64, ciphertextB64] = parts as [string, string, string];
  const key = getEncryptionKeyBuffer(hexKey);
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(tagB64, 'base64');
  const ciphertext = Buffer.from(ciphertextB64, 'base64');

  const decipher = crypto.createDecipheriv(AES_ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Computes a base64url HMAC-SHA256 signature.
 */
export function hmacSign(message: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(message, 'utf8').digest('base64url');
}

/**
 * Constant-time string comparison using crypto.timingSafeEqual.
 */
export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies an HMAC-SHA256 signature in constant time.
 */
export function hmacVerify(message: string, signature: string, secret: string): boolean {
  if (!signature) return false;
  const expected = hmacSign(message, secret);
  return timingSafeEqualStr(expected, signature);
}

export interface OAuthStatePayload {
  ownerId: string;
  nonce: string;
  exp: number;
}

/**
 * Encodes and HMAC-signs a Google OAuth state token valid for ttlMs (default 10m).
 */
export function signOAuthState(
  ownerId: string,
  secret: string,
  ttlMs = 10 * 60 * 1000
): string {
  const payload: OAuthStatePayload = {
    ownerId,
    nonce: crypto.randomBytes(16).toString('hex'),
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacSign(encoded, secret);
  return `${encoded}.${sig}`;
}

/**
 * Verifies and parses a signed Google OAuth state token.
 */
export function verifyOAuthState(state: string, secret: string): OAuthStatePayload | null {
  const parts = state.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts as [string, string];
  if (!hmacVerify(encoded, sig, secret)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as OAuthStatePayload;
    if (
      !parsed ||
      typeof parsed.ownerId !== 'string' ||
      typeof parsed.nonce !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export type ApprovalAction = 'approve' | 'reject';

function approvalCanonicalMessage(invoiceId: string, action: ApprovalAction, exp: number): string {
  return `hitl:${invoiceId}:${action}:${exp}`;
}

/**
 * Signs an email approval link payload valid for 72 hours by default.
 */
export function signApprovalAction(
  invoiceId: string,
  action: ApprovalAction,
  secret: string,
  ttlMs = 72 * 60 * 60 * 1000
): { exp: number; sig: string } {
  const exp = Date.now() + ttlMs;
  const sig = hmacSign(approvalCanonicalMessage(invoiceId, action, exp), secret);
  return { exp, sig };
}

/**
 * Verifies an email approval action signature and expiration timestamp.
 */
export function verifyApprovalAction(
  invoiceId: string,
  action: ApprovalAction,
  exp: number,
  sig: string,
  secret: string
): boolean {
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  return hmacVerify(approvalCanonicalMessage(invoiceId, action, exp), sig, secret);
}
