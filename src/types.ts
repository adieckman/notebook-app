export type ItemKind = 'note' | 'snippet';

/** A thing placed on the canvas. Positions are in world units (zoom 1 = 1px). */
export interface Item {
  id: string;
  kind: ItemKind;
  x: number;
  y: number;
  title: string; // notes only
  body: string;
  rotation: number; // degrees, used for the tape look on snippets
  z: number; // stacking order
  createdAt: number;
  updatedAt: number;
}

export type GridTheme = 'midnight' | 'blueprint' | 'ink' | 'slate';

export interface GridSettings {
  theme: GridTheme;
  size: number; // world units between minor lines
  majorEvery: number; // a major line every N minor lines (0 = none)
  strength: number; // 0..1 line visibility
}

/** Everything that is the user's data. This is what gets saved, synced and exported. */
export interface NotebookDoc {
  version: 1;
  items: Record<string, Item>;
  grid: GridSettings;
}

/** screen = world * zoom + (x, y) */
export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}
