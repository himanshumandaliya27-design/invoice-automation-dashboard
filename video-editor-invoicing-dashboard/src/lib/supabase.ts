import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import supabaseConfig from "../../../supabase-config.json";
import { normalizeSupabaseUrl } from "./supabaseMappers";

const envUrl = ((import.meta.env?.VITE_SUPABASE_URL as string | undefined) ?? "").trim();
const envKey = ((import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? "").trim();

export const SUPABASE_PROJECT_URL = normalizeSupabaseUrl(envUrl || supabaseConfig.projectUrl || "");
const SUPABASE_PUBLISHABLE_KEY = (envKey || supabaseConfig.publishableKey || "").trim();

if (!SUPABASE_PROJECT_URL || !SUPABASE_PUBLISHABLE_KEY) {
  throw new Error("Supabase URL or Publishable key is missing. Check supabase-config.json or VITE_SUPABASE_* env vars.");
}

export const supabase: SupabaseClient = createClient(SUPABASE_PROJECT_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export async function signInWithEmail(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw error;
  return data;
}

export async function signUpWithEmail(email: string, password: string, displayName?: string) {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: {
        display_name: (displayName || "Ravi").trim().slice(0, 120),
      },
    },
  });
  if (error) throw error;
  return data;
}

export async function signOutUser() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
