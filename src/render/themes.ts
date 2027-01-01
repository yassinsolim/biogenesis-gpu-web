export type ThemeId = 'abyss' | 'solar' | 'microscope' | 'gold' | 'thermal';

export interface Theme {
  id: ThemeId;
  name: string;
  /** Evenly spaced colours from empty to dense. */
  stops: readonly string[];
  /** One colour per particle species. */
  species: readonly [string, string, string, string, string, string];
  /** Stands out against the colormap: food sources and controls. */
  accent: string;
}

export const THEMES: readonly Theme[] = [
  {
    id: 'abyss',
    name: 'Bioluminescent Abyss',
    stops: ['#02070d', '#07273d', '#0b6578', '#22c7b0', '#dcfff2'],
    species: ['#2de2c5', '#3b8cff', '#b9f56b', '#8f6bff', '#ffd27a', '#ff6fa3'],
    accent: '#ffc46b',
  },
  {
    id: 'solar',
    name: 'Solar Plasma',
    stops: ['#0a0306', '#47102a', '#b02c1f', '#f58a1f', '#fff2bd'],
    species: ['#ff5a36', '#ffb02e', '#fff0a8', '#e0347a', '#8c4bff', '#4fc3ff'],
    accent: '#7fd6ff',
  },
  {
    id: 'microscope',
    name: 'Fluorescent Microscope',
    stops: ['#02030a', '#16227a', '#12806f', '#6fe05a', '#f6ffe6'],
    species: ['#4dff88', '#3f6bff', '#ff4fd0', '#ffe74a', '#35e6ff', '#ff6a3d'],
    accent: '#ff7bd5',
  },
  {
    id: 'gold',
    name: 'Obsidian Gold',
    stops: ['#070606', '#271c13', '#75501d', '#dca63e', '#fff3d2'],
    species: ['#f2b544', '#58d5e0', '#f4ead2', '#c9652f', '#7d8cff', '#9bd16a'],
    accent: '#62e3ee',
  },
  {
    id: 'thermal',
    name: 'Thermal Infrared',
    stops: ['#06020f', '#2d0f74', '#a11a78', '#f0592d', '#ffd444', '#ffffff'],
    species: ['#ffd444', '#f0592d', '#d12a9c', '#6a3dff', '#3fb6ff', '#ffffff'],
    accent: '#5fd0ff',
  },
];

export type Rgb = readonly [number, number, number];

export const hexToRgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** RGBA bytes for a one-row colormap texture. */
export function colormap(stops: readonly string[], width = 256): Uint8Array {
  const colors = stops.map(hexToRgb);
  const out = new Uint8Array(width * 4);
  for (let i = 0; i < width; i++) {
    const t = (i / (width - 1)) * (colors.length - 1);
    const k = Math.min(colors.length - 2, Math.floor(t));
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(colors[k]![c]! + (colors[k + 1]![c]! - colors[k]![c]!) * (t - k));
    out[i * 4 + 3] = 255;
  }
  return out;
}
