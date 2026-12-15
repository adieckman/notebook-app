import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { store } from './store';
import { getPhoto, putPhoto } from './photos';
import { WORDS } from './words';

/** Turn browser network errors into something a person can act on. */
export function friendlyError(e: unknown): string {
  const m = (e as Error)?.message || String(e);
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(m))
    return "Can't reach the sync server right now. Check your connection, or try again in a minute.";
  return m;
}

export type SyncStatus = 'unconfigured' | 'off' | 'connecting' | 'syncing' | 'synced' | 'offline' | 'error';

interface SyncState {
  status: SyncStatus;
  code: string | null;
  lastSynced: number | null;
  error: string | null;
}

const SYNC_KEY = 'notebook.sync.v1';
const UPLOADED_KEY = 'notebook.uploaded.v1';

interface Saved { code: string; space: string; cursor: number }

function loadSaved(): Saved | null {
  try {
    return JSON.parse(localStorage.getItem(SYNC_KEY) || 'null');
  } catch {
    return null;
  }
}
function persist(s: Saved | null) {
  try {
    if (s) localStorage.setItem(SYNC_KEY, JSON.stringify(s));
    else localStorage.removeItem(SYNC_KEY);
  } catch { /* private mode */ }
}

const uploaded = new Set<string>((() => {
  try { return JSON.parse(localStorage.getItem(UPLOADED_KEY) || '[]') as string[]; } catch { return []; }
})());
function markUploaded(id: string) {
  uploaded.add(id);
  try { localStorage.setItem(UPLOADED_KEY, JSON.stringify([...uploaded])); } catch { /* ignore */ }
}

export function makeCode(): string {
  const r = new Uint32Array(5);
  crypto.getRandomValues(r);
  const w = [0, 1, 2, 3].map((i) => WORDS[r[i] % WORDS.length]);
  return `${w.join('-')}-${100 + (r[4] % 900)}`;
}

export function normalizeCode(c: string) {
  return c.trim().toLowerCase().replace(/[\s_]+/g, '-');
}

// ---------------------------------------------------------------------------

const configured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
let sb: SupabaseClient | null = null;
function client() {
  if (!sb) sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  return sb;
}

let saved = loadSaved();
let state: SyncState = {
  status: !configured ? 'unconfigured' : saved ? 'connecting' : 'off',
  code: saved?.code ?? null,
  lastSynced: null,
  error: null,
};
const listeners = new Set<() => void>();
function setState(p: Partial<SyncState>) {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}

export function useSync() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

let channel: RealtimeChannel | null = null;
let running = false;
let busy = false;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let unsubDirty: (() => void) | null = null;
let interval: ReturnType<typeof setInterval> | undefined;

async function ensureSession() {
  const c = client();
  const { data } = await c.auth.getSession();
  if (data.session) return;
  const { error } = await c.auth.signInAnonymously();
  if (error) throw new Error(error.message.includes('Anonymous') ? 'Anonymous sign-ins are turned off in Supabase.' : error.message);
}

async function syncOnce() {
  if (!saved || !running) return;
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  setState({ status: 'syncing' });
  try {
    const c = client();
    await ensureSession();
    const space = saved.space;

    // 1. Upload photo files the cloud doesn't have yet.
    for (const it of Object.values(store.get().items)) {
      if (it.kind !== 'photo' || !it.imageId || uploaded.has(it.imageId)) continue;
      const blob = await getPhoto(it.imageId);
      if (!blob) continue;
      const { error } = await c.storage.from('photos').upload(`${space}/${it.imageId}`, blob, { upsert: true, contentType: blob.type || 'image/jpeg' });
      if (error) throw error;
      markUploaded(it.imageId);
    }

    // 2. Send local changes.
    const rows = store.pendingRows();
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200);
      const { error } = await c.rpc('push_items', { p_space: space, p_rows: chunk });
      if (error) throw error;
      store.markSent(chunk);
    }

    // 3. Fetch everything that changed since last time.
    for (;;) {
      const { data, error } = await c
        .from('items')
        .select('id,data,deleted,updated_at,seq')
        .eq('space', space)
        .gt('seq', saved.cursor)
        .order('seq')
        .limit(500);
      if (error) throw error;
      if (!data.length) break;
      store.applyRemote(data);
      saved = { ...saved, cursor: Math.max(saved.cursor, ...data.map((d) => Number(d.seq))) };
      persist(saved);
      if (data.length < 500) break;
    }

    // 4. Download photo files this device is missing.
    for (const it of Object.values(store.get().items)) {
      if (it.kind !== 'photo' || !it.imageId) continue;
      if (await getPhoto(it.imageId)) continue;
      const { data, error } = await c.storage.from('photos').download(`${space}/${it.imageId}`);
      if (error || !data) continue; // the other device may not have uploaded it yet
      await putPhoto(it.imageId, data);
      markUploaded(it.imageId);
    }

    setState({ status: 'synced', lastSynced: Date.now(), error: null });
  } catch (e) {
    const msg = friendlyError(e);
    const offline = typeof navigator !== 'undefined' && !navigator.onLine;
    setState({ status: offline ? 'offline' : 'error', error: offline ? null : msg });
  } finally {
    busy = false;
    if (again) {
      again = false;
      schedule(200);
    }
  }
}

