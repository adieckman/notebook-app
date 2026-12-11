import { useSyncExternalStore } from 'react';
import type { GridSettings, Item, ItemKind, NotebookDoc, SnapSettings, Viewport } from './types';

const DOC_KEY = 'notebook.doc.v1';
const VIEW_KEY = 'notebook.view.v1';
const DIRTY_KEY = 'notebook.dirty.v1';
export const SETTINGS_ID = '__settings';

export const DEFAULT_GRID: GridSettings = { theme: 'midnight', size: 24, majorEvery: 5, strength: 0.5 };
export const DEFAULT_SNAP: SnapSettings = { enabled: false, anchor: 'tl', to: 'minor' };

function emptyDoc(): NotebookDoc {
  return { version: 1, items: {}, grid: { ...DEFAULT_GRID }, snap: { ...DEFAULT_SNAP }, settingsUpdatedAt: 0, deleted: {} };
}

/** Links that touch an item. */
function linksTo(id: string): string[] {
  return Object.values(doc.items)
    .filter((it) => it.kind === 'link' && (() => { try { const v = JSON.parse(it.body); return v.a === id || v.b === id; } catch { return false; } })())
    .map((it) => it.id);
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function normalizeItem(id: string, it: Partial<Item> | null | undefined): Item | null {
  if (!it || !['note', 'snippet', 'photo', 'folder', 'drawing', 'sketch', 'link', 'pin'].includes(it.kind as string)) return null;
  return {
    id,
    kind: it.kind as Item['kind'],
    parent: String(it.parent ?? ''),
    x: Number(it.x) || 0,
    y: Number(it.y) || 0,
    title: String(it.title ?? ''),
    body: String(it.body ?? ''),
    color: String(it.color ?? ''),
    imageId: String(it.imageId ?? ''),
    w: Number(it.w) || 0,
    h: Number(it.h) || 0,
    rotation: Number(it.rotation) || 0,
    z: Number(it.z) || 0,
    createdAt: Number(it.createdAt) || Date.now(),
    updatedAt: Number(it.updatedAt) || Date.now(),
  };
}

/** Accepts anything that looks like a saved/exported notebook and returns a clean doc, or null. */
export function normalizeDoc(raw: unknown): NotebookDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<NotebookDoc>;
  if (!r.items || typeof r.items !== 'object') return null;
  const items: Record<string, Item> = {};
  for (const [id, it] of Object.entries(r.items)) {
    const n = normalizeItem(id, it);
    if (n) items[id] = n;
  }
  return {
    version: 1,
    items,
    grid: { ...DEFAULT_GRID, ...(r.grid ?? {}) },
    snap: { ...DEFAULT_SNAP, ...(r.snap ?? {}) },
    settingsUpdatedAt: Number(r.settingsUpdatedAt) || 0,
    deleted: { ...(r.deleted ?? {}) },
  };
}

function load<T>(key: string): T | null {
  try {
    const s = localStorage.getItem(key);
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.error('Could not save', e);
  }
}

// ---------------------------------------------------------------------------
// The notebook lives in one place outside React, so the sync engine can read
// and update it too. Every local change marks the changed ids as "dirty" until
// they have been sent to the cloud.

let doc: NotebookDoc = normalizeDoc(load(DOC_KEY)) ?? emptyDoc();
const dirty = new Set<string>(load<string[]>(DIRTY_KEY) ?? []);
const listeners = new Set<() => void>();
const dirtyListeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function flush() {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  save(DOC_KEY, doc);
  save(DIRTY_KEY, [...dirty]);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', flush);
}

function commit(next: NotebookDoc, changed: string[] = []) {
  doc = next;
  for (const id of changed) dirty.add(id);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 250);
  listeners.forEach((l) => l());
  if (changed.length) dirtyListeners.forEach((l) => l());
}

const topZ = () => Math.max(0, ...Object.values(doc.items).map((i) => i.z)) + 1;

