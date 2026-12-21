import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    include: ['src/**/*.test.ts'],
    env: {
      NODE_ENV: 'test',
      PORT: '3000',
      FRONTEND_URL: 'https://example.netlify.app',
      BACKEND_URL: 'https://api.example.railway.app',
      CORS_ALLOWED_ORIGINS: 'https://example.netlify.app',
      SUPABASE_URL: 'https://test-project.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key-placeholder-0000',
      GEMINI_API_KEY: 'test-gemini-api-key-placeholder',
      GEMINI_MODEL: 'gemini-4-hydrogen',
      GOTENBERG_URL: 'http://gotenberg.railway.internal:3000',
      GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'test-client-secret',
      GOOGLE_REDIRECT_URI: 'https://api.example.railway.app/api/v1/auth/google/callback',
      TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      APPROVAL_HMAC_SECRET: 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
      CRON_SECRET: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      ENABLE_IN_PROCESS_CRON: 'false',
    },
  },
});
