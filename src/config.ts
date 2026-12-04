// Supabase project for sync. These two values are public by design (they ship
// inside every copy of the app); the database rules in supabase/schema.sql are
// what keep each notebook private to the devices that know its sync code.
export const SUPABASE_URL = '';
export const SUPABASE_ANON_KEY = '';
