import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && key);

export const supabase = createClient(url || "http://localhost", key || "missing-key");

/** Unwrap a Supabase response: return data or throw with a readable message. */
export function must<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(friendlyError(res.error.message));
  return res.data;
}

export function friendlyError(message: string): string {
  if (message.includes("SLOT_TAKEN")) return "Sorry, that time was just taken. Please choose another.";
  if (message.includes("foreign key")) return "This record is still in use (appointments or invoices).";
  return message;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
