import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { Item } from '../types';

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

function autosize(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = '0px';
  el.style.height = el.scrollHeight + 'px';
}

export const ItemView = memo(function ItemView({ item, zoom, selected, editing, onSelect, onChange, onDelete, onStopEditing, snapTo }: Props) {
  const titleRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const snippetRef = useRef<HTMLTextAreaElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const focusTarget = useRef<'title' | 'body'>('body');
  const drag = useRef<{ id: number; sx: number; sy: number; ix: number; iy: number; moved: boolean } | null>(null);

  useLayoutEffect(() => {
    autosize(bodyRef.current);
    autosize(snippetRef.current);
  }, [item.body, item.kind]);

  // Focus the field the user tapped when editing starts.
  useEffect(() => {
    if (!editing) return;
    const el = item.kind === 'snippet' ? snippetRef.current : focusTarget.current === 'title' ? titleRef.current : bodyRef.current;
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
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ix: item.x, iy: item.y, moved: false };
    // Remember which field was under the finger so a tap can edit that one.
    const tr = titleRef.current?.getBoundingClientRect();
    focusTarget.current = tr && e.clientY <= tr.bottom ? 'title' : 'body';
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) {
      d.moved = true;
      onSelect(item.id, false);
    }
    let x = d.ix + dx / zoom;
    let y = d.iy + dy / zoom;
    // Hold Alt/Option to place freely even when snapping is on.
    const el = rootRef.current;
    if (el && !e.altKey) ({ x, y } = snapTo(x, y, el.offsetWidth, el.offsetHeight));
    onChange(item.id, { x, y });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.moved) onSelect(item.id, true);
  };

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

  const common = {
    ref: rootRef,
    'data-id': item.id,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: onPointerUp,
    onKeyDown,
    style: {
      transform: `translate(${item.x}px, ${item.y}px) rotate(${item.rotation}deg)`,
      zIndex: item.z,
    } as React.CSSProperties,
  };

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

  if (item.kind === 'snippet') {
    return (
      <div {...common} className={`item snippet-wrap${selected ? ' selected' : ''}${editing ? ' editing' : ''}`}>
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
        {deleteButton}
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
    </div>
  );
});
