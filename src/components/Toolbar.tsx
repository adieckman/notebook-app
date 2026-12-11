import { useEffect, useRef, useState } from 'react';
import type { GridSettings, GridTheme, SnapSettings } from '../types';
import { ANCHORS, ANCHOR_NAMES } from '../snap';
import { SyncPanel } from './SyncPanel';
import { useSync } from '../sync';
import { THEMES } from '../themes';
import { Thumbtack } from './ItemView';

interface Props {
  zoom: number;
  grid: GridSettings;
  snap: SnapSettings;
  onSnap: (patch: Partial<SnapSettings>) => void;
  onAddNote: () => void;
  onAddSnippet: () => void;
  onAddPhotos: (files: File[], at?: { x: number; y: number }) => void;
  /** A tool dragged out of the toolbar and dropped at a screen point. */
  onDropTool: (kind: 'note' | 'snippet' | 'folder' | 'sketch' | 'pin', x: number, y: number) => void;
  onAddPin: () => void;
  onAddFolder: () => void;
  onAddSketch: () => void;
  onZoom: (factor: number) => void;
  onResetView: () => void;
  onGrid: (patch: Partial<GridSettings>) => void;
  onExport: () => void;
  onImport: (file: File) => void;
  penOn: boolean;
  onPen: () => void;
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function Toolbar(p: Props) {
  const [page, setPage] = useState<null | 'main' | 'grid' | 'snap' | 'sync'>(null);
  const setRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const sync = useSync();
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!page) return;
    const close = (e: PointerEvent) => {
      if (!setRef.current?.contains(e.target as Node)) setPage(null);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [page]);

  // Drag a tool out of the toolbar to place it; a plain tap still adds it in the middle.
  type Tool = 'note' | 'snippet' | 'folder' | 'photo' | 'sketch' | 'pin';
  const [ghost, setGhost] = useState<{ kind: Tool; x: number; y: number; over: boolean } | null>(null);
  const photoAt = useRef<{ x: number; y: number } | undefined>(undefined);
  const dragged = useRef(false);
  const drag = (kind: Tool, onTap: () => void) => ({
    onClick: () => {
      if (dragged.current) { dragged.current = false; return; }
      onTap();
    },
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      const sx = e.clientX, sy = e.clientY, id = e.pointerId;
      let live = false;
      dragged.current = false;
      const overBar = (x: number, y: number) => !!document.elementFromPoint(x, y)?.closest('.toolbar, .settings, .pen-palette');
      const move = (ev: PointerEvent) => {
        if (ev.pointerId !== id) return;
        if (!live && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 8) return;
        live = true;
        setGhost({ kind, x: ev.clientX, y: ev.clientY, over: !overBar(ev.clientX, ev.clientY) });
      };
      const up = (ev: PointerEvent) => {
        if (ev.pointerId !== id) return;
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        setGhost(null);
        if (!live) return;
        dragged.current = true;
        setTimeout(() => (dragged.current = false), 0);
        if (ev.type === 'pointercancel' || overBar(ev.clientX, ev.clientY)) return;
        if (kind === 'photo') {
          photoAt.current = { x: ev.clientX, y: ev.clientY };
          photoRef.current?.click();
        } else p.onDropTool(kind, ev.clientX, ev.clientY);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    },
  });

