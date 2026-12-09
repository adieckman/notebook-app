import { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas, zoomAround } from './components/Canvas';
import { ItemView } from './components/ItemView';
import { Toolbar } from './components/Toolbar';
import { loadViewport, newId, saveViewport, store, useDoc } from './store';
import { exportEverything, readImportFile } from './exportImport';
import { preparePhoto, putPhoto } from './photos';
import { snapPosition } from './snap';
import type { ItemKind, Viewport } from './types';
import { redeemLinkCode, useSync } from './sync';

const PHOTO_WIDTH = 320;

export function App() {
  const doc = useDoc();
  const [viewport, setViewport] = useState<Viewport>(loadViewport);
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
  vRef.current = viewport;

  useEffect(() => {
    const t = setTimeout(() => saveViewport(viewport), 300);
    return () => clearTimeout(t);
  }, [viewport]);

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

  const create = useCallback(
    (kind: ItemKind, wx?: number, wy?: number) => {
      const c = viewCenter();
      const cx = wx ?? c.x + (Math.random() * 40 - 20);
      const cy = wy ?? c.y + (Math.random() * 40 - 20);
      const [w, h] = kind === 'note' ? [240, 160] : [140, 36];
      const item = store.addItem(kind, cx - w / 2, cy - h / 2);
      setSelected(item.id);
      setEditing(item.id);
      snapAfterRender(item.id);
    },
    [snapAfterRender],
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
          const item = store.addItem('photo', c.x - w / 2 + offset, c.y - h / 2 + offset, { imageId, w, h });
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
    setEditing(edit && it?.kind !== 'photo' ? id : null);
    store.bringToFront(id);
  }, []);

  const stopEditing = useCallback(() => setEditing(null), []);

  const onDelete = useCallback((id: string) => {
    store.deleteItem(id);
    setSelected(null);
    setEditing(null);
  }, []);

  // Clean up empty notes and snippets when you leave them, like Keep does.
  const prevEditing = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevEditing.current;
    prevEditing.current = editing;
    if (prev && prev !== editing) {
      const it = store.get().items[prev];
      if (it && it.kind !== 'photo' && !it.title.trim() && !it.body.trim()) {
        store.deleteItem(prev);
        setSelected((s) => (s === prev ? null : s));
      }
    }
  }, [editing]);

  // Keyboard shortcuts (ignored while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); create('note'); }
      else if (e.key === 's' || e.key === 'S') { e.preventDefault(); create('snippet'); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) { e.preventDefault(); onDelete(selected); }
      else if (e.key === 'Escape') { setSelected(null); setEditing(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [create, onDelete, selected]);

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

  const items = Object.values(doc.items).sort((a, b) => a.z - b.z);

  return (
    <div className="app">
      <Canvas
        grid={doc.grid}
        viewport={viewport}
        onViewport={setViewport}
        onBackgroundTap={() => {
          setSelected(null);
          setEditing(null);
        }}
        onBackgroundDoubleTap={(x, y) => create('note', x, y)}
      >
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
          />
        ))}
      </Canvas>

      {items.length === 0 && (
        <div className="empty-hint">
          <div className="empty-title">Your canvas is empty</div>
          <div>Double-tap anywhere for a note, paste a photo, or use the buttons below.</div>
        </div>
      )}

      <Toolbar
        zoom={viewport.zoom}
        grid={doc.grid}
        snap={doc.snap}
        onSnap={store.setSnap}
        onAddNote={() => create('note')}
        onAddSnippet={() => create('snippet')}
        onAddPhotos={(files) => addPhotos(files)}
        onZoom={zoomCenter}
        onResetView={resetView}
        onGrid={store.setGrid}
        onExport={() => exportEverything(store.get()).catch(() => setToast('Export failed.'))}
        onImport={onImport}
      />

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

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
