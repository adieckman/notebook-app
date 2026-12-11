import { parseStrokes, penHex, simplify, strokePath, type Stroke } from '../drawing';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Item } from '../types';
import { colorHex, paletteFor } from '../themes';
import { usePhotoUrl } from '../photos';

interface Props {
  item: Item;
  zoom: number;
  selected: boolean;
  editing: boolean;
  onSelect: (id: string, edit: boolean) => void;
  onChange: (id: string, patch: Partial<Item>) => void;
  onDelete: (id: string) => void;
  onStopEditing: () => void;
  /** Returns where an item dropped at (x, y) with size (w, h) should land. */
  snapTo: (x: number, y: number, w: number, h: number) => { x: number; y: number };
  /** While dragging: the pointer's screen position (null when the drag ends). */
  onDragOver: (id: string, pt: { x: number; y: number } | null) => void;
  /** Drag finished; returns true if the item was dropped into a folder. */
  onDropAt: (id: string, pt: { x: number; y: number }) => boolean;
  onOpen: (id: string) => void;
  childCount: number;
  dropTarget: boolean;
  /** Being dragged over a folder: shrink so the folder stays visible. */
  shrink: boolean;
  /** Another item is held on this one: 'arm' while waiting, 'ready' once letting go will make a folder. */
  merge?: 'arm' | 'ready';
  /** Ready to merge: where this item tucks into the ghost folder (offset in world units, and scale). */
  pose?: { dx: number; dy: number; s: number };
  /** Held in place by a thumbtack: can't be moved, resized or deleted. */
  locked?: boolean;
  /** Set only while this Sketch card is open for drawing. */
  sketchPen?: { color: string; size: number };
}

/** Small deterministic random so a snippet's torn edge never changes shape. */
function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function tornClipPath(id: string): string {
  const rnd = seeded(id);
  const steps = 7;
  const pts: string[] = ['0px 0%'];
  pts.push('calc(100% - 0px) 0%');
  for (let i = 1; i < steps; i++) pts.push(`calc(100% - ${(rnd() * 7).toFixed(1)}px) ${((i / steps) * 100).toFixed(1)}%`);
  pts.push('calc(100% - 2px) 100%', '3px 100%');
  for (let i = steps - 1; i > 0; i--) pts.push(`${(rnd() * 7).toFixed(1)}px ${((i / steps) * 100).toFixed(1)}%`);
  return `polygon(${pts.join(', ')})`;
}

function PhotoImage({ imageId }: { imageId: string }) {
  const url = usePhotoUrl(imageId);
  if (!url) return <div className="photo-missing">Photo is syncing…</div>;
  return <img src={url} alt="" draggable={false} />;
}

function autosize(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = '0px';
  el.style.height = el.scrollHeight + 'px';
}

const DrawingSvg = memo(function DrawingSvg({ item }: { item: Item }) {
  const paths = useMemo(() => parseStrokes(item.body).map((s) => ({ d: strokePath(s), fill: penHex(s.c) })), [item.body]);
  return (
    <svg className="drawing-svg" width={item.w} height={item.h} viewBox={`0 0 ${item.w} ${item.h}`}>
      {paths.map((p, i) => <path key={i} d={p.d} fill={p.fill} />)}
    </svg>
  );
});