export const store = {
  get: () => doc,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  onDirty(l: () => void) {
    dirtyListeners.add(l);
    return () => dirtyListeners.delete(l);
  },

  addItem(kind: ItemKind, x: number, y: number, extra: Partial<Item> = {}): Item {
    const now = Date.now();
    const item: Item = {
      id: newId(), kind, parent: '', x, y, title: '', body: '', color: '', imageId: '', w: 0, h: 0,
      rotation: 0, z: topZ(), createdAt: now, updatedAt: now, ...extra,
    };
    commit({ ...doc, items: { ...doc.items, [item.id]: item } }, [item.id]);
    return item;
  },

  updateItem(id: string, patch: Partial<Item>) {
    const cur = doc.items[id];
    if (!cur) return;
    commit({ ...doc, items: { ...doc.items, [id]: { ...cur, ...patch, updatedAt: Date.now() } } }, [id]);
  },

  bringToFront(id: string) {
    const cur = doc.items[id];
    if (!cur) return;
    const z = topZ();
    if (cur.z === z - 1 && Object.values(doc.items).filter((i) => i.z === cur.z).length === 1) return;
    store.updateItem(id, { z });
  },

  /** Delete a folder; whatever was inside moves out to where the folder was. */
  deleteFolder(id: string) {
    const f = doc.items[id];
    if (!f || f.kind !== 'folder') return;
    const now = Date.now();
    const items = { ...doc.items };
    const changed = [id];
    let i = 0;
    for (const it of Object.values(doc.items)) {
      if (it.parent !== id) continue;
      items[it.id] = { ...it, parent: f.parent, x: f.x + 30 * (i % 8), y: f.y + 30 * (i % 8), updatedAt: now };
      changed.push(it.id);
      i++;
    }
    const deleted = { ...doc.deleted, [id]: now };
    for (const l of linksTo(id)) { delete items[l]; deleted[l] = now; changed.push(l); }
    delete items[id];
    commit({ ...doc, items, deleted }, changed);
  },

  deleteItem(id: string) {
    if (!doc.items[id]) return;
    const items = { ...doc.items };
    const now = Date.now();
    const gone = [id, ...linksTo(id)];
    const deleted = { ...doc.deleted };
    for (const g of gone) { delete items[g]; deleted[g] = now; }
    commit({ ...doc, items, deleted }, gone);
  },

  /** Connect two items with a line (no duplicates). */
  addLink(a: string, b: string) {
    if (a === b || !doc.items[a] || !doc.items[b]) return;
    const exists = Object.values(doc.items).some((it) => {
      if (it.kind !== 'link') return false;
      try { const v = JSON.parse(it.body); return (v.a === a && v.b === b) || (v.a === b && v.b === a); } catch { return false; }
    });
    if (!exists) store.addItem('link', 0, 0, { body: JSON.stringify({ a, b }), z: 0 });
  },

  setGrid(patch: Partial<GridSettings>) {
    commit({ ...doc, grid: { ...doc.grid, ...patch }, settingsUpdatedAt: Date.now() }, [SETTINGS_ID]);
  },

  setSnap(patch: Partial<SnapSettings>) {
    commit({ ...doc, snap: { ...doc.snap, ...patch }, settingsUpdatedAt: Date.now() }, [SETTINGS_ID]);
  },

  /** Restore from a backup: everything in it wins, and is sent to other devices. */
  replaceDoc(next: NotebookDoc) {
    const now = Date.now();
    const deleted = { ...doc.deleted, ...next.deleted };
    for (const id of Object.keys(doc.items)) if (!next.items[id]) deleted[id] = now;
    const items: Record<string, Item> = {};
    for (const [id, it] of Object.entries(next.items)) {
      items[id] = { ...it, updatedAt: now };
      delete deleted[id];
    }
    commit({ ...next, items, deleted, settingsUpdatedAt: now }, [...Object.keys(items), ...Object.keys(deleted), SETTINGS_ID]);
  },

  // ---- used by sync ----

  /** Mark everything as needing upload, e.g. when this device first joins a sync code. */
  markAllDirty() {
    commit(doc, [...Object.keys(doc.items), ...Object.keys(doc.deleted), SETTINGS_ID]);
  },

  /** Rows waiting to be uploaded. */
  pendingRows(): { id: string; data: unknown; deleted: boolean; updated_at: number }[] {
    const rows = [];
    for (const id of dirty) {
      if (id === SETTINGS_ID) rows.push({ id, data: { grid: doc.grid, snap: doc.snap }, deleted: false, updated_at: doc.settingsUpdatedAt });
      else if (doc.items[id]) rows.push({ id, data: doc.items[id], deleted: false, updated_at: doc.items[id].updatedAt });
      else if (doc.deleted[id]) rows.push({ id, data: null, deleted: true, updated_at: doc.deleted[id] });
      else dirty.delete(id);
    }
    return rows;
  },

  /** After an upload succeeds: clear rows that haven't changed again since. */
  markSent(rows: { id: string; updated_at: number }[]) {
    for (const r of rows) {
      const cur = r.id === SETTINGS_ID ? doc.settingsUpdatedAt : doc.items[r.id]?.updatedAt ?? doc.deleted[r.id];
      if (cur === r.updated_at) dirty.delete(r.id);
    }
    save(DIRTY_KEY, [...dirty]);
  },

  hasPending: () => dirty.size > 0,

  /** Merge rows from the cloud. Newest change wins. */
  applyRemote(rows: { id: string; data: unknown; deleted: boolean; updated_at: number }[]) {
    if (!rows.length) return;
    let next = doc;
    let changed = false;
    const items = { ...doc.items };
    const deleted = { ...doc.deleted };
    for (const r of rows) {
      const ts = Number(r.updated_at) || 0;
      if (r.id === SETTINGS_ID) {
        if (ts > next.settingsUpdatedAt && r.data) {
          const d = r.data as { grid?: GridSettings; snap?: SnapSettings };
          next = { ...next, grid: { ...DEFAULT_GRID, ...d.grid }, snap: { ...DEFAULT_SNAP, ...d.snap }, settingsUpdatedAt: ts };
          dirty.delete(SETTINGS_ID);
          changed = true;
        }
        continue;
      }
      const localTs = items[r.id]?.updatedAt ?? deleted[r.id] ?? 0;
      if (ts <= localTs) continue;
      if (r.deleted) {
        delete items[r.id];
        deleted[r.id] = ts;
      } else {
        const it = normalizeItem(r.id, r.data as Partial<Item>);
        if (!it) continue;
        items[r.id] = { ...it, updatedAt: ts };
        delete deleted[r.id];
      }
      dirty.delete(r.id);
      changed = true;
    }
    if (changed) commit({ ...next, items, deleted });
  },
};

