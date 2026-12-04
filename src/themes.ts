import type { GridTheme } from './types';

export const THEMES: Record<GridTheme, { name: string; paper: string; line: string; glow: string }> = {
  midnight: { name: 'Midnight', paper: '#0b1a33', line: '148, 180, 230', glow: '#12264a' },
  blueprint: { name: 'Blueprint', paper: '#123a6b', line: '190, 215, 255', glow: '#1a4a85' },
  ink: { name: 'Ink', paper: '#0a0f1c', line: '120, 145, 200', glow: '#111a30' },
  slate: { name: 'Slate', paper: '#1b2433', line: '170, 185, 210', glow: '#243048' },
};
