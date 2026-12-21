import type { NextFunction, Request, Response } from 'express';
import { createRemoteJWKSet, errors as joseErrors, jwtVerify } from 'jose';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { getSupabaseKeyKind, supabaseAdmin } from '../lib/supabase.js';

const EXPECTED_ISSUER = `${env.SUPABASE_URL}/auth/v1`;
const SUPABASE_JWKS_URL = new URL(`${EXPECTED_ISSUER}/.well-known/jwks.json`);
const remoteJwks = createRemoteJWKSet(SUPABASE_JWKS_URL);

interface SafeJwtMeta {
  jwtAlg: string | null;
  jwtKid: string | null;
  jwtIss: string | null;
  jwtAud: string | string[] | null;
  jwtRole: string | null;
  jwtExp: number | null;
}

/**
 * Decodes JWT header & payload strictly for diagnostic logging (never for auth decisions).
 */
function inspectJwtMeta(token: string): SafeJwtMeta {
  const empty: SafeJwtMeta = {
    jwtAlg: null,
    jwtKid: null,
    jwtIss: null,
    jwtAud: null,
    jwtRole: null,
    jwtExp: null,
  };
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1]) return empty;
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    return {
      jwtAlg: typeof header.alg === 'string' ? header.alg : null,
      jwtKid: typeof header.kid === 'string' ? header.kid : null,
      jwtIss: typeof payload.iss === 'string' ? payload.iss : null,
      jwtAud:
        typeof payload.aud === 'string' || Array.isArray(payload.aud)
          ? (payload.aud as string | string[])
          : null,
      jwtRole: typeof payload.role === 'string' ? payload.role : null,
      jwtExp: typeof payload.exp === 'number' ? payload.exp : null,
    };
  } catch {
    return empty;
  }
}

function isExplicitTokenRejection(message: string, code?: string): boolean {
  const msg = message.toLowerCase();
  const c = (code ?? '').toLowerCase();
  return (
    c === 'session_not_found' ||
    c === 'user_not_found' ||
    c === 'user_banned' ||
    c === 'bad_jwt' ||
    msg.includes('session from session_id claim in jwt does not exist') ||
    msg.includes('user from sub claim in jwt does not exist') ||
    msg.includes('user is banned') ||
    msg.includes('token is expired') ||
    msg.includes('jwt expired') ||
    msg.includes('signature is invalid') ||
    msg.includes('invalid jwt') ||
    msg.includes('missing sub claim')
  );
}

function isServerApiKeyOrUpstreamError(message: string, status?: number): boolean {
  const msg = message.toLowerCase();
  if (typeof status === 'number' && status >= 500) return true;
  return (
    msg.includes('invalid api key') ||
    msg.includes('no api key') ||
    msg.includes('apikey') ||
    msg.includes('api key') ||
    msg.includes('wrong key') ||
    msg.includes('unregistered api key') ||
    msg.includes('fetch failed') ||
    msg.includes('network')
  );
}

function isJoseTokenValidationError(err: unknown): boolean {
  return (
    err instanceof joseErrors.JWTExpired ||
    err instanceof joseErrors.JWTClaimValidationFailed ||
    err instanceof joseErrors.JWTInvalid ||
    err instanceof joseErrors.JWSSignatureVerificationFailed ||
    err instanceof joseErrors.JWSInvalid ||
    err instanceof joseErrors.JOSEAlgNotAllowed
  );
}

/**
 * Verifies the Supabase JWT from `Authorization: Bearer <token>`:
 * 1. Calls `supabaseAdmin.auth.getUser(token)` explicitly passing the token.
 * 2. If `getUser` fails due to a non-revocation/server/API-key/transport issue,
 *    verifies the asymmetric ES256/RS256 token directly against Supabase's JWKS
 *    (`issuer` = `${SUPABASE_URL}/auth/v1`, `audience` = `'authenticated'`).
 *
 * Routes MUST always take `ownerId` from `req.user.id`, never from request bodies.
 */
