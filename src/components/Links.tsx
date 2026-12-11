import { useLayoutEffect, useRef, useState } from 'react';
import type { Item } from '../types';
import { store } from '../store';

/** A link is stored as an item of kind 'link' whose body is {"a": id, "b": id}. */
export function linkEnds(it: Item): { a: string; b: string } | null {
  try {
    const v = JSON.parse(it.body);
    return typeof v?.a === 'string' && typeof v?.b === 'string' ? v : null;
  } catch {
    return null;
  }
}

type Box = { x: number; y: number; w: number; h: number };
type Pt = { x: number; y: number };

/** Leave from the side of A that faces B, arrive at the side of B that faces A, with a soft S-curve. */
function curve(A: Box, B: Box | Pt) {
  const bw = 'w' in B ? B.w : 0, bh = 'h' in B ? B.h : 0;
  const ca = { x: A.x + A.w / 2, y: A.y + A.h / 2 }, cb = { x: B.x + bw / 2, y: B.y + bh / 2 };
  const dx = cb.x - ca.x, dy = cb.y - ca.y;
  const horiz = Math.abs(dx) / (A.w + bw + 1) >= Math.abs(dy) / (A.h + bh + 1);
  const sx = Math.sign(dx) || 1, sy = Math.sign(dy) || 1;
  const p0 = horiz ? { x: ca.x + sx * A.w / 2, y: ca.y } : { x: ca.x, y: ca.y + sy * A.h / 2 };
  const p1 = horiz ? { x: cb.x - sx * bw / 2, y: cb.y } : { x: cb.x, y: cb.y - sy * bh / 2 };
  const k = Math.max(30, Math.min(160, Math.hypot(p1.x - p0.x, p1.y - p0.y) * 0.4));
  const c0 = horiz ? { x: p0.x + sx * k, y: p0.y } : { x: p0.x, y: p0.y + sy * k };
  const c1 = horiz ? { x: p1.x - sx * k, y: p1.y } : { x: p1.x, y: p1.y - sy * k };
  return {
    d: `M${p0.x} ${p0.y} C${c0.x} ${c0.y} ${c1.x} ${c1.y} ${p1.x} ${p1.y}`,
    p0, p1,
    mid: { x: (p0.x + 3 * c0.x + 3 * c1.x + p1.x) / 8, y: (p0.y + 3 * c0.y + 3 * c1.y + p1.y) / 8 },
  };
}

/** Detective-board string: pinned where the twine would attach, sagging under its own weight. */
function hang(A: Box, B: Box) {
  // Same attachment points as the twine: the sides of the two items that face each other.
  const { p0, p1 } = curve(A, B);
  const dx = p1.x - p0.x;
  // The wider the span, the more it droops; a near-vertical string barely sags.
  const sag = Math.min(180, 10 + Math.abs(dx) * 0.22);
  // Don't let the string swing far below its lower pin (it would hook back up).
  const floor = Math.max(p0.y, p1.y) + sag * 0.4;
  const c0 = { x: p0.x + dx * 0.3, y: Math.min(p0.y + sag, floor) }, c1 = { x: p1.x - dx * 0.3, y: Math.min(p1.y + sag, floor) };
  return {
    d: `M${p0.x} ${p0.y} C${c0.x} ${c0.y} ${c1.x} ${c1.y} ${p1.x} ${p1.y}`,
    p0, p1,
    mid: { x: (p0.x + 3 * c0.x + 3 * c1.x + p1.x) / 8, y: (p0.y + 3 * c0.y + 3 * c1.y + p1.y) / 8 },
  };
}

interface Props {
  all: Record<string, Item>;
  /** Items on the current desk (links show only when both ends are here). */
  visible: Item[];
  selected: string | null;
  zoom: number;
  onSelect: (id: string | null) => void;
  onCreate: (a: string, b: string) => void;
  onDelete: (id: string) => void;
}

