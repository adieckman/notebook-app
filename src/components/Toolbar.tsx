import { useEffect, useRef, useState } from 'react';
import type { GridSettings, GridTheme, SnapSettings } from '../types';
import { ANCHORS, ANCHOR_NAMES } from '../snap';
import { SyncPanel } from './SyncPanel';
import { useSync } from '../sync';
import { THEMES } from '../themes';

interface Props {
  zoom: number;
  grid: GridSettings;
  snap: SnapSettings;
  onSnap: (patch: Partial<SnapSettings>) => void;
  onAddNote: () => void;
  onAddSnippet: () => void;
  onAddPhotos: (files: File[]) => void;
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
  const [open, setOpen] = useState<null | 'grid' | 'snap' | 'sync' | 'menu'>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const sync = useSync();
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpen(null);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  return (
    <div className="toolbar" ref={barRef} onPointerDown={(e) => e.stopPropagation()}>
      <button className="tb-btn tb-primary" onClick={p.onAddNote} title="New note (N)">
        <span className="swatch-note" /> <span className="tb-label">Note</span>
      </button>
      <button className="tb-btn tb-primary" onClick={p.onAddSnippet} title="New snippet (S)">
        <span className="swatch-snippet" /> <span className="tb-label">Snippet</span>
      </button>
      <button className="tb-btn tb-primary" onClick={p.onAddFolder} title="New folder (F)">
        <span className="swatch-folder" /> <span className="tb-label">Folder</span>
      </button>
      <button className="tb-btn tb-primary" onClick={p.onAddSketch} title="New sketch card (K)">
        <span className="swatch-sketch" /> <span className="tb-label">Sketch</span>
      </button>
      <button className="tb-btn tb-primary" onClick={() => photoRef.current?.click()} title="Add photos (or paste / drop them on the canvas)">
        <Icon d="M3 6.5A1.5 1.5 0 0 1 4.5 5h2l1.2-1.6h4.6L13.5 5h2A1.5 1.5 0 0 1 17 6.5v8a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5zM10 13.2a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4z" /> <span className="tb-label">Photo</span>
      </button>
      <button className={`tb-btn tb-primary${p.penOn ? ' on active' : ''}`} onClick={p.onPen} title="Draw (P)" aria-pressed={p.penOn}>
        <Icon d="M13.6 3.6l2.8 2.8L7.5 15.3 4 16l.7-3.5zM11.8 5.4l2.8 2.8" /> <span className="tb-label">Draw</span>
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
          if (files.length) p.onAddPhotos(files);
        }}
      />
      <span className="tb-sep" />
      <button className="tb-btn tb-icon tb-zoombtn" onClick={() => p.onZoom(1 / 1.25)} title="Zoom out" aria-label="Zoom out">
        <Icon d="M5 10h10" />
      </button>
      <button className="tb-btn tb-zoom" onClick={p.onResetView} title="Back to the middle at 100%">
        {Math.round(p.zoom * 100)}%
      </button>
      <button className="tb-btn tb-icon tb-zoombtn" onClick={() => p.onZoom(1.25)} title="Zoom in" aria-label="Zoom in">
        <Icon d="M5 10h10M10 5v10" />
      </button>
      <span className="tb-sep tb-zoombtn" />
      <button
        className={`tb-btn tb-icon${open === 'grid' ? ' active' : ''}`}
        onClick={() => setOpen(open === 'grid' ? null : 'grid')}
        title="Grid"
        aria-label="Grid settings"
      >
        <Icon d="M3 7h14M3 13h14M7 3v14M13 3v14" />
      </button>
      <button
        className={`tb-btn tb-icon${open === 'snap' ? ' active' : ''}${p.snap.enabled ? ' on' : ''}`}
        onClick={() => setOpen(open === 'snap' ? null : 'snap')}
        title={p.snap.enabled ? 'Snapping is on' : 'Snapping is off'}
        aria-label="Snapping settings"
      >
        <Icon d="M5 3.5v6.5a5 5 0 0 0 10 0V3.5h-3.2v6.5a1.8 1.8 0 0 1-3.6 0V3.5zM5 7h3.2M11.8 7H15" />
      </button>
      <button
        className={`tb-btn tb-icon${open === 'sync' ? ' active' : ''}`}
        onClick={() => setOpen(open === 'sync' ? null : 'sync')}
        title="Sync"
        aria-label="Sync"
      >
        <Icon d="M6 15h8.5a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6-1A4 4 0 0 0 6 15z" />
        {sync.code && <span className={`sync-dot s-${sync.status}`} />}
      </button>
      <button
        className={`tb-btn tb-icon${open === 'menu' ? ' active' : ''}`}
        onClick={() => setOpen(open === 'menu' ? null : 'menu')}
        title="More"
        aria-label="More"
      >
        <Icon d="M4.5 10h.01M10 10h.01M15.5 10h.01" />
      </button>

      {open === 'grid' && (
        <div className="popover">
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
        </div>
      )}

      {open === 'snap' && (
        <div className="popover">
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
        </div>
      )}

      {open === 'sync' && <SyncPanel />}

      {open === 'menu' && (
        <div className="popover popover-menu">
          <button className="menu-item" onClick={() => { p.onExport(); setOpen(null); }}>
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
              setOpen(null);
            }}
          />
        </div>
      )}
    </div>
  );
}
