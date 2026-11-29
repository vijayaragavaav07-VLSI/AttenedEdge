import { createClient } from "@supabase/supabase-js";

const envUrl = import.meta.env.VITE_SUPABASE_URL || "";
const envAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || "";

export const isSupabaseConfigured = Boolean(
  envUrl &&
  envAnonKey &&
  !envUrl.includes("your-project") &&
  !envAnonKey.includes("your-anon-key")
);

// Fallback or real client
export const supabase = isSupabaseConfigured
  ? createClient(envUrl, envAnonKey)
  : createClient("https://attendedge-supabase.supabase.co", "anon-key-placeholder");

export interface AuthState {
  user: {
    id: string;
    email: string;
    fullName: string;
    role: string;
    isDemo?: boolean;
  } | null;
  loading: boolean;
}
