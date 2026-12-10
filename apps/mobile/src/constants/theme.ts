/**
 * Alfred's colours, copied from the web app's tokens in app/theme.css.
 * Light is the default; dark follows the phone's setting.
 */
export const Colors = {
  light: {
    bg: '#ffffff',
    surface2: '#f4f3f8',
    line: '#e8e4ef',
    ink: '#1d1c27',
    muted: '#736d7d',
    accent: '#6941c6',
    accentSoft: '#f3effd',
  },
  dark: {
    bg: '#30302e',
    surface2: '#3a3a37',
    line: '#41413d',
    ink: '#f2f1ec',
    muted: '#b5b3ab',
    accent: '#b9a6f5',
    accentSoft: '#251d3d',
  },
} as const;

export type Palette = (typeof Colors)['light' | 'dark'];

export const Spacing = { one: 4, two: 8, three: 16, four: 24, five: 32 } as const;
