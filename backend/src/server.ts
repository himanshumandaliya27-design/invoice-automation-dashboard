import crypto from 'node:crypto';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import cron from 'node-cron';
import { env } from './config/env.js';
import { runDunningJob } from './jobs/dunningJob.js';
import { logger } from './lib/logger.js';
import { errorHandler, HttpError } from './middleware/errorHandler.js';
import { cronRouter } from './routes/cron.js';
import { googleAuthRouter } from './routes/googleAuth.js';
import { healthRouter } from './routes/health.js';
import { invoicesRouter } from './routes/invoices.js';
import { settingsRouter } from './routes/settings.js';

const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

const allowedOrigins = new Set(env.CORS_ALLOWED_ORIGINS);
app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser requests (health checks, Railway cron, server-to-server)
      if (!origin) {
        callback(null, true);
        return;
      }
      if (allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      callback(new HttpError(403, 'CORS_ORIGIN_DENIED', `Origin "${origin}" is not allowed.`));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-cron-secret'],
    credentials: false,
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '200kb' }));

app.use((req, _res, next) => {
  req.requestId = crypto.randomUUID();
  next();
});

app.use('/', healthRouter);
app.use('/api/v1/auth/google', googleAuthRouter);
app.use('/api/v1/settings', settingsRouter);
app.use('/api/v1/invoices', invoicesRouter);
app.use('/internal/cron', cronRouter);

app.use((_req, _res, next) => {
  next(new HttpError(404, 'ROUTE_NOT_FOUND', 'Endpoint not found.'));
});

app.use(errorHandler);

const server = app.listen(env.PORT, '0.0.0.0', () => {
  logger.info('CUT/ROOM Invoice API started', {
    port: env.PORT,
    nodeEnv: env.NODE_ENV,
    cronEnabled: env.ENABLE_IN_PROCESS_CRON,
    cronSchedule: env.DUNNING_CRON_SCHEDULE,
    timezone: env.DUNNING_TIMEZONE,
  });
});

let scheduledTask: cron.ScheduledTask | null = null;
if (env.ENABLE_IN_PROCESS_CRON) {
  scheduledTask = cron.schedule(
    env.DUNNING_CRON_SCHEDULE,
    () => {
      void runDunningJob().catch((err) => {
        logger.error('Scheduled dunning job failed', { err });
      });
    },
    { timezone: env.DUNNING_TIMEZONE }
  );
  logger.info('Registered in-process overdue dunning cron', {
    schedule: env.DUNNING_CRON_SCHEDULE,
    timezone: env.DUNNING_TIMEZONE,
  });
}

function shutdown(signal: string): void {
  logger.info(`Received ${signal}; shutting down gracefully`);
  if (scheduledTask) {
    scheduledTask.stop();
  }
  server.close(() => {
    logger.info('HTTP server closed');
    process.exit(0);
  });
  setTimeout(() => {
    logger.error('Forced shutdown timeout reached');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