/** The drawing surface of an open Sketch card: a finger, mouse or Pencil draws; strokes are saved relative to the card. */
function SketchPad({ zoom, pen, onStroke }: { zoom: number; pen: { color: string; size: number }; onStroke: (s: Stroke) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const cur = useRef<{ id: number; pts: number[][] } | null>(null);
  const [live, setLive] = useState<Stroke | null>(null);
  const pt = (e: { clientX: number; clientY: number; pressure: number; pointerType: string }) => {
    // Relative to the whole sheet (the pad starts below the grip strip).
    const r = ref.current!.parentElement!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / zoom) * 10) / 10, Math.round(((e.clientY - r.top) / zoom) * 10) / 10, e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5];
  };
  const stroke = (pts: number[][]): Stroke => ({ c: pen.color, s: pen.size, p: pts.flat() });
  return (
    <div
      ref={ref}
      className="sketch-pad"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (cur.current) return;
        ref.current!.setPointerCapture(e.pointerId);
        cur.current = { id: e.pointerId, pts: [pt(e)] };
        setLive(stroke(cur.current.pts));
      }}
      onPointerMove={(e) => {
        const c = cur.current;
        if (!c || c.id !== e.pointerId) return;
        const evs = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [];
        if (evs.length > 1) for (const ce of evs) c.pts.push(pt(ce));
        else c.pts.push(pt(e));
        setLive(stroke(c.pts));
      }}
      onPointerUp={(e) => {
        const c = cur.current;
        if (!c || c.id !== e.pointerId) return;
        cur.current = null;
        setLive(null);
        const pts = c.pts.length === 1 ? [c.pts[0], [c.pts[0][0] + 0.1, c.pts[0][1] + 0.1, c.pts[0][2]]] : simplify(c.pts, 0.5);
        onStroke(stroke(pts));
      }}
      onPointerCancel={() => { cur.current = null; setLive(null); }}
    >
      {live && (
        <svg className="drawing-svg" width="100%" height="100%">
          <path d={strokePath(live, false)} fill={penHex(live.c)} />
        </svg>
      )}
    </div>
  );
}

