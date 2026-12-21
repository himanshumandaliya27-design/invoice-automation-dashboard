import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';

const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
const isOpaqueSecretKey = serviceRoleKey.startsWith('sb_secret_');

/**
 * Custom fetch wrapper ensuring:
 * 1. No browser User-Agent header is ever forwarded to Supabase.
 * 2. New `sb_secret_...` keys are sent strictly via the `apikey` header,
 *    never as `Authorization: Bearer sb_secret_...`.
 *    (User JWTs sent by `supabaseAdmin.auth.getUser(token)` remain untouched.)
 */
const supabaseServerFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.delete('user-agent');

  if (!headers.has('apikey')) {
    headers.set('apikey', serviceRoleKey);
  }

  if (isOpaqueSecretKey) {
    const auth = headers.get('authorization');
    if (auth && auth.trim() === `Bearer ${serviceRoleKey}`) {
      headers.delete('authorization');
    }
  }

  return fetch(input, {
    ...init,
    headers,
  });
};

/**
 * Server-side Supabase admin client using service_role / secret key.
 * NEVER import or expose this in frontend code.
 * Every query MUST still explicitly filter by the verified owner_id.
 */
export const supabaseAdmin = createClient(env.SUPABASE_URL, serviceRoleKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
  global: {
    fetch: supabaseServerFetch,
  },
});

export function getSupabaseKeyKind(): 'sb_secret' | 'legacy_jwt' | 'other' {
  if (isOpaqueSecretKey) return 'sb_secret';
  if (serviceRoleKey.split('.').length === 3) return 'legacy_jwt';
  return 'other';
}
