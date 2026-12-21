import 'dotenv/config';
import { z } from 'zod';

/**
 * Trims leading/trailing whitespace and strips a matching pair of accidental
 * surrounding single or double quotes often introduced when pasting into Railway.
 */
export function cleanEnvString(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  let value = raw.trim();
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1).trim();
  }
  return value;
}

const cleanUrl = (stripTrailingSlash = true) =>
  z.preprocess(
    (v) => {
      const cleaned = cleanEnvString(v);
      return typeof cleaned === 'string' && stripTrailingSlash
        ? cleaned.replace(/\/+$/, '')
        : cleaned;
    },
    z.string().url()
  );

const cleanRequiredString = (minLen: number) =>
  z.preprocess(cleanEnvString, z.string().min(minLen));

const hex64 = z.preprocess(
  cleanEnvString,
  z.string().regex(/^[0-9a-fA-F]{64}$/, 'Must be a 64-character hex string (32 random bytes)')
);

const optionalString = z
  .preprocess(cleanEnvString, z.string().optional())
  .transform((v) => {
    const trimmed = v?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : undefined;
  });

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  TZ: z.string().default('Asia/Kolkata'),

  FRONTEND_URL: cleanUrl(),
  BACKEND_URL: cleanUrl(),
  CORS_ALLOWED_ORIGINS: z
    .string()
    .min(1)
    .transform((raw) =>
      raw
        .split(',')
        .map((s) => String(cleanEnvString(s)))
        .filter(Boolean)
    ),

  SUPABASE_URL: cleanUrl(),
  SUPABASE_SERVICE_ROLE_KEY: cleanRequiredString(20),

  GEMINI_API_KEY: cleanRequiredString(10),
  GEMINI_MODEL: z.string().default('gemini-4-hydrogen'),

  GOTENBERG_URL: cleanUrl(),
  GOTENBERG_BASIC_AUTH_USER: optionalString,
  GOTENBERG_BASIC_AUTH_PASS: optionalString,

  GOOGLE_CLIENT_ID: cleanRequiredString(10),
  GOOGLE_CLIENT_SECRET: cleanRequiredString(6),
  GOOGLE_REDIRECT_URI: cleanUrl(false),

  TOKEN_ENCRYPTION_KEY: hex64,
  APPROVAL_HMAC_SECRET: hex64,
  CRON_SECRET: hex64,

  ENABLE_IN_PROCESS_CRON: z
    .enum(['true', 'false'])
    .optional()
    .default('true')
    .transform((v) => v === 'true'),
  DUNNING_CRON_SCHEDULE: z.string().default('0 9 * * *'),
  DUNNING_TIMEZONE: z.string().default('Asia/Kolkata'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  console.error(`[FATAL] Invalid environment configuration:\n${details}`);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  FRONTEND_URL: parsed.data.FRONTEND_URL.replace(/\/+$/, ''),
  BACKEND_URL: parsed.data.BACKEND_URL.replace(/\/+$/, ''),
  GOTENBERG_URL: parsed.data.GOTENBERG_URL.replace(/\/+$/, ''),
  SUPABASE_URL: parsed.data.SUPABASE_URL.replace(/\/+$/, ''),
} as const;

export type AppEnv = typeof env;