export const ItemView = memo(function ItemView({ item, zoom, selected, editing, onSelect, onChange, onDelete, onStopEditing, snapTo, onDragOver, onDropAt, onOpen, childCount, dropTarget, shrink, merge, pose, locked, sketchPen }: Props) {
  const titleRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const snippetRef = useRef<HTMLTextAreaElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const grab = useRef({ x: 0, y: 0 });
  const focusTarget = useRef<'title' | 'body'>('body');
  const drag = useRef<{ id: number; sx: number; sy: number; ix: number; iy: number; moved: boolean } | null>(null);

  // Something just added here drops gently into place instead of popping in.
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el || item.kind === 'drawing' || Date.now() - item.createdAt > 900) return;
    el.dataset.drop = '';
    const done = () => delete el.dataset.drop;
    el.addEventListener('animationend', done, { once: true });
    const t = setTimeout(done, 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    autosize(bodyRef.current);
    autosize(snippetRef.current);
  }, [item.body, item.kind]);

  // Focus the field the user tapped when editing starts.
  useEffect(() => {
    if (!editing) return;
    const el = item.kind === 'snippet' ? snippetRef.current : item.kind === 'folder' || focusTarget.current === 'title' ? titleRef.current : bodyRef.current;
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true });
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
  }, [editing, item.kind]);

  const onPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    // While editing, let taps inside the text behave like normal text fields.
    if (editing && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) return;
    if (t.closest('.item-delete')) return;
    e.preventDefault();
    // Follow the pointer on the whole window (more reliable than pointer capture while the item restyles).
    const move = (ev: PointerEvent) => handlers.current.move(ev);
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      handlers.current.up(ev);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ix: item.x, iy: item.y, moved: false };
    // Where the item was grabbed, so it can shrink toward the finger over a folder.
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    grab.current = { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
    // Remember which field was under the finger so a tap can edit that one.
    const tr = titleRef.current?.getBoundingClientRect();
    focusTarget.current = tr && e.clientY <= tr.bottom ? 'title' : 'body';
  };

  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (locked) {
      // Pinned: it stays put, and gives a little tug against the tack so you know why.
      if (!d.moved) { d.moved = true; const el = rootRef.current; if (el) { delete el.dataset.tug; void el.offsetWidth; el.dataset.tug = ''; } }
      return;
    }
    if (!d.moved) {
      d.moved = true;
      // Moving a Sketch card by its top strip keeps it open for drawing.
      onSelect(item.id, item.kind === 'sketch' && editing);
    }
    let x = d.ix + dx / zoom;
    let y = d.iy + dy / zoom;
    // Hold Alt/Option to place freely even when snapping is on.
    const el = rootRef.current;
    if (el && !e.altKey && item.kind !== 'pin') ({ x, y } = snapTo(x, y, el.offsetWidth, el.offsetHeight));
    onChange(item.id, { x, y });
    onDragOver(item.id, { x: e.clientX, y: e.clientY });
  };

  const onPointerUp = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (d.moved && locked) return;
    if (d.moved) {
      onDragOver(item.id, null);
      if (onDropAt(item.id, { x: e.clientX, y: e.clientY })) return;
      return;
    }
    // Folders: a tap selects (and lets you rename); a tap on a selected folder opens it.
    if (item.kind === 'folder' && selected && !editing) {
      const t = e.target as HTMLElement;
      if (!t.closest('.folder-label')) return onOpen(item.id);
    }
    onSelect(item.id, true);
  };

  const handlers = useRef({ move: onPointerMove, up: onPointerUp });
  handlers.current = { move: onPointerMove, up: onPointerUp };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      (e.target as HTMLElement).blur();
      onStopEditing();
    }
    if (item.kind === 'note' && e.key === 'Enter' && e.target === titleRef.current) {
      e.preventDefault();
      bodyRef.current?.focus();
    }
  };

  const clip = useMemo(() => tornClipPath(item.id), [item.id]);

  // Rotate handle: drag around the item's centre. Snaps to 0/45/90… within 4°, Shift for 15° steps.
  const [rotating, setRotating] = useState(false);
  const rotStart = useRef({ pointer: 0, item: 0 });
  const angleTo = (e: React.PointerEvent) => {
    const r = rootRef.current!.getBoundingClientRect();
    return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
  };
  const onRotateDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    rotStart.current = { pointer: angleTo(e), item: item.rotation };
    setRotating(true);
  };
  const onRotateMove = (e: React.PointerEvent) => {
    if (!rotating) return;
    let a = rotStart.current.item + angleTo(e) - rotStart.current.pointer;
    a = ((((a + 180) % 360) + 360) % 360) - 180;
    if (e.shiftKey) a = Math.round(a / 15) * 15;
    else {
      const near = Math.round(a / 45) * 45;
      if (Math.abs(a - near) < 4) a = near;
    }
    onChange(item.id, { rotation: Math.round(a * 10) / 10 });
  };
  const rotateHandle = selected && (
    <>
      <button
        className="item-rotate"
        title="Drag to rotate · double-click to straighten"
        aria-label="Rotate"
        onPointerDown={onRotateDown}
        onPointerMove={onRotateMove}
        onPointerUp={() => setRotating(false)}
        onPointerCancel={() => setRotating(false)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onChange(item.id, { rotation: 0 });
        }}
      >
        <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
          <path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.5v2.8h-2.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {rotating && <div className="rotate-readout">{Math.round(item.rotation)}°</div>}
    </>
  );

  const common = {
    ref: rootRef,
    'data-id': item.id,
    'data-kind': item.kind,
    'data-shrink': shrink ? '' : undefined,
    'data-merge': merge,
    'data-merge-pose': pose ? '' : undefined,
    'data-locked': locked ? '' : undefined,
    onPointerDown,
    onKeyDown,
    style: {
      transform: `translate(${item.x}px, ${item.y}px) translate(var(--mdx, 0px), var(--mdy, 0px)) rotate(calc(${item.rotation}deg + var(--wig, 0deg))) scale(var(--ms, 1))`,
      ...(pose ? { ['--mdx' as string]: `${pose.dx}px`, ['--mdy' as string]: `${pose.dy}px`, ['--ms' as string]: pose.s } : null),
      // Ink sits above notes like annotations; it only catches taps on the lines themselves.
      zIndex: item.kind === 'pin' ? item.z + 1_500_000 : item.kind === 'drawing' ? item.z + 1_000_000 : item.z,
      transformOrigin: shrink && !pose ? `${grab.current.x}px ${grab.current.y}px` : undefined,
      ['--paper' as string]: colorHex(item.kind, item.color),
    } as React.CSSProperties,
  };

  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    if (!selected) setPaletteOpen(false);
  }, [selected]);
  const palette = paletteFor(item.kind);
  const current = palette.find((c) => c.key === item.color) ?? palette[0];
  const colorControl = selected && (
    <>
      <button
        className="item-color"
        title="Paper color"
        aria-label="Paper color"
        aria-expanded={paletteOpen}
        style={{ background: current.hex }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setPaletteOpen((o) => !o);
        }}
      />
      {paletteOpen && (
        <div className="item-palette" role="radiogroup" aria-label="Paper color" onPointerDown={(e) => e.stopPropagation()}>
          {palette.map((c) => (
            <button
              key={c.key}
              role="radio"
              aria-checked={c.key === current.key}
              aria-label={c.name}
              title={c.name}
              className={`palette-swatch${c.key === current.key ? ' active' : ''}`}
              style={{ background: c.hex }}
              onClick={(e) => {
                e.stopPropagation();
                onChange(item.id, { color: c.key });
              }}
            />
          ))}
        </div>
      )}
    </>
  );

  const deleteButton = selected && (
    <button
      className="item-delete"
      title="Delete"
      aria-label="Delete"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onDelete(item.id);
      }}
    >
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    </button>
  );

  if (item.kind === 'folder') {
    return (
      <div
        {...common}
        className={`item folder${selected ? ' selected' : ''}${editing ? ' editing' : ''}${dropTarget ? ' drop-target' : ''}`}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onOpen(item.id);
        }}
      >
        <div className="folder-back" />
        <div className="folder-paper" />
        <div className="folder-front">
          <input
            ref={titleRef}
            className="folder-label"
            value={item.title}
            placeholder="Folder name"
            readOnly={!editing}
            tabIndex={editing ? 0 : -1}
            onChange={(e) => onChange(item.id, { title: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                (e.target as HTMLElement).blur();
                onStopEditing();
              }
            }}
          />
          <div className="folder-count">{childCount === 0 ? 'Empty' : childCount === 1 ? '1 item' : `${childCount} items`}</div>
        </div>
        {selected && (
          <button
            className="folder-open"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onOpen(item.id);
            }}
          >
            Open
            <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
              <path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
        {deleteButton}
        {colorControl}
      </div>
    );
  }

  if (item.kind === 'sketch') {
    return (
      <div {...common} className={`item sketch${selected ? ' selected' : ''}${editing ? ' editing' : ''}`}>
        <div className="sketch-paper" style={{ width: item.w || 300, height: item.h || 230 }}>
          <div className="sketch-grip" title="Drag to move" />
          <DrawingSvg item={item} />
          {editing && sketchPen && (
            <SketchPad
              zoom={zoom}
              pen={sketchPen}
              onStroke={(s) => onChange(item.id, { body: JSON.stringify([...parseStrokes(item.body), s]) })}
            />
          )}
          {!item.body.length || item.body === '[]' ? <div className="sketch-hint">{editing ? 'Draw here' : 'Tap to draw'}</div> : null}
        </div>
        {deleteButton}
        {colorControl}
        {selected && <ResizeHandle item={{ ...item, w: item.w || 300, h: item.h || 230 }} zoom={zoom} onChange={onChange} />}
      </div>
    );
  }

  if (item.kind === 'pin') {
    return (
      <div {...common} className={`item pin${selected ? ' selected' : ''}${item.body ? ' holding' : ''}`} title={item.body ? 'Pinned in place. Drag the tack away to unpin.' : 'Drop on an item to pin it in place'}>
        <Thumbtack size={24} />
      </div>
    );
  }

  if (item.kind === 'drawing') {
    return (
      <div {...common} className={`item drawing${selected ? ' selected' : ''}`} style={{ ...common.style, width: item.w, height: item.h }}>
        <DrawingSvg item={item} />
        {deleteButton}
      </div>
    );
  }

  if (item.kind === 'photo') {
    return (
      <div {...common} className={`item photo${selected ? ' selected' : ''}`}>
        <div className="photo-frame" style={{ width: item.w, height: item.h }}>
          <PhotoImage imageId={item.imageId} />
        </div>
        {deleteButton}
        {rotateHandle}
        {selected && <ResizeHandle item={item} zoom={zoom} onChange={onChange} />}
      </div>
    );
  }

  if (item.kind === 'snippet') {
    return (
      <div {...common} className={`item snippet-wrap${selected ? ' selected' : ''}${editing ? ' editing' : ''}`}>
        <div className="snippet-shadow">
        <div className="snippet" style={{ clipPath: clip }}>
          <textarea
            ref={snippetRef}
            className="snippet-text"
            value={item.body}
            placeholder="snippet"
            spellCheck={false}
            readOnly={!editing}
            tabIndex={editing ? 0 : -1}
            rows={1}
            style={{ width: `${Math.min(40, Math.max(8, ...item.body.split('\n').map((l) => l.length + 1)))}ch` }}
            onChange={(e) => onChange(item.id, { body: e.target.value })}
          />
        </div>
        </div>
        {deleteButton}
        {rotateHandle}
        {colorControl}
      </div>
    );
  }

  return (
    <div {...common} className={`item note${selected ? ' selected' : ''}${editing ? ' editing' : ''}`}>
      <input
        ref={titleRef}
        className="note-title"
        value={item.title}
        placeholder="Title"
        readOnly={!editing}
        tabIndex={editing ? 0 : -1}
        onChange={(e) => onChange(item.id, { title: e.target.value })}
      />
      <textarea
        ref={bodyRef}
        className="note-body"
        value={item.body}
        placeholder="Take a note…"
        readOnly={!editing}
        tabIndex={editing ? 0 : -1}
        rows={1}
        onChange={(e) => onChange(item.id, { body: e.target.value })}
      />
      {deleteButton}
      {colorControl}
    </div>
  );
});

