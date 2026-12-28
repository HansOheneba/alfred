/**
 * Alfred's colours, copied from the web app's tokens in app/theme.css.
 * Light is the default; dark follows the phone's setting.
 */
export const Colors = {
  light: {
    bg: '#ffffff',
    /** Cards, bubbles and sheets: white like the page in light, lifted grey on black in dark. */
    surface: '#ffffff',
    surface2: '#f4f3f8',
    line: '#e8e4ef',
    lineStrong: '#d6d0e0',
    ink: '#1d1c27',
    muted: '#736d7d',
    faint: '#9a94a4',
    accent: '#6941c6',
    accentInk: '#ffffff',
    accentSoft: '#f3effd',
    /** 35% accent over the line colour. */
    accentLine: '#bcabe1',
    income: '#286d59',
    incomeTint: '#d9ede3',
    outgoing: '#b3261e',
    outgoingTint: '#f7dcd8',
    transfer: '#2b5fb8',
    danger: '#c8231a',
    dangerSoft: '#fdecea',
  },
  dark: {
    bg: '#000000',
    surface: '#1c1c1e',
    surface2: '#2c2c2e',
    line: '#38383a',
    lineStrong: '#48484a',
    ink: '#f5f5f7',
    muted: '#aeaeb2',
    faint: '#8e8e93',
    accent: '#b9a6f5',
    accentInk: '#1a1530',
    accentSoft: '#251d3d',
    accentLine: '#6b647d',
    income: '#9ac9a8',
    incomeTint: '#24452f',
    outgoing: '#f28b82',
    outgoingTint: '#4d2421',
    transfer: '#8ab4f8',
    danger: '#ff8a80',
    dangerSoft: '#3a1c1a',
  },
} as const;

export type Palette = (typeof Colors)['light' | 'dark'];

/** CATEGORY_COLORS in app/components/ui.tsx: the same in light and dark. */
export const ChartColors = ['#6941c6', '#0f8584', '#c77493', '#c9a15f', '#6194dd', '#b94e5b', '#67a69b', '#9b91b3', '#e08a5c', '#8d8994'] as const;

export const Spacing = { one: 4, two: 8, three: 16, four: 24, five: 32 } as const;

export const Tones = {
  light: {
    groceries: { fg: '#d2621b', bg: '#fff0e3' },
    transport: { fg: '#2f6bcb', bg: '#e7f0fd' },
    eating: { fg: '#c2416f', bg: '#fdebf1' },
    rent: { fg: '#4b57c2', bg: '#ecedfb' },
    utilities: { fg: '#a87a06', bg: '#fff5d6' },
    data: { fg: '#0f8584', bg: '#dff4f3' },
    income: { fg: '#2b8452', bg: '#e4f3ea' },
    invest: { fg: '#7254ca', bg: '#efeafc' },
    other: { fg: '#6e6878', bg: '#f1f0f4' },
  },
  dark: {
    groceries: { fg: '#f2a066', bg: '#2e1f12' },
    transport: { fg: '#86b2f2', bg: '#132136' },
    eating: { fg: '#f08db0', bg: '#33171f' },
    rent: { fg: '#9ea6f2', bg: '#1c1e36' },
    utilities: { fg: '#e8c25a', bg: '#2e2610' },
    data: { fg: '#6fd3cf', bg: '#10292a' },
    income: { fg: '#8fd1a8', bg: '#14261b' },
    invest: { fg: '#b3a3ec', bg: '#221d33' },
    other: { fg: '#a9a3b3', bg: '#2c2c2e' },
  },
} as const;
