import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { timingSafeEqualStr } from '../lib/crypto.js';

/**
 * Protects internal cron routes via timing-safe comparison of `x-cron-secret`.
 */
export function verifyCronSecret(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const provided = req.header('x-cron-secret') ?? '';
  if (!provided || !timingSafeEqualStr(provided, env.CRON_SECRET)) {
    res.status(401).json({
      error: 'Unauthorized cron invocation.',
      code: 'CRON_UNAUTHORIZED',
    });
    return;
  }
  next();
}
