/**
 * Seam design tokens. Direction: "hard-court editorial" — warm bone paper, deep
 * court-ink, optic-yellow ball accent. Every text/background pair below meets
 * WCAG AA (4.5:1) and the high-contrast palette meets AAA (7:1).
 */

export interface Palette {
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  /** Primary action fill. */
  primary: string;
  onPrimary: string;
  /** Dark "ink" panels (scoreboard, weekly card) and their text/accent. */
  ink: string;
  onInk: string;
  inkAccent: string;
  /** Optic-yellow ball accent, always used as a fill under dark ink text. */
  ball: string;
  onBall: string;
  /** "Me" and "opponent" semantic colours (score, charts, buttons). */
  me: string;
  onMe: string;
  opp: string;
  onOpp: string;
  danger: string;
  success: string;
  recording: string;
  focus: string;
  scrim: string;
}

export const light: Palette = {
  bg: '#F4F1EA',
  surface: '#FFFFFF',
  surfaceAlt: '#E9E4D8',
  border: '#D6CFBF',
  text: '#14202B',
  textMuted: '#4F5A64',
  primary: '#14202B',
  onPrimary: '#F4F1EA',
  ink: '#14202B',
  onInk: '#F4F1EA',
  inkAccent: '#D9F24A',
  ball: '#D9F24A',
  onBall: '#14202B',
  me: '#1F4E80',
  onMe: '#FFFFFF',
  opp: '#A8432D',
  onOpp: '#FFFFFF',
  danger: '#A3221A',
  success: '#256B43',
  recording: '#E5372B',
  focus: '#1F4E80',
  scrim: 'rgba(20,32,43,0.55)',
};

export const dark: Palette = {
  bg: '#0D151C',
  surface: '#152029',
  surfaceAlt: '#1D2B37',
  border: '#2C3D4C',
  text: '#F1EEE6',
  textMuted: '#A3AEB8',
  primary: '#D9F24A',
  onPrimary: '#0D151C',
  ink: '#22313F',
  onInk: '#F1EEE6',
  inkAccent: '#D9F24A',
  ball: '#D9F24A',
  onBall: '#0D151C',
  me: '#8DBBEA',
  onMe: '#0D151C',
  opp: '#F29A80',
  onOpp: '#0D151C',
  danger: '#FF8A80',
  success: '#7BD3A0',
  recording: '#FF5A4E',
  focus: '#D9F24A',
  scrim: 'rgba(0,0,0,0.65)',
};

export const highContrast: Palette = {
  bg: '#000000',
  surface: '#000000',
  surfaceAlt: '#141414',
  border: '#FFFFFF',
  text: '#FFFFFF',
  textMuted: '#E6E6E6',
  primary: '#FFE600',
  onPrimary: '#000000',
  ink: '#000000',
  onInk: '#FFFFFF',
  inkAccent: '#FFE600',
  ball: '#FFE600',
  onBall: '#000000',
  me: '#FFE600',
  onMe: '#000000',
  opp: '#00E5FF',
  onOpp: '#000000',
  danger: '#FF6B6B',
  success: '#7CFF9B',
  recording: '#FF3B30',
  focus: '#FFFFFF',
  scrim: 'rgba(0,0,0,0.85)',
};

export const space = { xxs: 4, xs: 8, sm: 12, md: 16, lg: 24, xl: 32, xxl: 48 } as const;

export const radius = { sm: 8, md: 14, lg: 22, pill: 999 } as const;

export const fonts = {
  display: 'Archivo_800ExtraBold',
  displayMedium: 'Archivo_600SemiBold',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodyBold: 'Inter_700Bold',
} as const;

/** Minimum touch target (Apple HIG 44pt, Material 48dp: we use 48). */
export const MIN_TOUCH = 48;
