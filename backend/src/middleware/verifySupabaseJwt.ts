import type { NextFunction, Request, Response } from 'express';
import { supabaseAdmin } from '../lib/supabase.js';
import { logger } from '../lib/logger.js';

/**
 * Verifies the Supabase JWT from `Authorization: Bearer <token>` using
 * `supabase.auth.getUser(token)` and attaches `req.user = { id, email }`.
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

  try {
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data?.user?.id) {
      logger.warn('Rejected invalid Supabase JWT', {
        requestId: req.requestId,
        reason: error?.message ?? 'no user',
      });
      res.status(401).json({
        error: 'Session expired or invalid. Please sign in again.',
        code: 'AUTH_INVALID_TOKEN',
      });
      return;
    }

    req.user = {
      id: data.user.id,
      email: data.user.email ?? undefined,
    };
    next();
  } catch (err) {
    logger.error('Unexpected error verifying Supabase JWT', {
      requestId: req.requestId,
      err,
    });
    res.status(500).json({
      error: 'Authentication verification failed.',
      code: 'AUTH_VERIFICATION_ERROR',
    });
  }
}