export function Links({ all, visible, selected, zoom, onSelect, onCreate, onDelete }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  // Item sizes, read from the page (notes grow with their text).
  const [sizes, setSizes] = useState<Record<string, { w: number; h: number }>>({});
  useLayoutEffect(() => {
    const layer = ref.current?.parentElement;
    if (!layer) return;
    const next: Record<string, { w: number; h: number }> = {};
    let changed = false;
    for (const el of layer.querySelectorAll<HTMLElement>(':scope > .item[data-id]')) {
      const id = el.dataset.id!, w = el.offsetWidth, h = el.offsetHeight;
      next[id] = { w, h };
      if (sizes[id]?.w !== w || sizes[id]?.h !== h) changed = true;
    }
    if (changed || Object.keys(next).length !== Object.keys(sizes).length) setSizes(next);
  });

  const byId = new Map(visible.map((it) => [it.id, it]));
  const box = (id: string): Box | null => {
    const it = byId.get(id), s = sizes[id];
    return it && s ? { x: it.x, y: it.y, w: s.w, h: s.h } : null;
  };

  // Dragging a new link out of the selected item's dot.
  const [draft, setDraft] = useState<{ from: string; to: Pt; target: string | null } | null>(null);
  const toWorld = (cx: number, cy: number): Pt => {
    const l = ref.current!.parentElement!.getBoundingClientRect();
    return { x: (cx - l.left) / zoom, y: (cy - l.top) / zoom };
  };
  const targetAt = (cx: number, cy: number, from: string) => {
    for (const el of document.elementsFromPoint(cx, cy)) {
      const it = (el as HTMLElement).closest?.('.layer > .item[data-id]') as HTMLElement | null;
      if (it && it.dataset.id !== from && byId.has(it.dataset.id!)) return it.dataset.id!;
    }
    return null;
  };

  const links = Object.values(all).filter((it) => it.kind === 'link');
  const shown = links.flatMap((l) => {
    const e = linkEnds(l);
    const A = e && box(e.a), B = e && box(e.b);
    const red = l.color === 'red';
    return A && B ? [{ id: l.id, red, ...(red ? hang(A, B) : curve(A, B)) }] : [];
  });

  const src = selected && byId.get(selected) && byId.get(selected)!.kind !== 'link' ? box(selected) : null;
  const dotAt = src ? { x: src.x + src.w + 20, y: src.y + src.h / 2 } : null;
  const draftFrom = draft ? box(draft.from) : null;
  const draftTo = draft?.target ? box(draft.target) : null;
  const sel = shown.find((s) => s.id === selected);

  return (
    <>
      <svg ref={ref} className="links" width="1" height="1">
        {shown.filter((s) => !s.red).map((s) => (
          <g key={s.id} className={`link${s.id === selected ? ' selected' : ''}`}>
            <path className="link-hit" d={s.d}
              onPointerDown={(e) => { e.stopPropagation(); (document.activeElement as HTMLElement | null)?.blur?.(); onSelect(s.id); }} />
            <path className="link-glow" d={s.d} />
            <path className="link-line" d={s.d} />
            <path className="link-shine" d={s.d} />
            <path className="link-twist" d={s.d} />
            <circle className="link-end" cx={s.p0.x} cy={s.p0.y} r={1.9} />
            <circle className="link-end" cx={s.p1.x} cy={s.p1.y} r={1.9} />
          </g>
        ))}
      </svg>
      <svg className="links links-top" width="1" height="1">
        {shown.filter((s) => s.red).map((s) => (
          <g key={s.id} className={`link red${s.id === selected ? ' selected' : ''}`}>
            <path className="link-hit" d={s.d}
              onPointerDown={(e) => { e.stopPropagation(); (document.activeElement as HTMLElement | null)?.blur?.(); onSelect(s.id); }} />
            <path className="link-glow" d={s.d} />
            <path className="link-line" d={s.d} />
            <path className="link-shine" d={s.d} />
            {[s.p0, s.p1].map((p, i) => (
              <g key={i} className="link-pin">
                <circle cx={p.x} cy={p.y + 1.5} r={5} className="link-pin-shadow" />
                <circle cx={p.x} cy={p.y} r={4.6} className="link-pin-head" />
                <circle cx={p.x - 1.4} cy={p.y - 1.5} r={1.5} className="link-pin-shine" />
              </g>
            ))}
          </g>
        ))}
        {draft && draftFrom && (() => {
          const c = curve(draftFrom, draftTo ?? draft.to);
          return (
            <g className="link drafting">
              {draftTo && <rect className="link-target" x={draftTo.x - 6} y={draftTo.y - 6} width={draftTo.w + 12} height={draftTo.h + 12} rx={10} />}
              <path className="link-line" d={c.d} />
              <path className="link-shine" d={c.d} />
              <path className="link-twist" d={c.d} />
              <circle className="link-end" cx={c.p0.x} cy={c.p0.y} r={1.9} />
              <circle className="link-end" cx={c.p1.x} cy={c.p1.y} r={1.9} />
            </g>
          );
        })()}
      </svg>
      {dotAt && !draft && (
        <button
          className="link-dot"
          title="Drag to another item to connect them"
          aria-label="Connect to another item"
          style={{ transform: `translate(${dotAt.x}px, ${dotAt.y}px) scale(${1 / Math.max(zoom, 0.6)})` }}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            setDraft({ from: selected!, to: toWorld(e.clientX, e.clientY), target: null });
          }}
        >
          <TwineIcon size={24.5} />
        </button>
      )}
      {sel && (
        <div
          className="link-tools"
          style={{ transform: `translate(${sel.mid.x}px, ${sel.mid.y}px) scale(${1 / Math.max(zoom, 0.6)})` }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button className="link-delete" aria-label="Remove this connection" onClick={() => onDelete(sel.id)}>×</button>
          <button
            className="link-style"
            title={sel.red ? 'Back to twine' : 'Red string'}
            aria-label={sel.red ? 'Change to twine' : 'Change to red string'}
            onClick={() => store.updateItem(sel.id, { color: sel.red ? '' : 'red' })}
          >
            {sel.red ? <TwineIcon size={22} /> : <RedStringIcon size={28} />}
          </button>
        </div>
      )}
      <LinkDrag
        draft={draft}
        onMove={(cx, cy) => setDraft((d) => d && { ...d, to: toWorld(cx, cy), target: targetAt(cx, cy, d.from) })}
        onEnd={(cx, cy) => {
          const d = draft;
          setDraft(null);
          const t = d && targetAt(cx, cy, d.from);
          if (d && t) onCreate(d.from, t);
        }}
      />
    </>
  );
}

