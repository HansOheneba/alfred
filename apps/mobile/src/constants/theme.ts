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
    onDanger: '#ffffff',
    behindSheet: '#c9c7d0',
    sheet: '#ffffff',
    sheetLine: '#e8e4ee',
    segmentOn: '#ffffff',
    navSelected: 'rgba(105, 65, 198, 0.10)',
    scrim: 'rgba(0, 0, 0, 0.42)',
    glass: 'rgba(255, 255, 255, 0.92)',
    glassRim: 'rgba(28, 23, 51, 0.14)',
    pageClear: 'rgba(255, 255, 255, 0)',
    heroTop: '#6941c6',
    heroBottom: '#4b2a9e',
    heroInk: '#ffffff',
    heroMuted: '#d9ccff',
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
    onDanger: '#1d1c27',
    behindSheet: '#0b0b0c',
    sheet: '#1c1c1e',
    sheetLine: '#48484a',
    segmentOn: '#636366',
    navSelected: 'rgba(255, 255, 255, 0.13)',
    scrim: 'rgba(0, 0, 0, 0.55)',
    glass: 'rgba(38, 38, 40, 0.94)',
    glassRim: 'rgba(255, 255, 255, 0.16)',
    pageClear: 'rgba(0, 0, 0, 0)',
    heroTop: '#55409e',
    heroBottom: '#3d2a7a',
    heroInk: '#ffffff',
    heroMuted: '#d9ccff',
  },
} as const;

export type Palette = (typeof Colors)['light' | 'dark'];

/** CATEGORY_COLORS in app/components/ui.tsx: the same in light and dark. */
export const ChartColors = ['#6941c6', '#0f8584', '#c77493', '#c9a15f', '#6194dd', '#b94e5b', '#67a69b', '#9b91b3', '#e08a5c', '#8d8994'] as const;

export const Spacing = { one: 4, two: 8, three: 16, four: 24, five: 32 } as const;

/** `pill` is any control one line tall, `card` a card or bubble, `inner` something inside a card. Glass needs half its height instead of `pill`. */
export const Corners = { pill: 999, sheet: 36, card: 24, inner: 16, tail: 6 } as const;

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
    groceries: { fg: '#f2a066', bg: '#3d2a19' },
    transport: { fg: '#86b2f2', bg: '#1b2d49' },
    eating: { fg: '#f08db0', bg: '#42202a' },
    rent: { fg: '#9ea6f2', bg: '#272a4a' },
    utilities: { fg: '#e8c25a', bg: '#3d3317' },
    data: { fg: '#6fd3cf', bg: '#173739' },
    income: { fg: '#8fd1a8', bg: '#1c3525' },
    invest: { fg: '#b3a3ec', bg: '#2e2745' },
    other: { fg: '#a9a3b3', bg: '#3a3a3c' },
  },
} as const;
