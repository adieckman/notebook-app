// Supabase project for sync. These two values are public by design (they ship
// inside every copy of the app); the database rules in supabase/schema.sql are
// what keep each notebook private to the devices that know its sync code.
//
// On Vercel, the Supabase integration sets these as environment variables
// (prefix VITE_PUBLIC_). The constants below are a fallback for other hosts.
const env = import.meta.env as Record<string, string | undefined>;

export const SUPABASE_URL = env.VITE_PUBLIC_SUPABASE_URL || env.VITE_SUPABASE_URL || '';
export const SUPABASE_ANON_KEY =
  env.VITE_PUBLIC_SUPABASE_ANON_KEY ||
  env.VITE_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  env.VITE_SUPABASE_ANON_KEY ||
  '';
