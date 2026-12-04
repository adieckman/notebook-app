import { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas, zoomAround } from './components/Canvas';
import { ItemView } from './components/ItemView';
import { Toolbar } from './components/Toolbar';
import { loadViewport, saveViewport, useNotebook } from './store';
import { exportEverything, readImportFile } from './exportImport';
import { snapPosition } from './snap';
import type { ItemKind, Viewport } from './types';

export function App() {
  const { doc, addItem, updateItem, bringToFront, deleteItem, setGrid, setSnap, replaceDoc } = useNotebook();
  const [viewport, setViewport] = useState<Viewport>(loadViewport);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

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

  const snapRef = useRef({ snap: doc.snap, grid: doc.grid });
  snapRef.current = { snap: doc.snap, grid: doc.grid };
  const snapTo = useCallback((x: number, y: number, w: number, h: number) => {
    const { snap, grid } = snapRef.current;
    return snap.enabled ? snapPosition(x, y, w, h, snap, grid) : { x, y };
  }, []);

  const create = useCallback(
    (kind: ItemKind, wx?: number, wy?: number) => {
      const v = vRef.current;
      const cx = wx ?? (window.innerWidth / 2 - v.x) / v.zoom + (Math.random() * 40 - 20);
      const cy = wy ?? (window.innerHeight / 2 - v.y) / v.zoom + (Math.random() * 40 - 20);
      // Centre the new item on the point.
      const [w, h] = kind === 'note' ? [240, 160] : [140, 36];
      const item = addItem(kind, cx - w / 2, cy - h / 2);
      setSelected(item.id);
      setEditing(item.id);
      // Once it has rendered and has a real size, line it up with the grid.
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(`[data-id="${item.id}"]`);
        if (!el || !snapRef.current.snap.enabled) return;
        updateItem(item.id, snapTo(item.x, item.y, el.offsetWidth, el.offsetHeight));
      });
    },
    [addItem, updateItem, snapTo],
  );

  const onSelect = useCallback(
    (id: string, edit: boolean) => {
      setSelected(id);
      setEditing(edit ? id : null);
      bringToFront(id);
    },
    [bringToFront],
  );

  const stopEditing = useCallback(() => setEditing(null), []);

  const onDelete = useCallback(
    (id: string) => {
      deleteItem(id);
      setSelected(null);
      setEditing(null);
    },
    [deleteItem],
  );

  // Clean up empty items when you leave them, like Keep does.
  const prevEditing = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevEditing.current;
    prevEditing.current = editing;
    if (prev && prev !== editing) {
      const it = doc.items[prev];
      if (it && !it.title.trim() && !it.body.trim()) {
        deleteItem(prev);
        setSelected((s) => (s === prev ? null : s));
      }
    }
  }, [editing, doc.items, deleteItem]);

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
      const next = await readImportFile(file);
      const n = Object.keys(next.items).length;
      if (!window.confirm(`Replace this canvas with the ${n} items in "${file.name}"?`)) return;
      replaceDoc(next);
      setSelected(null);
      setEditing(null);
      setToast(`Restored ${n} items.`);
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
            onChange={updateItem}
            onDelete={onDelete}
            onStopEditing={stopEditing}
            snapTo={snapTo}
          />
        ))}
      </Canvas>

      {items.length === 0 && (
        <div className="empty-hint">
          <div className="empty-title">Your canvas is empty</div>
          <div>Double-tap anywhere for a note, or use the buttons below.</div>
        </div>
      )}

      <Toolbar
        zoom={viewport.zoom}
        grid={doc.grid}
        snap={doc.snap}
        onSnap={setSnap}
        onAddNote={() => create('note')}
        onAddSnippet={() => create('snippet')}
        onZoom={zoomCenter}
        onResetView={resetView}
        onGrid={setGrid}
        onExport={() => exportEverything(doc)}
        onImport={onImport}
      />

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