export async function verifySupabaseJwt(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Authentication required. Missing Bearer token.',
      code: 'AUTH_MISSING_TOKEN',
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({
      error: 'Authentication required. Empty Bearer token.',
      code: 'AUTH_EMPTY_TOKEN',
    });
    return;
  }

  const jwtMeta = inspectJwtMeta(token);
  const keyKind = getSupabaseKeyKind();

  let supabaseErrorStatus: number | undefined;
  let supabaseErrorMessage: string | undefined;
  let supabaseErrorCode: string | undefined;
  let getUserThrown = false;

  try {
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (!error && data?.user?.id) {
      req.user = {
        id: data.user.id,
        email: data.user.email ?? undefined,
      };
      next();
      return;
    }

    supabaseErrorStatus =
      typeof (error as { status?: unknown } | null)?.status === 'number'
        ? (error as { status: number }).status
        : undefined;
    supabaseErrorCode =
      typeof (error as { code?: unknown } | null)?.code === 'string'
        ? (error as { code: string }).code
        : undefined;
    supabaseErrorMessage = error?.message ?? 'no user returned';
  } catch (err) {
    getUserThrown = true;
    supabaseErrorMessage = err instanceof Error ? err.message : String(err);
  }

  const diagBase = {
    requestId: req.requestId,
    supabaseErrorStatus: supabaseErrorStatus ?? null,
    supabaseErrorCode: supabaseErrorCode ?? null,
    supabaseErrorMessage: supabaseErrorMessage ?? null,
    jwtAlg: jwtMeta.jwtAlg,
    jwtKid: jwtMeta.jwtKid,
    jwtIss: jwtMeta.jwtIss,
    expectedSupabaseUrl: env.SUPABASE_URL,
    keyKind,
  };

  // Never bypass explicit user revocation, ban, expiry, or bad JWT errors from Supabase Auth.
  if (
    !getUserThrown &&
    supabaseErrorMessage &&
    isExplicitTokenRejection(supabaseErrorMessage, supabaseErrorCode)
  ) {
    logger.warn('Rejected invalid Supabase JWT', {
      reason: 'supabase_explicit_token_rejection',
      ...diagBase,
    });
    res.status(401).json({
      error: 'Session expired or invalid. Please sign in again.',
      code: 'AUTH_INVALID_TOKEN',
    });
    return;
  }

  // Verify asymmetric Supabase JWTs (ES256 / RS256) directly against the project JWKS endpoint
  // when getUser(token) fails due to server API key format, network, or Node auth-js quirks.
  try {
    const { payload } = await jwtVerify(token, remoteJwks, {
      issuer: EXPECTED_ISSUER,
      audience: 'authenticated',
      algorithms: ['ES256', 'RS256'],
    });

    if (typeof payload.sub !== 'string' || !payload.sub.trim()) {
      logger.warn('Rejected Supabase JWT without sub claim after JWKS verification', {
        reason: 'jwks_missing_sub',
        ...diagBase,
      });
      res.status(401).json({
        error: 'Session expired or invalid. Please sign in again.',
        code: 'AUTH_INVALID_TOKEN',
      });
      return;
    }

    logger.warn('Supabase JWT verified via JWKS fallback after getUser failure', {
      reason: 'getuser_failed_jwks_succeeded',
      ...diagBase,
    });

    req.user = {
      id: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
    };
    next();
    return;
  } catch (jwksErr) {
    const jwksErrorCode =
      typeof (jwksErr as { code?: unknown } | null)?.code === 'string'
        ? (jwksErr as { code: string }).code
        : null;
    const jwksErrorMessage = jwksErr instanceof Error ? jwksErr.message : String(jwksErr);

    const serverSideFailure =
      !isJoseTokenValidationError(jwksErr) &&
      (getUserThrown ||
        (supabaseErrorMessage
          ? isServerApiKeyOrUpstreamError(supabaseErrorMessage, supabaseErrorStatus)
          : false));

    if (serverSideFailure) {
      logger.error('Supabase JWT verification failed due to server/upstream configuration', {
        reason: 'server_auth_verification_error',
        jwksErrorCode,
        jwksErrorMessage,
        ...diagBase,
      });
      res.status(500).json({
        error: 'Authentication verification failed on the server.',
        code: 'AUTH_VERIFICATION_ERROR',
      });
      return;
    }

    logger.warn('Rejected invalid Supabase JWT', {
      reason: 'getuser_and_jwks_rejected',
      jwksErrorCode,
      jwksErrorMessage,
      ...diagBase,
    });
    res.status(401).json({
      error: 'Session expired or invalid. Please sign in again.',
      code: 'AUTH_INVALID_TOKEN',
    });
  }
}