/** Bottom-right handle that scales a photo, keeping its shape. */
function ResizeHandle({ item, zoom, onChange }: { item: Item; zoom: number; onChange: Props['onChange'] }) {
  const start = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  return (
    <button
      className="item-resize"
      title="Drag to resize"
      aria-label="Resize"
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, y: e.clientY, w: item.w, h: item.h };
      }}
      onPointerMove={(e) => {
        const s0 = start.current;
        if (!s0) return;
        const r = (item.rotation * Math.PI) / 180;
        const dx = (e.clientX - s0.x) / zoom;
        const dy = (e.clientY - s0.y) / zoom;
        // Distance moved along the photo's own diagonal, so it feels right when rotated.
        const along = ((dx * Math.cos(r) + dy * Math.sin(r)) * s0.w + (-dx * Math.sin(r) + dy * Math.cos(r)) * s0.h) / Math.hypot(s0.w, s0.h);
        const k = Math.max(60 / s0.w, (Math.hypot(s0.w, s0.h) + along) / Math.hypot(s0.w, s0.h));
        onChange(item.id, { w: Math.round(s0.w * k), h: Math.round(s0.h * k) });
      }}
      onPointerUp={() => (start.current = null)}
      onPointerCancel={() => (start.current = null)}
    >
      <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
        <path d="M6 13h7V6M13 13L4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/** Abe's thumbtack. The point goes in at (14.5, 36). */
export function Thumbtack({ size = 30 }: { size?: number }) {
  return (
    <svg className="thumbtack" width={size} height={size * 1.5} viewBox="0 0 30 45" fill="none" aria-hidden="true">
      <g className="thumbtack-shadow" opacity="0.2" style={{ mixBlendMode: 'multiply' }}>
        <circle cx="14.5002" cy="36.5" r="6.8" fill="black" />
      </g>
      <ellipse cx="14.4355" cy="34.6938" rx="3.11515" ry="5.7111" fill="#5B4734" />
      <circle cx="14.5342" cy="26.999" r="11.6299" fill="#A91A0E" />
      <ellipse cx="14.5342" cy="25.3376" rx="11.6299" ry="9.96847" fill="#D63929" />
      <ellipse cx="14.5336" cy="23.8837" rx="10.1761" ry="8.72241" fill="#931106" />
      <circle cx="14.5374" cy="14.5374" r="14.5374" fill="#A91A0E" />
      <ellipse cx="14.5374" cy="12.4606" rx="14.5374" ry="12.4606" fill="#D63929" />
      <ellipse cx="14.5369" cy="12.4608" rx="8.72241" ry="7.47635" fill="#E84736" />
    </svg>
  );
}