function schedule(ms = 800) {
  clearTimeout(timer);
  timer = setTimeout(syncOnce, ms);
}

const onOnline = () => schedule(100);
const onVisible = () => document.visibilityState === 'visible' && schedule(100);

function startLoop() {
  if (!saved || running) return;
  running = true;
  unsubDirty = store.onDirty(() => schedule());
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisible);
  interval = setInterval(() => schedule(0), 60_000);
  channel = client()
    .channel(`items-${saved.space.slice(0, 12)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter: `space=eq.${saved.space}` }, () => schedule(300))
    .subscribe();
  schedule(0);
}

function stopLoop() {
  running = false;
  clearTimeout(timer);
  clearInterval(interval);
  unsubDirty?.();
  unsubDirty = null;
  window.removeEventListener('online', onOnline);
  document.removeEventListener('visibilitychange', onVisible);
  if (channel) client().removeChannel(channel);
  channel = null;
}

/** Turn sync on with a code (new or from another device). Notes on this device are merged in. */
export async function joinCode(rawCode: string) {
  if (!configured) throw new Error('Sync is not set up yet.');
  const code = normalizeCode(rawCode);
  if (code.length < 12) throw new Error('That code looks too short.');
  setState({ status: 'connecting', error: null });
  try {
    await ensureSession();
    const { data, error } = await client().rpc('join_space', { p_code: code });
    if (error) throw error;
    stopLoop();
    saved = { code, space: String(data), cursor: 0 };
    persist(saved);
    setState({ code });
    store.markAllDirty();
    uploaded.clear();
    startLoop();
  } catch (e) {
    setState({ status: saved ? 'error' : 'off', error: friendlyError(e) });
    throw e;
  }
}

/** Stop syncing on this device. Notes stay here; the cloud copy is untouched. */
export function leave() {
  stopLoop();
  saved = null;
  persist(null);
  setState({ status: configured ? 'off' : 'unconfigured', code: null, lastSynced: null, error: null });
}

export function syncNow() {
  schedule(0);
}

if (configured && saved && typeof window !== 'undefined') startLoop();


/** The current notebook's long code, or null when sync is off. */
export function getSyncCode(): string | null {
  return saved?.code ?? null;
}

/** On a synced device: get a 6-digit code (valid 10 minutes) for linking another device. */
export async function createLinkCode(): Promise<string> {
  if (!saved) throw new Error('Sync is not on.');
  await ensureSession();
  const { data, error } = await client().rpc('create_link_code', { p_code: saved.code });
  if (error) throw new Error(error.message);
  return String(data);
}

/** On a new device: trade a 6-digit code for the notebook, then start syncing. */
export async function redeemLinkCode(pin: string) {
  if (!configured) throw new Error('Sync is not set up yet.');
  await ensureSession();
  const { data, error } = await client().rpc('redeem_link_code', { p_pin: pin });
  if (error) throw new Error(error.message);
  await joinCode(String(data));
}

/** Address a phone camera can open to link itself. */
export function linkUrl(pin: string) {
  return `${location.origin}${location.pathname}#link=${pin}`;
}
