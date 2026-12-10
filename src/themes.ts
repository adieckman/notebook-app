import type { GridTheme } from './types';

export const THEMES: Record<GridTheme, { name: string; paper: string; line: string; glow: string }> = {
  midnight: { name: 'Midnight', paper: '#0b1a33', line: '148, 180, 230', glow: '#12264a' },
  blueprint: { name: 'Blueprint', paper: '#123a6b', line: '190, 215, 255', glow: '#1a4a85' },
  ink: { name: 'Ink', paper: '#0a0f1c', line: '120, 145, 200', glow: '#111a30' },
  slate: { name: 'Slate', paper: '#1b2433', line: '170, 185, 210', glow: '#243048' },
};

/** Paper colors for notes. The first is the default. */
export const NOTE_COLORS = [
  { key: 'ivory', name: 'Ivory', hex: '#fbf8f1' },
  { key: 'butter', name: 'Butter', hex: '#fbf0c4' },
  { key: 'peach', name: 'Peach', hex: '#fbdcc8' },
  { key: 'blush', name: 'Blush', hex: '#f8d7dc' },
  { key: 'lavender', name: 'Lavender', hex: '#e3dcf3' },
  { key: 'sky', name: 'Sky', hex: '#d6e6f5' },
  { key: 'mint', name: 'Mint', hex: '#d4eedf' },
  { key: 'sage', name: 'Sage', hex: '#dfe5cf' },
] as const;

/** Tape colors for snippets. The first is the default. */
export const TAPE_COLORS = [
  { key: 'kraft', name: 'Kraft', hex: '#e6d4ad' },
  { key: 'lemon', name: 'Lemon', hex: '#f2dc8f' },
  { key: 'coral', name: 'Coral', hex: '#f0b49e' },
  { key: 'rose', name: 'Rose', hex: '#eeb8c4' },
  { key: 'lilac', name: 'Lilac', hex: '#cdbfe6' },
  { key: 'sky', name: 'Sky', hex: '#b6d3ec' },
  { key: 'mint', name: 'Mint', hex: '#b5dfc6' },
  { key: 'masking', name: 'Masking', hex: '#efece4' },
] as const;

export function paletteFor(kind: string): readonly { key: string; name: string; hex: string }[] {
  return kind === 'note' || kind === 'sketch' ? NOTE_COLORS : kind === 'folder' ? FOLDER_COLORS : TAPE_COLORS;
}

export function colorHex(kind: string, key: string): string {
  const p = paletteFor(kind);
  return (p.find((c) => c.key === key) ?? p[0]).hex;
}

/** Folder colors. The first is the default. */
export const FOLDER_COLORS = [
  { key: 'manila', name: 'Manila', hex: '#f3c877' },
  { key: 'kraft', name: 'Kraft', hex: '#c9a37a' },
  { key: 'red', name: 'Brick', hex: '#d98b7a' },
  { key: 'rose', name: 'Rose', hex: '#e6a7b8' },
  { key: 'lilac', name: 'Lilac', hex: '#b9a8de' },
  { key: 'blue', name: 'Blue', hex: '#93b6dc' },
  { key: 'green', name: 'Green', hex: '#9fcaa6' },
  { key: 'slate', name: 'Slate', hex: '#a9b3c2' },
] as const;
