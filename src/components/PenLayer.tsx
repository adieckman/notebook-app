import { useRef, useState } from 'react';
import type { Viewport } from '../types';
import { zoomAround } from './Canvas';
import { penHex, strokePath, simplify, type Stroke } from '../drawing';

interface Props {
  viewport: Viewport;
  onViewport: (v: Viewport | ((v: Viewport) => Viewport)) => void;
  color: string;
  size: number;
  onStroke: (s: Stroke) => void;
}

/** Covers the canvas while the pen is on: one finger (or the mouse, or a Pencil) draws; two fingers pan and zoom. */
export function PenLayer({ viewport, onViewport, color, size, onStroke }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drawing = useRef<{ id: number; pts: number[][] } | null>(null);
  const [live, setLive] = useState<Stroke | null>(null);
  const vRef = useRef(viewport);
  vRef.current = viewport;

  const toWorld = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const v = vRef.current;
    const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
    return [(e.clientX - r.left - v.x) / v.zoom, (e.clientY - r.top - v.y) / v.zoom, pressure];
  };
  const stroke = (pts: number[][]): Stroke => ({ c: color, s: size / Math.max(0.5, vRef.current.zoom) * 1, p: pts.flat() });

  const onPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    ref.current!.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) {
      drawing.current = { id: e.pointerId, pts: [toWorld(e)] };
      setLive(stroke(drawing.current.pts));
    } else {
      // A second finger means pan/zoom, not drawing.
      drawing.current = null;
      setLive(null);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const d = drawing.current;
    if (d && d.id === e.pointerId) {
      const events = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [];
      if (events.length > 1) {
        const r = ref.current!.getBoundingClientRect();
        const v = vRef.current;
        for (const ce of events) d.pts.push([(ce.clientX - r.left - v.x) / v.zoom, (ce.clientY - r.top - v.y) / v.zoom, e.pointerType === 'pen' && ce.pressure > 0 ? ce.pressure : 0.5]);
      } else d.pts.push(toWorld(e));
      setLive(stroke(d.pts));
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.entries()];
      const other = a[0] === e.pointerId ? b[1] : a[1];
      const r = ref.current!.getBoundingClientRect();
      const oldMid = { x: (prev.x + other.x) / 2 - r.left, y: (prev.y + other.y) / 2 - r.top };
      const newMid = { x: (e.clientX + other.x) / 2 - r.left, y: (e.clientY + other.y) / 2 - r.top };
      const k = (Math.hypot(e.clientX - other.x, e.clientY - other.y) || 1) / (Math.hypot(prev.x - other.x, prev.y - other.y) || 1);
      onViewport((v) => {
        const z = zoomAround(v, oldMid.x, oldMid.y, k);
        return { ...z, x: z.x + newMid.x - oldMid.x, y: z.y + newMid.y - oldMid.y };
      });
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const d = drawing.current;
    if (d && d.id === e.pointerId) {
      drawing.current = null;
      setLive(null);
      // A tap makes a dot; otherwise keep only the points that shape the line.
      const pts = d.pts.length === 1 ? [d.pts[0], [d.pts[0][0] + 0.1, d.pts[0][1] + 0.1, d.pts[0][2]]] : simplify(d.pts, 0.6 / vRef.current.zoom);
      onStroke(stroke(pts));
    }
  };

  return (
    <div
      ref={ref}
      className="pen-layer"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {live && (
        <svg className="pen-live">
          <g transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.zoom})`}>
            <path d={strokePath(live, false)} fill={penHex(live.c)} />
          </g>
        </svg>
      )}
    </div>
  );
}