export function useDoc(): NotebookDoc {
  return useSyncExternalStore(store.subscribe, store.get);
}

export function loadViewport(folder = ''): Viewport {
  const v = load<Viewport>(folder ? `${VIEW_KEY}.${folder}` : VIEW_KEY);
  if (v && Number.isFinite(v.x) && Number.isFinite(v.y) && v.zoom > 0) return v;
  return { x: window.innerWidth / 2, y: window.innerHeight / 2, zoom: 1 };
}

export function saveViewport(v: Viewport, folder = '') {
  save(folder ? `${VIEW_KEY}.${folder}` : VIEW_KEY, v);
}

/** The folder chain from the main canvas down to `id` (empty for the main canvas). */
export function folderPath(items: Record<string, Item>, id: string): Item[] {
  const path: Item[] = [];
  const seen = new Set<string>();
  let cur = items[id];
  while (cur && cur.kind === 'folder' && !seen.has(cur.id)) {
    path.unshift(cur);
    seen.add(cur.id);
    cur = items[cur.parent];
  }
  return path;
}

/** Where an item really lives: its folder, or the main canvas if that folder is gone. */
export function effectiveParent(items: Record<string, Item>, it: Item): string {
  return it.parent && items[it.parent]?.kind === 'folder' ? it.parent : '';
}
