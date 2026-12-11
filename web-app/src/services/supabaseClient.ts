import { createClient } from "@supabase/supabase-js";

const cleanEnv = (val?: string): string =>
  (val || "").trim().replace(/^["']|["']$/g, "").replace(/\/+$/, "");

const DEFAULT_SUPABASE_URL = "https://irqeymyorokrogkcsreb.supabase.co";
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_6uhv8Tgtm9SsIaCMKatw2g_bbPyawkY";

const rawUrl = cleanEnv(import.meta.env.VITE_SUPABASE_URL);
const rawKey = cleanEnv(
  import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
);

const envUrl = rawUrl && !rawUrl.includes("your-project") ? rawUrl : DEFAULT_SUPABASE_URL;
const envAnonKey =
  rawKey && !rawKey.includes("your-anon-key") ? rawKey : DEFAULT_SUPABASE_PUBLISHABLE_KEY;

export const isSupabaseConfigured = Boolean(envUrl && envAnonKey);

export const supabase = createClient(envUrl, envAnonKey);

export interface AuthState {
  user: {
    id: string;
    email: string;
    fullName: string;
    role: string;
  } | null;
  loading: boolean;
}