  return (
    <>
    {ghost && (
      <div className={`tool-ghost ghost-${ghost.kind}${ghost.over ? ' over' : ''}`} style={{ left: ghost.x, top: ghost.y }} aria-hidden="true" />
    )}
    <div className="toolbar" ref={barRef} onPointerDown={(e) => e.stopPropagation()}>
      <button className="tb-btn tb-primary tb-drag" {...drag('note', p.onAddNote)} title="New note (N) or drag onto the canvas">
        <span className="swatch-note" /> <span className="tb-label">Note</span>
      </button>
      <button className="tb-btn tb-primary tb-drag" {...drag('snippet', p.onAddSnippet)} title="New snippet (S) or drag onto the canvas">
        <span className="swatch-snippet" /> <span className="tb-label">Snippet</span>
      </button>
      <button className="tb-btn tb-primary tb-drag" {...drag('folder', p.onAddFolder)} title="New folder (F) or drag onto the canvas">
        <span className="swatch-folder" /> <span className="tb-label">Folder</span>
      </button>
      <button className="tb-btn tb-primary tb-drag" {...drag('photo', () => { photoAt.current = undefined; photoRef.current?.click(); })} title="Add photos (or drag this onto the canvas, or paste / drop photos)">
        <svg className="flat-icon" viewBox="0 0 18 16" width="17" height="15" aria-hidden="true">
          <rect x="0.5" y="1" width="17" height="14" rx="1.5" fill="#fbf8f1" />
          <rect x="2.2" y="2.7" width="13.6" height="10.6" rx="0.6" fill="#8fb3e8" />
          <circle cx="12.4" cy="5.6" r="1.6" fill="#f5c84c" />
          <path d="M2.2 13.3 L6.6 7.6 L9.4 11 L11.2 9.2 L15.8 13.3 Z" fill="#5fae7d" />
        </svg> <span className="tb-label">Photo</span>
      </button>
      <button className="tb-btn tb-primary tb-drag" {...drag('sketch', p.onAddSketch)} title="New sketchpad (K) or drag onto the canvas">
        <span className="swatch-sketch" /> <span className="tb-label">Sketchpad</span>
      </button>
      <button className="tb-btn tb-primary tb-drag" {...drag('pin', p.onAddPin)} title="Thumbtack: drag onto an item to pin it in place">
        <span className="tb-tack"><Thumbtack size={13} /></span> <span className="tb-label">Tack</span>
      </button>
      <button className={`tb-btn tb-primary${p.penOn ? ' on active' : ''}`} onClick={p.onPen} title="Pen (P)" aria-pressed={p.penOn}>
        <svg className="flat-icon" viewBox="0 0 18 18" width="17" height="17" aria-hidden="true">
          <g transform="rotate(45 9 9)">
            <rect x="6.6" y="-1" width="4.8" height="11" rx="1.4" fill="#5b7fe0" />
            <rect x="6.6" y="7.6" width="4.8" height="1.6" fill="#f3c877" />
            <path d="M6.9 9.2 H11.1 L9 17.6 Z" fill="#f3c877" />
            <path d="M8.6 12.2 H9.4 L9 17.4 Z" fill="#1d3a8f" />
          </g>
        </svg> <span className="tb-label">Pen</span>
      </button>
      <input
        ref={photoRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) p.onAddPhotos(files, photoAt.current);
        }}
      />
    </div>
      <div className="settings" ref={setRef} onPointerDown={(e) => e.stopPropagation()}>
        <button
          className={`tb-btn tb-icon settings-btn${page ? ' active' : ''}`}
          onClick={() => setPage(page ? null : 'main')}
          title="Settings"
          aria-label="Settings"
          aria-expanded={!!page}
        >
          <svg className="flat-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" fill="#c3cee3" />
            <circle cx="12" cy="12" r="3.2" fill="#16223a" />
          </svg>
          {sync.code && <span className={`sync-dot s-${sync.status}`} />}
        </button>
        {page && (
          <div className="settings-panel">
            {page !== 'main' && (
              <button className="settings-back" onClick={() => setPage('main')}>
                <Icon d="M12 4l-6 6 6 6" /> {page === 'grid' ? 'Grid paper' : page === 'snap' ? 'Snapping' : 'Sync'}
              </button>
            )}
            {page === 'main' && (
              <>
                <div className="settings-row">
                  <span>Zoom</span>
                  <span className="settings-zoom">
                    <button className="tb-btn tb-icon" onClick={() => p.onZoom(1 / 1.25)} aria-label="Zoom out"><Icon d="M5 10h10" /></button>
                    <button className="tb-btn tb-zoom" onClick={p.onResetView} title="Back to the middle at 100%">{Math.round(p.zoom * 100)}%</button>
                    <button className="tb-btn tb-icon" onClick={() => p.onZoom(1.25)} aria-label="Zoom in"><Icon d="M5 10h10M10 5v10" /></button>
                  </span>
                </div>
                <button className="menu-item settings-nav" onClick={() => setPage('grid')}>
                  <Icon d="M3 7h14M3 13h14M7 3v14M13 3v14" /> Grid paper <span className="settings-value">{THEMES[p.grid.theme].name}</span>
                </button>
                <button className="menu-item settings-nav" onClick={() => setPage('snap')}>
                  <Icon d="M5 3.5v6.5a5 5 0 0 0 10 0V3.5h-3.2v6.5a1.8 1.8 0 0 1-3.6 0V3.5zM5 7h3.2M11.8 7H15" /> Snapping <span className="settings-value">{p.snap.enabled ? 'On' : 'Off'}</span>
                </button>
                <button className="menu-item settings-nav" onClick={() => setPage('sync')}>
                  <Icon d="M6 15h8.5a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6-1A4 4 0 0 0 6 15z" /> Sync
                  <span className="settings-value">{sync.code ? <span className={`sync-dot s-${sync.status}`} /> : 'Off'}</span>
                </button>
                <div className="settings-divider" />

          <button className="menu-item" onClick={() => { p.onExport(); setPage(null); }}>
            Export everything
            <small>A .zip with your notes as plain text and as a backup file</small>
          </button>
          <button className="menu-item" onClick={() => fileRef.current?.click()}>
            Restore from export
            <small>Replaces what's on this canvas with a backup</small>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".zip,.json,application/zip,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) p.onImport(f);
              setPage(null);
            }}
          />
        
              </>
            )}
            {page === 'grid' && <div className="settings-page">
          <div className="pop-label">Paper</div>
          <div className="theme-row">
            {(Object.keys(THEMES) as GridTheme[]).map((k) => (
              <button
                key={k}
                className={`theme-chip${p.grid.theme === k ? ' active' : ''}`}
                onClick={() => p.onGrid({ theme: k })}
                title={THEMES[k].name}
              >
                <span className="theme-dot" style={{ background: THEMES[k].paper, boxShadow: `inset 0 0 0 1px rgba(${THEMES[k].line},.5)` }} />
                {THEMES[k].name}
              </button>
            ))}
          </div>
          <label className="pop-field">
            <span>Square size</span>
            <input type="range" min={10} max={64} step={2} value={p.grid.size} onChange={(e) => p.onGrid({ size: +e.target.value })} />
          </label>
          <label className="pop-field">
            <span>Line strength</span>
            <input type="range" min={0} max={1} step={0.05} value={p.grid.strength} onChange={(e) => p.onGrid({ strength: +e.target.value })} />
          </label>
          <div className="pop-label">Bold line every</div>
          <div className="seg">
            {[0, 4, 5, 8, 10].map((n) => (
              <button key={n} className={p.grid.majorEvery === n ? 'active' : ''} onClick={() => p.onGrid({ majorEvery: n })}>
                {n === 0 ? 'None' : n}
              </button>
            ))}
          </div>
        </div>}
            {page === 'snap' && <div className="settings-page">
          <label className="switch-row">
            <span>
              Snap to grid
              <small>Hold Alt / Option while dragging to place freely</small>
            </span>
            <input type="checkbox" className="switch" checked={p.snap.enabled} onChange={(e) => p.onSnap({ enabled: e.target.checked })} />
          </label>
          <div className={p.snap.enabled ? '' : 'dimmed'}>
            <div className="pop-label">Point that snaps</div>
            <div className="anchor-row">
              <div className="anchor-pad" role="radiogroup" aria-label="Point that snaps">
                {ANCHORS.map((a) => (
                  <button
                    key={a}
                    role="radio"
                    aria-checked={p.snap.anchor === a}
                    aria-label={ANCHOR_NAMES[a]}
                    title={ANCHOR_NAMES[a]}
                    className={`anchor-dot${p.snap.anchor === a ? ' active' : ''}`}
                    onClick={() => p.onSnap({ anchor: a, enabled: true })}
                  />
                ))}
              </div>
              <div className="anchor-name">{ANCHOR_NAMES[p.snap.anchor]}</div>
            </div>
            <div className="pop-label">Snap to</div>
            <div className="seg">
              <button className={p.snap.to === 'minor' ? 'active' : ''} onClick={() => p.onSnap({ to: 'minor', enabled: true })}>Every square</button>
              <button className={p.snap.to === 'major' ? 'active' : ''} onClick={() => p.onSnap({ to: 'major', enabled: true })} disabled={p.grid.majorEvery === 0}>Bold lines</button>
            </div>
          </div>
        </div>}
            {page === 'sync' && <SyncPanel />}
          </div>
        )}
      </div>
    </>
  );
}
