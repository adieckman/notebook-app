// Daily ping (see vercel.json "crons") so the free Supabase project never goes
// idle long enough to be paused. It asks the database for one row; the row
// rules return nothing to this anonymous caller, but Postgres still does the work.
export default async function handler(req, res) {
  const url = process.env.VITE_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key =
    process.env.VITE_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return res.status(500).json({ ok: false, error: 'Supabase settings missing' });
  try {
    const r = await fetch(`${url}/rest/v1/items?select=id&limit=1`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    res.status(r.ok ? 200 : 502).json({ ok: r.ok, status: r.status, at: new Date().toISOString() });
  } catch (e) {
    res.status(502).json({ ok: false, error: String(e) });
  }
}
