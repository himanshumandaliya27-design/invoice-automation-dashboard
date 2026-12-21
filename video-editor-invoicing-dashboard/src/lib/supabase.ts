import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import supabaseConfig from "../../../supabase-config.json";
import { normalizeSupabaseUrl } from "./supabaseMappers";

const envUrl = ((import.meta.env?.VITE_SUPABASE_URL as string | undefined) ?? "").trim();
const envKey = (
  (import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ??
  (import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined) ??
  ""
).trim();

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
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;
  return data;
}

export async function signUpWithEmail(email: string, password: string, displayName?: string) {
  const redirectTo = typeof window !== "undefined" ? window.location.origin : undefined;
  const { data, error } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      emailRedirectTo: redirectTo,
      data: {
        display_name: (displayName || "Studio").trim().slice(0, 120),
      },
    },
  });
  if (error) throw error;
  return data;
}

export async function requestPasswordReset(email: string) {
  const redirectTo = typeof window !== "undefined" ? window.location.origin : undefined;
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo,
  });
  if (error) throw error;
}

export async function verifyRecoveryOtp(email: string, token: string) {
  const { data, error } = await supabase.auth.verifyOtp({
    email: email.trim().toLowerCase(),
    token: token.trim(),
    type: "recovery",
  });
  if (error) throw error;
  return data;
}

export async function updateUserPassword(newPassword: string) {
  const { data, error } = await supabase.auth.updateUser({
    password: newPassword,
  });
  if (error) throw error;
  return data;
}

export async function resendSignupConfirmation(email: string) {
  const redirectTo = typeof window !== "undefined" ? window.location.origin : undefined;
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: email.trim().toLowerCase(),
    options: {
      emailRedirectTo: redirectTo,
    },
  });
  if (error) throw error;
}

export async function signOutUser() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
