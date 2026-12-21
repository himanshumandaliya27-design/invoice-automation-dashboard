import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { logger } from '../lib/logger.js';

export class HttpError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class GoogleNotConnectedError extends HttpError {
  constructor(message = 'Google Gmail & Drive not connected. Please reconnect Google in Settings.') {
    super(409, 'GOOGLE_NOT_CONNECTED', message);
    this.name = 'GoogleNotConnectedError';
  }
}

/**
 * Express 4/5 centralized error handler. Never leaks stack traces in production.
 */
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (res.headersSent) return;

  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Validation failed.',
      code: 'VALIDATION_ERROR',
      details: err.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    });
    return;
  }

  if (err instanceof HttpError) {
    if (err.statusCode >= 500) {
      logger.error('Handled server HttpError', {
        requestId: req.requestId,
        code: err.code,
        statusCode: err.statusCode,
        message: err.message,
      });
    }
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.details !== undefined ? { details: err.details } : {}),
    });
    return;
  }

  logger.error('Unhandled API error', {
    requestId: req.requestId,
    method: req.method,
    path: req.path,
    err,
  });

  const isProd = process.env.NODE_ENV === 'production';
  res.status(500).json({
    error: isProd
      ? 'Internal server error.'
      : err instanceof Error
        ? err.message
        : 'Unknown server error.',
    code: 'INTERNAL_ERROR',
  });
}
