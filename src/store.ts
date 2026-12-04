import { useCallback, useEffect, useRef, useState } from 'react';
import type { GridSettings, Item, ItemKind, NotebookDoc, SnapSettings, Viewport } from './types';

const DOC_KEY = 'notebook.doc.v1';
const VIEW_KEY = 'notebook.view.v1';

export const DEFAULT_GRID: GridSettings = { theme: 'midnight', size: 24, majorEvery: 5, strength: 0.5 };
export const DEFAULT_SNAP: SnapSettings = { enabled: false, anchor: 'tl', to: 'minor' };

function emptyDoc(): NotebookDoc {
  return { version: 1, items: {}, grid: { ...DEFAULT_GRID }, snap: { ...DEFAULT_SNAP } };
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

/** Accepts anything that looks like a saved/exported notebook and returns a clean doc, or null. */
export function normalizeDoc(raw: unknown): NotebookDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<NotebookDoc>;
  if (!r.items || typeof r.items !== 'object') return null;
  const items: Record<string, Item> = {};
  for (const [id, it] of Object.entries(r.items)) {
    if (!it || (it.kind !== 'note' && it.kind !== 'snippet')) continue;
    items[id] = {
      id,
      kind: it.kind,
      x: Number(it.x) || 0,
      y: Number(it.y) || 0,
      title: String(it.title ?? ''),
      body: String(it.body ?? ''),
      rotation: Number(it.rotation) || 0,
      z: Number(it.z) || 0,
      createdAt: Number(it.createdAt) || Date.now(),
      updatedAt: Number(it.updatedAt) || Date.now(),
    };
  }
  return { version: 1, items, grid: { ...DEFAULT_GRID, ...(r.grid ?? {}) }, snap: { ...DEFAULT_SNAP, ...(r.snap ?? {}) } };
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

export function useNotebook() {
  const [doc, setDoc] = useState<NotebookDoc>(() => normalizeDoc(load(DOC_KEY)) ?? emptyDoc());

  // Save shortly after changes, and always before the page goes away.
  const latest = useRef(doc);
  latest.current = doc;
  useEffect(() => {
    const t = setTimeout(() => save(DOC_KEY, doc), 250);
    return () => clearTimeout(t);
  }, [doc]);
  useEffect(() => {
    const flush = () => save(DOC_KEY, latest.current);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
    };
  }, []);

  const topZ = () => Math.max(0, ...Object.values(latest.current.items).map((i) => i.z)) + 1;

  const addItem = useCallback((kind: ItemKind, x: number, y: number): Item => {
    const now = Date.now();
    const item: Item = {
      id: newId(),
      kind,
      x,
      y,
      title: '',
      body: '',
      rotation: kind === 'snippet' ? Math.round((Math.random() * 6 - 3) * 10) / 10 : 0,
      z: topZ(),
      createdAt: now,
      updatedAt: now,
    };
    setDoc((d) => ({ ...d, items: { ...d.items, [item.id]: item } }));
    return item;
  }, []);

  const updateItem = useCallback((id: string, patch: Partial<Item>) => {
    setDoc((d) => {
      const cur = d.items[id];
      if (!cur) return d;
      return { ...d, items: { ...d.items, [id]: { ...cur, ...patch, updatedAt: Date.now() } } };
    });
  }, []);

  const bringToFront = useCallback((id: string) => {
    const cur = latest.current.items[id];
    if (!cur) return;
    const z = topZ();
    if (cur.z === z - 1 && Object.values(latest.current.items).filter((i) => i.z === cur.z).length === 1) return;
    setDoc((d) => (d.items[id] ? { ...d, items: { ...d.items, [id]: { ...d.items[id], z } } } : d));
  }, []);

  const deleteItem = useCallback((id: string) => {
    setDoc((d) => {
      const items = { ...d.items };
      delete items[id];
      return { ...d, items };
    });
  }, []);

  const setGrid = useCallback((patch: Partial<GridSettings>) => {
    setDoc((d) => ({ ...d, grid: { ...d.grid, ...patch } }));
  }, []);

  const setSnap = useCallback((patch: Partial<SnapSettings>) => {
    setDoc((d) => ({ ...d, snap: { ...d.snap, ...patch } }));
  }, []);

  const replaceDoc = useCallback((next: NotebookDoc) => setDoc(next), []);

  return { doc, addItem, updateItem, bringToFront, deleteItem, setGrid, setSnap, replaceDoc };
}

export function loadViewport(): Viewport {
  const v = load<Viewport>(VIEW_KEY);
  if (v && Number.isFinite(v.x) && Number.isFinite(v.y) && v.zoom > 0) return v;
  return { x: window.innerWidth / 2, y: window.innerHeight / 2, zoom: 1 };
}

export function saveViewport(v: Viewport) {
  save(VIEW_KEY, v);
}