/** A little coil of twine (Abe's drawing). */
function TwineIcon({ size }: { size: number }) {
  return (
    <svg viewBox="-4 -4 157 150" width={size} height={size} aria-hidden="true" fill="none" strokeWidth="16">
      <path d="M85.5328 76.8343C107.965 65.5689 151.986 42.195 125.986 16.195C99.9858 -9.80497 77.0732 32.1884 67.4527 57.1423" stroke="#9E5020" />
      <path d="M76.8342 85.5327C65.5689 107.965 42.195 151.986 16.195 125.986C-9.80503 99.9857 32.1884 77.0732 57.1422 67.4527" stroke="#9E5020" />
      <path d="M72.9442 75.5836C86.2614 70.0446 118.411 64.482 140.473 86.5437" strokeLinecap="round" stroke="#BC6731" />
      <path d="M31.9468 60.6952L82.9468 111.695" strokeLinecap="round" stroke="#BC6731" />
      <path d="M42.9468 49.6952L93.9468 100.695" strokeLinecap="round" stroke="#C76C34" />
      <path d="M53.9468 38.6952L104.947 89.6952" strokeLinecap="round" stroke="#CC7843" />
    </svg>
  );
}

/** A red string tied in a bow (Abe's drawing). */
function RedStringIcon({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 94 74" width={size} height={size * 74 / 94} aria-hidden="true" fill="none">
      <path d="M50 36.5C56.6667 39.25 70 48.65 70 64.25" strokeWidth="8" strokeLinecap="round" stroke="#BB0000" />
      <path d="M44 36.5C37.3333 39.25 24 48.65 24 64.25" strokeWidth="8" strokeLinecap="round" stroke="#BB0000" />
      <path d="M50 39.5C75.1825 39.5 92.8094 21.7632 83.4561 11.2824C74.1027 0.801634 53.4609 22.5881 50 32.6472" strokeWidth="8" stroke="#D30000" />
      <path d="M44 39.5C18.8175 39.5 1.19058 21.7632 10.5439 11.2824C19.8973 0.801634 40.5391 22.5881 44 32.6472" strokeWidth="8" stroke="#D30000" />
      <path d="M47.6802 17.5C47.6802 15.7201 45.5988 14.2771 43.0313 14.2771C40.4637 14.2771 38.3823 15.7201 38.3823 17.5L43.0312 17.5L47.6802 17.5ZM38.3823 42.5C38.3823 44.2799 40.4637 45.7229 43.0312 45.7229C45.5988 45.7229 47.6802 44.2799 47.6802 42.5L43.0312 42.5L38.3823 42.5ZM43.0312 17.5L38.3823 17.5L38.3823 42.5L43.0312 42.5L47.6802 42.5L47.6802 17.5L43.0312 17.5Z" fill="#E30000" />
      <path d="M55.4586 17.5C55.4586 15.7201 53.3771 14.2771 50.8096 14.2771C48.242 14.2771 46.1606 15.7201 46.1606 17.5L50.8096 17.5L55.4586 17.5ZM46.1606 42.5C46.1606 44.2799 48.242 45.7229 50.8096 45.7229C53.3771 45.7229 55.4586 44.2799 55.4586 42.5L50.8096 42.5L46.1606 42.5ZM50.8096 17.5L46.1606 17.5L46.1606 42.5L50.8096 42.5L55.4586 42.5L55.4586 17.5L50.8096 17.5Z" fill="#F31919" />
    </svg>
  );
}

/** Follows the pointer on the window while a link is being drawn. */
function LinkDrag({ draft, onMove, onEnd }: { draft: unknown; onMove: (x: number, y: number) => void; onEnd: (x: number, y: number) => void }) {
  const h = useRef({ onMove, onEnd });
  h.current = { onMove, onEnd };
  const on = !!draft;
  useLayoutEffect(() => {
    if (!on) return;
    const move = (e: PointerEvent) => h.current.onMove(e.clientX, e.clientY);
    const up = (e: PointerEvent) => h.current.onEnd(e.clientX, e.clientY);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [on]);
  return null;
}
