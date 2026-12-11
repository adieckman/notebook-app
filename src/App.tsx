import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, zoomAround } from './components/Canvas';
import { PenLayer } from './components/PenLayer';
import { Search } from './components/Search';
import { Links } from './components/Links';
import { absoluteStrokes, isNear, packStrokes, parseStrokes, PEN_COLORS, PEN_SIZES, penHex, type Stroke } from './drawing';
import { ItemView } from './components/ItemView';
import { Toolbar } from './components/Toolbar';
import { effectiveParent, folderPath, loadViewport, newId, saveViewport, store, useDoc } from './store';
import { colorHex } from './themes';
import { exportEverything, readImportFile } from './exportImport';
import { preparePhoto, putPhoto } from './photos';
import { snapPosition } from './snap';
import type { Item, ItemKind, Viewport } from './types';
import { redeemLinkCode, useSync } from './sync';

const PHOTO_WIDTH = 320;

/** Which item a thumbtack is pushed into: whatever is under its point. */
function itemUnderPin(pinId: string): string {
  const el = document.querySelector<HTMLElement>(`.layer > .item[data-id="${pinId}"]`);
  if (!el) return '';
  const r = el.getBoundingClientRect();
  const k = r.width / 30; // the tack is drawn 30 wide; its point is at (14.5, 36)
  const x = r.left + 14.5 * k, y = r.top + 36 * k;
  for (const hit of document.elementsFromPoint(x, y)) {
    const it = (hit as HTMLElement).closest?.('.layer > .item[data-id]') as HTMLElement | null;
    if (!it || it.dataset.kind === 'pin') continue;
    return it.dataset.id!;
  }
  return '';
}

/** Items held by a thumbtack. */
function lockedSet(items: Record<string, Item>): Set<string> {
  const out = new Set<string>();
  for (const it of Object.values(items)) if (it.kind === 'pin' && it.body && items[it.body]) out.add(it.body);
  return out;
}

