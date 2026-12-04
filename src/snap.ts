import type { GridSettings, SnapAnchor, SnapSettings } from './types';

export const ANCHORS: SnapAnchor[] = ['tl', 'tc', 'tr', 'ml', 'c', 'mr', 'bl', 'bc', 'br'];

const FRACTION: Record<SnapAnchor, [number, number]> = {
  tl: [0, 0], tc: [0.5, 0], tr: [1, 0],
  ml: [0, 0.5], c: [0.5, 0.5], mr: [1, 0.5],
  bl: [0, 1], bc: [0.5, 1], br: [1, 1],
};

export const ANCHOR_NAMES: Record<SnapAnchor, string> = {
  tl: 'Top left', tc: 'Top center', tr: 'Top right',
  ml: 'Middle left', c: 'Center', mr: 'Middle right',
  bl: 'Bottom left', bc: 'Bottom center', br: 'Bottom right',
};

/** Moves an item (top-left x, y; size w, h) so its chosen anchor sits on the nearest grid point. */
export function snapPosition(x: number, y: number, w: number, h: number, snap: SnapSettings, grid: GridSettings) {
  const step = grid.size * (snap.to === 'major' && grid.majorEvery > 0 ? grid.majorEvery : 1);
  const [fx, fy] = FRACTION[snap.anchor];
  const ax = x + fx * w;
  const ay = y + fy * h;
  return { x: Math.round(ax / step) * step - fx * w, y: Math.round(ay / step) * step - fy * h };
}
