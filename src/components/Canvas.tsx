import { useEffect, useRef, type ReactNode } from 'react';
import type { GridSettings, Viewport } from '../types';
import { THEMES } from '../themes';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;

export function zoomAround(v: Viewport, sx: number, sy: number, factor: number): Viewport {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * factor));
  const k = zoom / v.zoom;
  return { zoom, x: sx - (sx - v.x) * k, y: sy - (sy - v.y) * k };
}

/** CSS for the graph-paper backdrop, scaled and offset to match the viewport. */
function gridStyle(grid: GridSettings, v: Viewport): React.CSSProperties {
  const theme = THEMES[grid.theme];
  const minor = grid.size * v.zoom;
  const major = minor * (grid.majorEvery || 1);
  // Fade minor lines out as they get dense so zooming out stays calm.
  const minorFade = Math.min(1, Math.max(0, (minor - 5) / 10));
  const a = grid.strength;
  const minorC = `rgba(${theme.line}, ${(0.18 * a * minorFade).toFixed(3)})`;
  const majorC = `rgba(${theme.line}, ${(0.42 * a).toFixed(3)})`;
  const layers: string[] = [];
  const sizes: string[] = [];
  if (grid.majorEvery > 0) {
    layers.push(
      `linear-gradient(to right, ${majorC} 1px, transparent 1px)`,
      `linear-gradient(to bottom, ${majorC} 1px, transparent 1px)`,
    );
    sizes.push(`${major}px ${major}px`, `${major}px ${major}px`);
  }
  layers.push(
    `linear-gradient(to right, ${minorC} 1px, transparent 1px)`,
    `linear-gradient(to bottom, ${minorC} 1px, transparent 1px)`,
  );
  sizes.push(`${minor}px ${minor}px`, `${minor}px ${minor}px`);
  const pos = `${v.x}px ${v.y}px`;
  return {
    backgroundColor: theme.paper,
    backgroundImage: [...layers, `radial-gradient(ellipse at 50% 40%, ${theme.glow}, ${theme.paper} 75%)`].join(', '),
    backgroundSize: [...sizes, '100% 100%'].join(', '),
    backgroundPosition: [...layers.map(() => pos), '0 0'].join(', '),
  };
}

interface Props {
  grid: GridSettings;
  viewport: Viewport;
  onViewport: (v: Viewport | ((v: Viewport) => Viewport)) => void;
  onBackgroundTap: (worldX: number, worldY: number) => void;
  onBackgroundDoubleTap: (worldX: number, worldY: number) => void;
  children: ReactNode;
  overlay?: ReactNode;
}

export function Canvas({ grid, viewport, onViewport, onBackgroundTap, onBackgroundDoubleTap, children, overlay }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const vRef = useRef(viewport);
  vRef.current = viewport;

  // Wheel: trackpad two-finger scroll pans, pinch (ctrlKey) or ctrl/cmd+wheel zooms.
  useEffect(() => {
    const el = ref.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-e.deltaY * 0.01);
        onViewport((v) => zoomAround(v, e.clientX - r.left, e.clientY - r.top, factor));
      } else {
        const scale = e.deltaMode === 1 ? 16 : 1;
        onViewport((v) => ({ ...v, x: v.x - e.deltaX * scale, y: v.y - e.deltaY * scale }));
      }
    };
    // Stop Safari's own pinch-zoom of the page.
    const stop = (e: Event) => e.preventDefault();
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', stop);
    el.addEventListener('gesturechange', stop);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', stop);
      el.removeEventListener('gesturechange', stop);
    };
  }, [onViewport]);

  // Pointer panning (1 pointer) and pinch zoom (2 pointers), started on empty canvas.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  const lastTap = useRef({ t: 0, x: 0, y: 0 });

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    ref.current!.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) moved.current = false;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const pts = pointers.current;
    if (pts.size === 1) {
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      if (Math.abs(dx) + Math.abs(dy) > 0) moved.current = true;
      onViewport((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
    } else if (pts.size === 2) {
      const [a, b] = [...pts.entries()];
      const other = a[0] === e.pointerId ? b[1] : a[1];
      const r = ref.current!.getBoundingClientRect();
      const oldMid = { x: (prev.x + other.x) / 2 - r.left, y: (prev.y + other.y) / 2 - r.top };
      const newMid = { x: (e.clientX + other.x) / 2 - r.left, y: (e.clientY + other.y) / 2 - r.top };
      const oldDist = Math.hypot(prev.x - other.x, prev.y - other.y) || 1;
      const newDist = Math.hypot(e.clientX - other.x, e.clientY - other.y) || 1;
      moved.current = true;
      onViewport((v) => {
        const z = zoomAround(v, oldMid.x, oldMid.y, newDist / oldDist);
        return { ...z, x: z.x + newMid.x - oldMid.x, y: z.y + newMid.y - oldMid.y };
      });
    }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const had = pointers.current.delete(e.pointerId);
    if (!had || pointers.current.size > 0 || moved.current) return;
    const r = ref.current!.getBoundingClientRect();
    const v = vRef.current;
    const wx = (e.clientX - r.left - v.x) / v.zoom;
    const wy = (e.clientY - r.top - v.y) / v.zoom;
    onBackgroundTap(wx, wy);
    // Double tap / double click on empty space creates a note there.
    const now = performance.now();
    const lt = lastTap.current;
    if (now - lt.t < 350 && Math.hypot(e.clientX - lt.x, e.clientY - lt.y) < 20) {
      onBackgroundDoubleTap(wx, wy);
      lastTap.current = { t: 0, x: 0, y: 0 };
    } else {
      lastTap.current = { t: now, x: e.clientX, y: e.clientY };
    }
  };

  return (
    <div
      ref={ref}
      className="canvas"
      style={gridStyle(grid, viewport)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div
        className="world"
        style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})` }}
      >
        {children}
      </div>
      {overlay}
    </div>
  );
}