export function App() {
  const doc = useDoc();
  const [folder, setFolder] = useState<string>(() => {
    try {
      return localStorage.getItem('notebook.folder.v1') || '';
    } catch {
      return '';
    }
  });
  const [viewport, setViewport] = useState<Viewport>(() => loadViewport(folder));
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [mergeHint, setMergeHint] = useState<{ id: string; ready: boolean; x: number; y: number; w: number; h: number; drag?: { id: string; w: number; h: number } } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null); // folder id, or 'root:<id>' for a path-bar crumb
  const [confirmFolderDelete, setConfirmFolderDelete] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<null | { name: string; apply: () => Promise<void>; count: number }>(null);

  const sync = useSync();

  // Opened from a "link a device" QR code: link automatically.
  useEffect(() => {
    const m = location.hash.match(/^#link=(\d{6})$/);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    if (sync.code || sync.status === 'unconfigured') return;
    setToast('Linking this device…');
    redeemLinkCode(m[1])
      .then(() => setToast('Linked. Your notes are syncing.'))
      .catch((e) => setToast((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const vRef = useRef(viewport);
  const closedAt = useRef(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const penRef = useRef(false);

  // Drawing: strokes drawn near each other become one drawing; undo walks back this pen session.
  // color/size: the desk pen; cardColor/cardSize: drawing inside Sketch cards (light paper wants dark ink).
  const [pen, setPen] = useState<{ on: boolean; color: string; size: number; cardColor: string; cardSize: number }>(() => {
    const base = { on: false, color: 'chalk', size: 0, cardColor: 'ink', cardSize: 0 };
    try { return { ...base, ...JSON.parse(localStorage.getItem('notebook.pen.v1') || '{}'), on: false }; } catch { return base; }
  });
  useEffect(() => {
    try { localStorage.setItem('notebook.pen.v1', JSON.stringify({ color: pen.color, size: pen.size, cardColor: pen.cardColor, cardSize: pen.cardSize })); } catch { /* ignore */ }
  }, [pen.color, pen.size, pen.cardColor, pen.cardSize]);
  penRef.current = pen.on;
  const activeDrawing = useRef<string | null>(null);
  const undoStack = useRef<{ id: string; prev?: Partial<Item> }[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const togglePen = useCallback(() => {
    setPen((p) => ({ ...p, on: !p.on }));
    activeDrawing.current = null;
    undoStack.current = [];
    setUndoCount(0);
    setSelected(null);
    setEditing(null);
  }, []);
  const onStroke = useCallback((s: Stroke) => {
    const items = store.get().items;
    const active = activeDrawing.current ? items[activeDrawing.current] : undefined;
    if (active && active.kind === 'drawing' && active.parent === folderRef.current && isNear(active, s)) {
      undoStack.current.push({ id: active.id, prev: { x: active.x, y: active.y, w: active.w, h: active.h, body: active.body } });
      store.updateItem(active.id, packStrokes([...absoluteStrokes(active), s]));
    } else {
      const it = store.addItem('drawing', 0, 0, { parent: folderRef.current, ...packStrokes([s]) });
      activeDrawing.current = it.id;
      undoStack.current.push({ id: it.id });
    }
    setUndoCount(undoStack.current.length);
  }, []);
  const undoStroke = useCallback(() => {
    const last = undoStack.current.pop();
    setUndoCount(undoStack.current.length);
    if (!last) return;
    if (last.prev) store.updateItem(last.id, last.prev);
    else {
      store.deleteItem(last.id);
      if (activeDrawing.current === last.id) {
        const prev = undoStack.current[undoStack.current.length - 1];
        activeDrawing.current = prev?.id ?? null;
      }
    }
  }, []);
  vRef.current = viewport;

  useEffect(() => {
    const t = setTimeout(() => saveViewport(viewport, folder), 300);
    return () => clearTimeout(t);
  }, [viewport, folder]);

  // If the open folder disappears (deleted here or on another device), go back to the main canvas.
  const folderRef = useRef(folder);
  folderRef.current = folder;
  useEffect(() => {
    if (folder && doc.items[folder]?.kind !== 'folder') openFolder('');
  });

  const openFolder = useCallback((id: string) => {
    const v = vRef.current;
    const from = folderRef.current;
    saveViewport(v, from);
    const items = store.get().items;
    const target = items[id];
    const current = items[from];
    // Keep the desk still: opening a folder centers its paper where the closed folder sat,
    // and closing it puts the closed folder back where the paper was.
    if (target && effectiveParent(items, target) === from) {
      setViewport({ zoom: v.zoom, x: v.x + (target.x + 100) * v.zoom, y: v.y + (target.y + 75) * v.zoom });
    } else if (current && effectiveParent(items, current) === id) {
      setViewport({ zoom: v.zoom, x: v.x - (current.x + 100) * v.zoom, y: v.y - (current.y + 75) * v.zoom });
    } else {
      setViewport(loadViewport(id));
    }
    setFolder(id);
    setSelected(null);
    setEditing(null);
    try {
      localStorage.setItem('notebook.folder.v1', id);
    } catch { /* ignore */ }
  }, []);

  // Folder motion: opening folds the flap down and grows the paper out of the folder;
  // closing shrinks the paper back into the folder and folds the flap shut.
  const busy = useRef(false);
  const flapClose = useRef<string | null>(null);
  const goTo = useCallback((id: string) => {
    if (busy.current) return;
    const items = store.get().items;
    const from = folderRef.current;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const target = items[id];
    const current = items[from];
    const q = (sel: string) => document.querySelector(sel) as HTMLElement | null;
    if (!reduce && target && effectiveParent(items, target) === from) {
      const el = q(`.folder[data-id="${id}"]`);
      if (el) {
        busy.current = true;
        el.dataset.motion = 'opening';
        setTimeout(() => { busy.current = false; openFolder(id); }, 170);
        return;
      }
    } else if (!reduce && current && effectiveParent(items, current) === id) {
      busy.current = true;
      for (const el of document.querySelectorAll<HTMLElement>('.open-folder, .layer, .desk-dim')) el.dataset.motion = 'closing';
      setTimeout(() => { busy.current = false; flapClose.current = from; openFolder(id); }, 200);
      return;
    }
    openFolder(id);
  }, [openFolder]);
  // Search: open the folder a result lives in, glide the canvas to it, and make it glow.
  const glide = useRef(0);
  const reveal = useCallback((id: string) => {
    const items = store.get().items;
    const it = items[id];
    if (!it) return;
    if (penRef.current) setPen((p) => ({ ...p, on: false }));
    const parent = effectiveParent(items, it);
    if (parent !== folderRef.current) openFolder(parent);
    setEditing(null);
    setSelected(id);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = document.querySelector(`.layer [data-id="${id}"]`) as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const v0 = vRef.current;
      const cx = (r.left + r.width / 2 - v0.x) / v0.zoom;
      const cy = (r.top + r.height / 2 - v0.y) / v0.zoom;
      const z1 = v0.zoom < 0.7 ? 1 : v0.zoom;
      const v1 = { zoom: z1, x: window.innerWidth / 2 - cx * z1, y: window.innerHeight / 2 - cy * z1 };
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const start = performance.now();
      const dur = reduce ? 0 : 520;
      const token = ++glide.current;
      const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
      const step = (now: number) => {
        if (token !== glide.current) return;
        const t = dur ? Math.min(1, (now - start) / dur) : 1;
        const k = ease(t);
        const zoom = v0.zoom + (v1.zoom - v0.zoom) * k;
        // Keep the item's center moving smoothly toward the middle of the screen while zooming.
        const sx = v0.x + cx * v0.zoom + (window.innerWidth / 2 - (v0.x + cx * v0.zoom)) * k;
        const sy = v0.y + cy * v0.zoom + (window.innerHeight / 2 - (v0.y + cy * v0.zoom)) * k;
        setViewport({ zoom, x: sx - cx * zoom, y: sy - cy * zoom });
        if (t < 1) requestAnimationFrame(step);
        else {
          el.dataset.found = '';
          setTimeout(() => delete el.dataset.found, 1400);
        }
      };
      requestAnimationFrame(step);
    }));
  }, [openFolder]);

  // After closing, the folder appears with its flap still open, then folds it shut.
  useLayoutEffect(() => {
    const id = flapClose.current;
    if (!id) return;
    flapClose.current = null;
    const el = document.querySelector(`.folder[data-id="${id}"]`) as HTMLElement | null;
    if (!el) return;
    el.dataset.motion = 'closing';
    setTimeout(() => { if (el.dataset.motion === 'closing') delete el.dataset.motion; }, 400);
  }, [folder]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const snapTo = useCallback((x: number, y: number, w: number, h: number) => {
    const { snap, grid } = store.get();
    return snap.enabled ? snapPosition(x, y, w, h, snap, grid) : { x, y };
  }, []);

  /** Lines a freshly created item up with the grid once it has rendered and has a real size. */
  const snapAfterRender = useCallback(
    (id: string) => {
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(`[data-id="${id}"]`);
        const it = store.get().items[id];
        if (!el || !it || !store.get().snap.enabled) return;
        store.updateItem(id, snapTo(it.x, it.y, el.offsetWidth, el.offsetHeight));
      });
    },
    [snapTo],
  );

  const viewCenter = () => {
    const v = vRef.current;
    return { x: (window.innerWidth / 2 - v.x) / v.zoom, y: (window.innerHeight / 2 - v.y) / v.zoom };
  };

  /** Push a tack in: it holds whatever is under its point (or nothing). */
  const pushPin = useCallback((pinId: string) => {
    const target = itemUnderPin(pinId);
    const pin = store.get().items[pinId];
    if (!pin) return;
    const changed = pin.body !== target;
    if (changed) store.updateItem(pinId, { body: target });
    store.bringToFront(pinId);
    if (target && changed) setToast('Pinned in place. Drag the tack away to unpin it.');
  }, []);

  const create = useCallback(
    (kind: ItemKind, wx?: number, wy?: number) => {
      const c = viewCenter();
      const cx = wx ?? c.x + (Math.random() * 40 - 20);
      const cy = wy ?? c.y + (Math.random() * 40 - 20);
      if (kind === 'pin') {
        const pin = store.addItem('pin', cx - 11.6, cy - 28.8, { parent: folderRef.current });
        requestAnimationFrame(() => pushPin(pin.id));
        return;
      }
      const [w, h] = kind === 'note' ? [240, 160] : kind === 'folder' ? [200, 150] : kind === 'sketch' ? [300, 230] : [140, 36];
      const item = store.addItem(kind, cx - w / 2, cy - h / 2, { parent: folderRef.current, ...(kind === 'sketch' ? { w, h } : {}) });
      setSelected(item.id);
      setEditing(item.id);
      snapAfterRender(item.id);
    },
    [snapAfterRender, pushPin],
  );

  const addPhotos = useCallback(
    async (files: Blob[], at?: { x: number; y: number }) => {
      const images = files.filter((f) => f.type.startsWith('image/'));
      if (!images.length) return;
      const c = at ?? viewCenter();
      let offset = 0;
      for (const file of images) {
        try {
          const { blob, width, height } = await preparePhoto(file);
          const imageId = newId();
          await putPhoto(imageId, blob);
          const w = Math.min(PHOTO_WIDTH, width);
          const h = Math.round((w * height) / width);
          const item = store.addItem('photo', c.x - w / 2 + offset, c.y - h / 2 + offset, { imageId, w, h, parent: folderRef.current });
          setSelected(item.id);
          setEditing(null);
          snapAfterRender(item.id);
          offset += 28;
        } catch {
          setToast("Couldn't read that image.");
        }
      }
    },
    [snapAfterRender],
  );

  // Paste images from the clipboard, and drop image files onto the canvas.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (!files.length) return;
      e.preventDefault();
      addPhotos(files);
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      const files = [...(e.dataTransfer?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      const v = vRef.current;
      addPhotos(files, { x: (e.clientX - v.x) / v.zoom, y: (e.clientY - v.y) / v.zoom });
    };
    window.addEventListener('paste', onPaste);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [addPhotos]);

  const onSelect = useCallback((id: string, edit: boolean) => {
    const it = store.get().items[id];
    setSelected(id);
    setEditing(edit && it?.kind !== 'photo' && it?.kind !== 'drawing' ? id : null);
    store.bringToFront(id);
  }, []);

  const stopEditing = useCallback(() => setEditing(null), []);

  const onDelete = useCallback((id: string) => {
    const it = store.get().items[id];
    if (lockedSet(store.get().items).has(id)) { setToast('This is pinned. Drag the tack away first.'); return; }
    if (it?.kind === 'folder' && Object.values(store.get().items).some((c) => c.parent === id)) {
      setConfirmFolderDelete(id);
      return;
    }
    store.deleteItem(id);
    setSelected(null);
    setEditing(null);
  }, []);

  /** What folder (or path-bar crumb) is under a screen point, ignoring the item being dragged. */
  // The item a merge is waiting on, with its screen box from before it started to shrink.
  const mergeBox = useRef<{ id: string; r: DOMRect } | null>(null);
  const dropTargetAt = useCallback((dragId: string, pt: { x: number; y: number }): string | null => {
    if (store.get().items[dragId]?.kind === 'pin') return null;
    const mb = mergeBox.current;
    if (mb && mb.id !== dragId) {
      const { r } = mb, mx = r.width * 0.22, my = r.height * 0.22;
      if (pt.x > r.left + mx && pt.x < r.right - mx && pt.y > r.top + my && pt.y < r.bottom - my) return 'merge:' + mb.id;
    }
    for (const el of document.elementsFromPoint(pt.x, pt.y)) {
      const crumb = (el as HTMLElement).closest?.('[data-crumb]') as HTMLElement | null;
      if (crumb) return crumb.dataset.crumb === folderRef.current ? null : 'root:' + crumb.dataset.crumb;
      const it = (el as HTMLElement).closest?.('[data-kind="folder"]') as HTMLElement | null;
      if (it && it.dataset.id !== dragId) {
        // Never drop a folder into itself or one of its own subfolders.
        const items = store.get().items;
        if (folderPath(items, it.dataset.id!).some((f) => f.id === dragId)) return null;
        return it.dataset.id!;
      }
      // Held right on top of another item: the two can become a new folder.
      const other = (el as HTMLElement).closest?.('.layer .item[data-id]') as HTMLElement | null;
      if (other && other.dataset.id !== dragId && other.dataset.kind !== 'folder' && other.dataset.kind !== 'pin') {
        if (lockedSet(store.get().items).has(other.dataset.id!)) return null;
        if (store.get().items[dragId]?.kind === 'folder') return null;
        const r = other.getBoundingClientRect();
        const mx = r.width * 0.22, my = r.height * 0.22;
        if (pt.x > r.left + mx && pt.x < r.right - mx && pt.y > r.top + my && pt.y < r.bottom - my) return 'merge:' + other.dataset.id;
        return null;
      }
    }
    // Drawings only catch the pointer on their ink, so hold-to-merge checks their whole box.
    if (store.get().items[dragId]?.kind !== 'folder') {
      for (const el of document.querySelectorAll<HTMLElement>('.layer .item.drawing[data-id]')) {
        if (el.dataset.id === dragId) continue;
        const r = el.getBoundingClientRect();
        const mx = r.width * 0.22, my = r.height * 0.22;
        if (pt.x > r.left + mx && pt.x < r.right - mx && pt.y > r.top + my && pt.y < r.bottom - my) return 'merge:' + el.dataset.id;
      }
    }
    // Dragged off the open folder's paper: it goes back onto the desk the folder sits on.
    const paper = folderRef.current ? document.querySelector('.open-folder') : null;
    if (paper) {
      const r = paper.getBoundingClientRect();
      if (pt.x < r.left || pt.x > r.right || pt.y < r.top || pt.y > r.bottom) return 'desk:';
    }
    return null;
  }, []);

  // Merging needs a short hold over the other item, so passing over things never makes folders by accident.
  const mergeWait = useRef<{ target: string; timer: number } | null>(null);
  const dropOnRef = useRef<string | null>(null);
  dropOnRef.current = dropOn;
  const onDragOver = useCallback(
    (id: string, pt: { x: number; y: number } | null) => {
      setDragging(pt ? id : null);
      if (store.get().items[id]?.kind === 'pin') {
        const away = !!pt && !!document.elementFromPoint(pt.x, pt.y)?.closest('.toolbar');
        document.body.classList.toggle('tack-away', away);
        return;
      }
      const raw = pt ? dropTargetAt(id, pt) : null;
      if (raw?.startsWith('merge:')) {
        if (mergeWait.current?.target === raw) return;
        if (mergeWait.current) clearTimeout(mergeWait.current.timer);
        setDropOn(null);
        // Right away: the item underneath perks up. After the hold: a folder outline appears behind it.
        const tid = raw.slice(6);
        const el = document.querySelector(`.layer [data-id="${tid}"]`);
        const layer = el?.closest('.layer');
        if (el && layer) {
          const r = el.getBoundingClientRect(), l = layer.getBoundingClientRect(), z = vRef.current.zoom;
          mergeBox.current = { id: tid, r };
          setMergeHint({ id: tid, ready: false, x: (r.left - l.left) / z, y: (r.top - l.top) / z, w: r.width / z, h: r.height / z });
        }
        mergeWait.current = {
          target: raw,
          timer: window.setTimeout(() => {
            setDropOn(raw);
            // Measure the dragged item now, so both can be tucked into the ghost folder.
            const de = document.querySelector(`.layer [data-id="${id}"]`) as HTMLElement | null;
            const dragSize = de ? { id, w: de.offsetWidth, h: de.offsetHeight } : undefined;
            setMergeHint((h) => (h && h.id === tid ? { ...h, ready: true, drag: dragSize } : h));
          }, 450),
        };
        return;
      }
      if (mergeWait.current) { clearTimeout(mergeWait.current.timer); mergeWait.current = null; }
      setMergeHint(null);
      if (pt) mergeBox.current = null; // on release, onDropAt still needs it
      setDropOn(raw);
    },
    [dropTargetAt],
  );

  /** While a merge is ready, each of the two items sits in its half of the ghost folder. */
  const mergePose = (it: Item): { dx: number; dy: number; s: number } | undefined => {
    const h = mergeHint;
    if (!h?.ready) return undefined;
    const fx = h.x + h.w / 2 - 100, fy = h.y + h.h / 2 - 75; // the ghost folder's top-left
    const fit = (w: number, hh: number) => Math.min(1, 80 / w, 104 / hh);
    if (it.id === h.id) {
      return { dx: fx + 54 - (h.x + h.w / 2), dy: fy + 84 - (h.y + h.h / 2), s: fit(h.w, h.h) };
    }
    if (h.drag && it.id === h.drag.id) {
      return { dx: fx + 146 - (it.x + h.drag.w / 2), dy: fy + 84 - (it.y + h.drag.h / 2), s: fit(h.drag.w, h.drag.h) };
    }
    return undefined;
  };

  const mergeIntoFolder = useCallback((aId: string, bId: string) => {
    const items = store.get().items;
    const a = items[aId], b = items[bId];
    if (!a || !b) return;
    const v = vRef.current;
    const size = (id: string) => {
      const r = document.querySelector(`.layer [data-id="${id}"]`)?.getBoundingClientRect();
      return r ? { w: r.width / v.zoom, h: r.height / v.zoom, cx: (r.left + r.width / 2 - v.x) / v.zoom, cy: (r.top + r.height / 2 - v.y) / v.zoom } : { w: 240, h: 200, cx: b.x + 120, cy: b.y + 100 };
    };
    const sb = size(bId), sa = size(aId);
    const parent = effectiveParent(items, b);
    const folder = store.addItem('folder', sb.cx - 100, sb.cy - 75, { parent });
    // Inside, the two sit side by side in the middle of the folder.
    store.updateItem(bId, { parent: folder.id, x: Math.round(-14 - sb.w), y: Math.round(-sb.h / 2) });
    store.updateItem(aId, { parent: folder.id, x: 14, y: Math.round(-sa.h / 2) });
    setSelected(folder.id);
    setEditing(folder.id);
    setToast('Made a folder. Give it a name.');
  }, []);

  const onDropAt = useCallback(
    (id: string, pt: { x: number; y: number }) => {
      if (store.get().items[id]?.kind === 'pin') {
        document.body.classList.remove('tack-away');
        if (document.elementFromPoint(pt.x, pt.y)?.closest('.toolbar')) {
          store.deleteItem(id); // dropped back in the toolbar: put away
          setSelected(null);
        } else requestAnimationFrame(() => pushPin(id));
        return true;
      }
      const target = dropTargetAt(id, pt);
      const held = dropOnRef.current;
      setDropOn(null);
      if (mergeWait.current) { clearTimeout(mergeWait.current.timer); mergeWait.current = null; }
      setMergeHint(null);
      mergeBox.current = null;
      if (target === null) return false;
      if (target.startsWith('merge:')) {
        if (held !== target) return false;
        mergeIntoFolder(id, target.slice(6));
        return true;
      }
      const dest = target.startsWith('root:') ? target.slice(5) : target;
      const items = store.get().items;
      const it = items[id];
      if (!it) return false;
      if (target === 'desk:') {
        // Keep it exactly where it was let go: the desk is drawn offset by the folder's center.
        const f = items[folderRef.current];
        if (!f) return false;
        const desk = effectiveParent(items, f);
        store.updateItem(id, { parent: desk, x: it.x + f.x + 100, y: it.y + f.y + 75 });
        store.bringToFront(id);
        setSelected(null);
        setEditing(null);
        setToast(`Moved to ${desk ? items[desk]?.title.trim() || 'the folder' : 'the main canvas'}.`);
        return true;
      }
      if (dest === '') {
        // Back out to the main canvas or a parent folder: land next to the folder it came from.
        const from = folderPath(items, folderRef.current).find((f) => f.parent === dest) ?? items[folderRef.current];
        store.updateItem(id, { parent: dest, x: (from?.x ?? 0) + 230, y: from?.y ?? 0 });
      } else if (target.startsWith('root:')) {
        const from = folderPath(items, folderRef.current).find((f) => f.parent === dest);
        store.updateItem(id, { parent: dest, x: (from?.x ?? 0) + 230, y: from?.y ?? 0 });
      } else {
        // Into a folder: stack it near the middle of that folder's canvas.
        const n = Object.values(items).filter((c) => c.parent === dest).length;
        store.updateItem(id, { parent: dest, x: -120 + 28 * (n % 10), y: -150 + 28 * (n % 10) });
      }
      setSelected(null);
      setEditing(null);
      const name = dest ? items[dest]?.title.trim() || 'the folder' : 'the main canvas';
      setToast(`Moved to ${name}.`);
      return true;
    },
    [dropTargetAt, mergeIntoFolder, pushPin],
  );

  // Clean up empty notes and snippets when you leave them, like Keep does.
  const prevEditing = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevEditing.current;
    prevEditing.current = editing;
    if (prev && prev !== editing) {
      const it = store.get().items[prev];
      const blank = it && (((it.kind === 'note' || it.kind === 'snippet') && !it.title.trim() && !it.body.trim()) || (it.kind === 'sketch' && (!it.body || it.body === '[]')));
      if (it && blank) {
        store.deleteItem(prev);
        setSelected((s) => (s === prev ? null : s));
      }
    }
  }, [editing]);

  // Keyboard shortcuts (ignored while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen(true); return; }
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
      if (e.key === '/') { e.preventDefault(); setSearchOpen(true); return; }
      if (penRef.current && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undoStroke(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'p' || e.key === 'P') { e.preventDefault(); togglePen(); return; }
      if (penRef.current && e.key === 'Escape') { togglePen(); return; }
      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); create('note'); }
      else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); create('folder'); }
      else if (e.key === 's' || e.key === 'S') { e.preventDefault(); create('snippet'); }
      else if (e.key === 'k' || e.key === 'K') { e.preventDefault(); create('sketch'); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) { e.preventDefault(); onDelete(selected); }
      else if (e.key === 'Escape') {
        if (!selected && folderRef.current) goTo(effectiveParent(store.get().items, store.get().items[folderRef.current]));
        setSelected(null);
        setEditing(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [create, onDelete, selected, goTo, togglePen, undoStroke]);

  const zoomCenter = (factor: number) =>
    setViewport((v) => zoomAround(v, window.innerWidth / 2, window.innerHeight / 2, factor));

  const resetView = () => setViewport({ x: window.innerWidth / 2, y: window.innerHeight / 2, zoom: 1 });

  const onImport = async (file: File) => {
    try {
      const { doc: next, photos } = await readImportFile(file);
      setConfirmRestore({
        name: file.name,
        count: Object.keys(next.items).length,
        apply: async () => {
          for (const [id, blob] of Object.entries(photos)) await putPhoto(id, blob);
          store.replaceDoc(next);
          setSelected(null);
          setEditing(null);
          setToast(`Restored ${Object.keys(next.items).length} items.`);
        },
      });
    } catch (err) {
      setToast((err as Error).message || 'Could not read that file.');
    }
  };

  const editingSketch = editing && doc.items[editing]?.kind === 'sketch' ? doc.items[editing] : undefined;
  const sketchPen = useMemoPen(pen.cardColor, PEN_SIZES[pen.cardSize] ?? PEN_SIZES[0]);
  const palette = pen.on ? 'desk' : editingSketch ? 'card' : null;
  const paletteColor = palette === 'card' ? pen.cardColor : pen.color;
  const paletteSize = palette === 'card' ? pen.cardSize : pen.size;
  const undoSketch = () => {
    if (!editingSketch) return;
    const strokes = parseStrokes(editingSketch.body);
    strokes.pop();
    store.updateItem(editingSketch.id, { body: JSON.stringify(strokes) });
  };

  const items = Object.values(doc.items)
    .filter((it) => it.kind !== 'link' && effectiveParent(doc.items, it) === folder)
    .sort((a, b) => a.z - b.z);
  const locked = lockedSet(doc.items);
  const childCounts: Record<string, number> = {};
  for (const it of Object.values(doc.items)) if (it.parent) childCounts[it.parent] = (childCounts[it.parent] ?? 0) + 1;
  const path = folderPath(doc.items, folder);

  // An open folder lies open on the desk it came from: that desk stays visible (dimmed) behind it,
  // with the folder's own (0,0) sitting where the closed folder was.
  const openF = folder ? doc.items[folder] : undefined;
  const deskItems = openF
    ? Object.values(doc.items)
        .filter((it) => it.kind !== 'link' && it.id !== openF.id && effectiveParent(doc.items, it) === effectiveParent(doc.items, openF))
        .sort((a, b) => a.z - b.z)
    : [];
  // The open folder's paper keeps its size while you move things around; it only grows to fit new items.
  const sheetKey = openF ? `${openF.id}:${items.length}` : '';
  const sheetMemo = useRef<{ key: string; rect: Rect } | null>(null);
  if (openF && sheetMemo.current?.key !== sheetKey) sheetMemo.current = { key: sheetKey, rect: sheetRect(items) };
  const sheet = openF ? sheetMemo.current!.rect : null;

  return (
    <div className="app">
      <Canvas
        grid={doc.grid}
        viewport={viewport}
        onViewport={setViewport}
        onBackgroundTap={(x, y) => {
          setSelected(null);
          setEditing(null);
          // Tapping the desk outside an open folder closes it.
          if (openF && sheet && !inside(sheet, x, y)) {
            closedAt.current = performance.now();
            goTo(effectiveParent(doc.items, openF));
          }
        }}
        overlay={pen.on && (
          <PenLayer
            viewport={viewport}
            onViewport={setViewport}
            color={pen.color ?? 'chalk'}
            size={PEN_SIZES[pen.size ?? 0] ?? PEN_SIZES[0]}
            onStroke={onStroke}
          />
        )}
        onBackgroundDoubleTap={(x, y) => {
          if (performance.now() - closedAt.current < 500) return;
          create('note', x, y);
        }}
      >
        {openF && sheet && (
          <>
            <div className="desk-under" style={{ transform: `translate(${-(openF.x + 100)}px, ${-(openF.y + 75)}px)` }}>
              {deskItems.map((it) => (
                <ItemView
                  key={it.id}
                  item={it}
                  zoom={viewport.zoom}
                  selected={false}
                  editing={false}
                  onSelect={noop}
                  onChange={noop}
                  onDelete={noop}
                  onStopEditing={noop}
                  snapTo={(x, y) => ({ x, y })}
                  onDragOver={noop}
                  onDropAt={() => false}
                  onOpen={noop}
                  childCount={childCounts[it.id] ?? 0}
                  dropTarget={false}
                  shrink={false}
                />
              ))}
            </div>
            <div className={`desk-dim${dropOn === 'desk:' ? ' drop-out' : ''}`} />
            <div
              key={'sheet' + openF.id}
              className="open-folder"
              style={{
                left: sheet.x, top: sheet.y, width: sheet.w, height: sheet.h,
                ['--paper' as string]: colorHex('folder', openF.color),
                // where the closed folder's front sits, so the paper can grow out of it and shrink back into it
                ['--tx' as string]: `${-100 - sheet.x}px`, ['--ty' as string]: `${-35 - sheet.y}px`,
                ['--sx' as string]: 200 / sheet.w, ['--sy' as string]: 110 / sheet.h,
              }}
            >
              <div className="open-folder-tab">{openF.title.trim() || 'Untitled folder'}</div>
              {items.length === 0 && <div className="open-folder-empty">This folder is empty.</div>}
            </div>
          </>
        )}
        <div className="layer" key={'layer' + folder} data-inside={folder ? '' : undefined}>
        {mergeHint && (
          <div
            className={`merge-folder${mergeHint.ready ? ' ready' : ''}`}
            style={{ transform: `translate(${mergeHint.x + mergeHint.w / 2 - 100}px, ${mergeHint.y + mergeHint.h / 2 - 75}px)` }}
          >
            {/* Exactly where, and how big, the new folder will be: 200×150 with a 78px tab. */}
            <svg width={200} height={150} className="merge-folder-svg">
              <path d="M1 19 V145 Q1 149 5 149 H195 Q199 149 199 145 V20 Q199 15 193 15 H84 Q80 15 78 11 L75 4 Q73 1 68 1 H6 Q1 1 1 6 Z" />
            </svg>
          </div>
        )}
        <Links
          all={doc.items}
          visible={items}
          selected={selected}
          zoom={viewport.zoom}
          onSelect={(id) => { setSelected(id); setEditing(null); }}
          onCreate={(a, b) => store.addLink(a, b)}
          onDelete={onDelete}
        />
        {items.map((it) => (
          <ItemView
            key={it.id}
            item={it}
            zoom={viewport.zoom}
            selected={selected === it.id}
            editing={editing === it.id}
            onSelect={onSelect}
            onChange={store.updateItem}
            onDelete={onDelete}
            onStopEditing={stopEditing}
            snapTo={snapTo}
            onDragOver={onDragOver}
            onDropAt={onDropAt}
            onOpen={goTo}
            childCount={childCounts[it.id] ?? 0}
            dropTarget={dropOn === it.id}
            merge={mergeHint?.id === it.id ? (mergeHint.ready ? 'ready' : 'arm') : undefined}
            pose={mergePose(it)}
            locked={locked.has(it.id)}
            shrink={dragging === it.id && dropOn !== null && dropOn !== 'desk:' && !dropOn.startsWith('merge:')}
            sketchPen={editing === it.id && it.kind === 'sketch' ? sketchPen : undefined}
          />
        ))}
        </div>
      </Canvas>

      {path.length > 0 && (
        <nav className="pathbar" aria-label="Folders" onPointerDown={(e) => e.stopPropagation()}>
          <button className={`crumb${dropOn === 'root:' ? ' drop-target' : ''}`} data-crumb="" onClick={() => goTo('')}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M2.5 7.5L8 3l5.5 4.5V13h-3.5V9.5h-4V13H2.5z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
            Home
          </button>
          {path.map((f, i) => {
            const last = i === path.length - 1;
            return (
              <span key={f.id} style={{ display: 'contents' }}>
                <span className="crumb-sep">/</span>
                <button
                  className={`crumb${last ? ' current' : ''}${dropOn === 'root:' + f.id ? ' drop-target' : ''}`}
                  data-crumb={f.id}
                  onClick={() => !last && goTo(f.id)}
                >
                  <span className="crumb-swatch" style={{ background: colorHex('folder', f.color) }} />
                  {f.title.trim() || 'Untitled folder'}
                </button>
              </span>
            );
          })}
        </nav>
      )}

      {items.length === 0 && !folder && (
        <div className="empty-hint">
          <div className="empty-title">Your canvas is empty</div>
          <div>Double tap to add your first note</div>
        </div>
      )}

      <Search items={doc.items} open={searchOpen} onOpenChange={setSearchOpen} onPick={reveal} />

      <Toolbar
        zoom={viewport.zoom}
        grid={doc.grid}
        snap={doc.snap}
        onSnap={store.setSnap}
        onAddNote={() => create('note')}
        onAddSnippet={() => create('snippet')}
        onAddFolder={() => create('folder')}
        onAddSketch={() => create('sketch')}
        onAddPin={() => create('pin')}
        onAddPhotos={(files, at) => {
          const v = vRef.current;
          addPhotos(files, at ? { x: (at.x - v.x) / v.zoom, y: (at.y - v.y) / v.zoom } : undefined);
        }}
        onDropTool={(kind, x, y) => {
          const v = vRef.current;
          create(kind, (x - v.x) / v.zoom, (y - v.y) / v.zoom);
        }}
        onZoom={zoomCenter}
        onResetView={resetView}
        onGrid={store.setGrid}
        onExport={() => exportEverything(store.get()).catch(() => setToast('Export failed.'))}
        onImport={onImport}
        penOn={pen.on}
        onPen={togglePen}
      />

      {palette && (
        <div className="pen-palette" onPointerDown={(e) => e.stopPropagation()}>
          {PEN_COLORS.map((c) => (
            <button
              key={c.key}
              className={`pen-color${paletteColor === c.key ? ' on' : ''}`}
              style={{ background: c.hex }}
              title={c.name}
              aria-label={c.name}
              onClick={() => setPen((p) => (palette === 'card' ? { ...p, cardColor: c.key } : { ...p, color: c.key }))}
            />
          ))}
          <span className="tb-sep" />
          {PEN_SIZES.map((s, i) => (
            <button
              key={s}
              className={`pen-size${paletteSize === i ? ' on' : ''}`}
              title={i === 0 ? 'Fine' : 'Bold'}
              aria-label={i === 0 ? 'Fine pen' : 'Bold pen'}
              onClick={() => setPen((p) => (palette === 'card' ? { ...p, cardSize: i } : { ...p, size: i }))}
            >
              <span style={{ width: s + 3, height: s + 3, background: penHex(paletteColor) }} />
            </button>
          ))}
          <span className="tb-sep" />
          {palette === 'desk' ? (
            <button className="pen-text" onClick={undoStroke} disabled={!undoCount} title="Undo last stroke (⌘Z)">Undo</button>
          ) : (
            <button className="pen-text" onClick={undoSketch} disabled={!parseStrokes(editingSketch!.body).length} title="Undo last stroke">Undo</button>
          )}
          <button className="pen-text pen-done" onClick={palette === 'desk' ? togglePen : () => setEditing(null)}>Done</button>
        </div>
      )}

      {confirmRestore && (
        <div className="modal-backdrop" onPointerDown={(e) => e.stopPropagation()}>
          <div className="modal" role="dialog" aria-modal="true">
            <div className="sync-title">Restore from backup?</div>
            <p className="sync-text">
              This replaces everything on your canvas with the {confirmRestore.count} items in “{confirmRestore.name}”. If sync is on, your other devices will change too.
            </p>
            <div className="modal-actions">
              <button className="sync-link" onClick={() => setConfirmRestore(null)}>Cancel</button>
              <button
                className="sync-primary"
                onClick={async () => {
                  const r = confirmRestore;
                  setConfirmRestore(null);
                  await r.apply();
                }}
              >
                Restore
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmFolderDelete && (
        <div className="modal-backdrop" onPointerDown={(e) => e.stopPropagation()}>
          <div className="modal" role="dialog" aria-modal="true">
            <div className="sync-title">Delete this folder?</div>
            <p className="sync-text">
              Nothing inside gets deleted. The {childCounts[confirmFolderDelete] ?? 0} items in “
              {doc.items[confirmFolderDelete]?.title.trim() || 'Untitled folder'}” move out to where the folder was.
            </p>
            <div className="modal-actions">
              <button className="sync-link" onClick={() => setConfirmFolderDelete(null)}>Cancel</button>
              <button
                className="sync-primary"
                onClick={() => {
                  store.deleteFolder(confirmFolderDelete);
                  setConfirmFolderDelete(null);
                  setSelected(null);
                  setEditing(null);
                }}
              >
                Delete folder
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

const noop = () => {};

type Rect = { x: number; y: number; w: number; h: number };
const inside = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** The open folder's paper: at least a comfortable size around (0,0), growing to hold everything inside. */
function sheetRect(items: Item[]): Rect {
  let x0 = -380, y0 = -260, x1 = 380, y1 = 260;
  const pad = 48;
  for (const it of items) {
    const [w, h] =
      it.kind === 'note' ? [240, 300]
      : it.kind === 'folder' ? [200, 150]
      : it.kind === 'photo' ? [(it.w || 320) + 24, (it.h || 240) + 24]
      : it.kind === 'drawing' || it.kind === 'sketch' ? [it.w, it.h]
      : [Math.max(it.w, 160), Math.max(it.h, 40)];
    x0 = Math.min(x0, it.x - pad); y0 = Math.min(y0, it.y - pad);
    x1 = Math.max(x1, it.x + w + pad); y1 = Math.max(y1, it.y + h + pad);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** A stable pen object for the Sketch card being drawn in, so other items don't re-render. */
function useMemoPen(color: string, size: number) {
  return useMemo(() => ({ color, size }), [color, size]);
}
