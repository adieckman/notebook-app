import { getStroke } from 'perfect-freehand';
import type { Item } from './types';

/** One pen stroke: a color key, a width in canvas units, and flat [x, y, pressure, x, y, pressure, ...]. */
export interface Stroke { c: string; s: number; p: number[] }

export const PEN_COLORS: { key: string; name: string; hex: string }[] = [
  { key: 'chalk', name: 'Chalk', hex: '#f4f1e8' },
  { key: 'ink', name: 'Ink blue', hex: '#1d3a8f' },
  { key: 'red', name: 'Red', hex: '#e0524a' },
  { key: 'yellow', name: 'Yellow', hex: '#f5c84c' },
  { key: 'mint', name: 'Mint', hex: '#6fd3a8' },
];
export const PEN_SIZES = [3, 7];
export const penHex = (key: string) => PEN_COLORS.find((c) => c.key === key)?.hex ?? PEN_COLORS[0].hex;

export function parseStrokes(body: string): Stroke[] {
  try {
    const v = JSON.parse(body);
    return Array.isArray(v) ? v.filter((s) => s && Array.isArray(s.p)) : [];
  } catch {
    return [];
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Drop points that barely change the line (Ramer–Douglas–Peucker), keeping storage tiny. */
export function simplify(pts: number[][], tol: number): number[][] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy);
    let max = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      // Closed shapes end where they start: measure from that point instead of a zero-length line.
      const d = len < 1e-6 ? Math.hypot(pts[i][0] - ax, pts[i][1] - ay) : Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
      if (d > max) { max = d; idx = i; }
    }
    if (max > tol && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

function bounds(strokes: Stroke[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) {
    for (let i = 0; i < s.p.length; i += 3) {
      x0 = Math.min(x0, s.p[i] - s.s); y0 = Math.min(y0, s.p[i + 1] - s.s);
      x1 = Math.max(x1, s.p[i] + s.s); y1 = Math.max(y1, s.p[i + 1] + s.s);
    }
  }
  return { x0, y0, x1, y1 };
}

/** Strokes in absolute canvas coordinates for an item (they're saved relative to its corner). */
export function absoluteStrokes(it: Item): Stroke[] {
  return parseStrokes(it.body).map((s) => ({ ...s, p: s.p.map((v, i) => (i % 3 === 0 ? v + it.x : i % 3 === 1 ? v + it.y : v)) }));
}

/** Pack absolute strokes into a drawing item's position, size and body. */
export function packStrokes(strokes: Stroke[]): Pick<Item, 'x' | 'y' | 'w' | 'h' | 'body'> {
  const b = bounds(strokes);
  const x = Math.floor(b.x0), y = Math.floor(b.y0);
  const rel = strokes.map((s) => ({ c: s.c, s: r1(s.s), p: s.p.map((v, i) => (i % 3 === 0 ? r1(v - x) : i % 3 === 1 ? r1(v - y) : Math.round(v * 100) / 100)) }));
  return { x, y, w: Math.ceil(b.x1) - x, h: Math.ceil(b.y1) - y, body: JSON.stringify(rel) };
}

/** True when a new stroke is close enough to a drawing to belong to the same sketch. */
export function isNear(it: Item, s: Stroke, gap = 120) {
  const b = bounds([s]);
  return b.x1 > it.x - gap && b.x0 < it.x + it.w + gap && b.y1 > it.y - gap && b.y0 < it.y + it.h + gap;
}

/** An SVG path for a stroke, drawn as a smooth, tapered outline. */
export function strokePath(s: Stroke, last = true): string {
  const pts: number[][] = [];
  let pressure = false;
  for (let i = 0; i < s.p.length; i += 3) {
    // Saved strokes keep only the points that matter; fill the gaps back in so corners stay crisp.
    if (i > 0) {
      const [px, py, pp] = [s.p[i - 3], s.p[i - 2], s.p[i - 1]];
      const n = Math.floor(Math.hypot(s.p[i] - px, s.p[i + 1] - py) / 2);
      for (let k = 1; k < n; k++) {
        const t = k / n;
        pts.push([px + (s.p[i] - px) * t, py + (s.p[i + 1] - py) * t, pp + (s.p[i + 2] - pp) * t]);
      }
    }
    pts.push([s.p[i], s.p[i + 1], s.p[i + 2]]);
    if (s.p[i + 2] !== 0.5) pressure = true;
  }
  const outline = getStroke(pts, { size: s.s, thinning: 0.5, smoothing: 0.5, streamline: 0, simulatePressure: !pressure, last });
  if (!outline.length) return '';
  const d = outline.reduce(
    (acc, [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length];
      acc.push(r1(x0), r1(y0), r1((x0 + x1) / 2), r1((y0 + y1) / 2));
      return acc;
    },
    ['M', ...outline[0].map(r1), 'Q'] as (string | number)[],
  );
  return d.join(' ') + ' Z';
}
