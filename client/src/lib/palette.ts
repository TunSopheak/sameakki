import { PALETTES, type Palette } from '../../../shared/types';

const KEY = 'sameakki-palette';

export const DEFAULT_PALETTE: Palette = 'angkor';

const BAR_COLOUR: Record<Palette, string> = { angkor: '#840015', jade: '#047857', mekong: '#0b5cad' };

export const isPalette = (value: unknown): value is Palette => (PALETTES as readonly unknown[]).includes(value);

export const storedPalette = (): Palette => {
  try {
    const value = localStorage.getItem(KEY);
    return isPalette(value) ? value : DEFAULT_PALETTE;
  } catch {
    return DEFAULT_PALETTE;
  }
};

export const rememberPalette = (palette: Palette) => {
  try {
    localStorage.setItem(KEY, palette);
  } catch {
    // no storage
  }
};

export const applyPalette = (palette: Palette) => {
  const root = document.documentElement;
  if (palette === DEFAULT_PALETTE) delete root.dataset.palette;
  else root.dataset.palette = palette;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLOUR[palette]);
};

export const initPalette = () => applyPalette(storedPalette());
