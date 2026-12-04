import { useEffect, useRef, useState } from 'react';
import type { GridSettings, GridTheme } from '../types';
import { THEMES } from '../themes';

interface Props {
  zoom: number;
  grid: GridSettings;
  onAddNote: () => void;
  onAddSnippet: () => void;
  onZoom: (factor: number) => void;
  onResetView: () => void;
  onGrid: (patch: Partial<GridSettings>) => void;
  onExport: () => void;
  onImport: (file: File) => void;
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function Toolbar(p: Props) {
  const [open, setOpen] = useState<null | 'grid' | 'menu'>(null);
  const fileRef = useRef<HTMLInputElement>(null);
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
        <span className="swatch-note" /> Note
      </button>
      <button className="tb-btn tb-primary" onClick={p.onAddSnippet} title="New snippet (S)">
        <span className="swatch-snippet" /> Snippet
      </button>
      <span className="tb-sep" />
      <button className="tb-btn tb-icon" onClick={() => p.onZoom(1 / 1.25)} title="Zoom out" aria-label="Zoom out">
        <Icon d="M5 10h10" />
      </button>
      <button className="tb-btn tb-zoom" onClick={p.onResetView} title="Back to the middle at 100%">
        {Math.round(p.zoom * 100)}%
      </button>
      <button className="tb-btn tb-icon" onClick={() => p.onZoom(1.25)} title="Zoom in" aria-label="Zoom in">
        <Icon d="M5 10h10M10 5v10" />
      </button>
      <span className="tb-sep" />
      <button
        className={`tb-btn tb-icon${open === 'grid' ? ' active' : ''}`}
        onClick={() => setOpen(open === 'grid' ? null : 'grid')}
        title="Grid"
        aria-label="Grid settings"
      >
        <Icon d="M3 7h14M3 13h14M7 3v14M13 3v14" />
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
