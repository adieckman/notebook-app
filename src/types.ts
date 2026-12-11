export type ItemKind = 'note' | 'snippet' | 'photo' | 'folder' | 'drawing' | 'sketch' | 'link' | 'pin';

/** A thing placed on the canvas. Positions are in world units (zoom 1 = 1px). */
export interface Item {
  id: string;
  kind: ItemKind;
  parent: string; // id of the folder this item is in, '' for the main canvas
  x: number;
  y: number;
  title: string; // notes only
  body: string;
  color: string; // palette key, see themes.ts
  imageId: string; // photos only: key of the image file in device storage / cloud
  w: number; // photos only: width in world units
  h: number; // photos only: height in world units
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

/** Which point of an item lands on the grid: x and y as 0 (left/top), 0.5 (middle) or 1 (right/bottom). */
export type SnapAnchor = 'tl' | 'tc' | 'tr' | 'ml' | 'c' | 'mr' | 'bl' | 'bc' | 'br';

export interface SnapSettings {
  enabled: boolean;
  anchor: SnapAnchor;
  to: 'minor' | 'major'; // every square, or bold lines only
}

/** Everything that is the user's data. This is what gets saved, synced and exported. */
export interface NotebookDoc {
  version: 1;
  items: Record<string, Item>;
  grid: GridSettings;
  snap: SnapSettings;
  settingsUpdatedAt: number;
  /** id -> time of deletion, so deletes reach other devices. */
  deleted: Record<string, number>;
}

/** screen = world * zoom + (x, y) */
export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}
