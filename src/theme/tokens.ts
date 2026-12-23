/**
 * Seam design tokens.
 *
 * Direction: "centre court" — a bright white canvas, optic tennis-ball yellow and
 * umpire-chair red, with near-black ink for text. Yellow is always a FILL under ink
 * text (yellow text on white is unreadable); red carries white text at ≥ 4.5:1.
 *
 * Contrast (light theme, WCAG):
 *   ink #0F1115 on white ............ 18.9 : 1
 *   muted #5C626C on white .......... 6.0 : 1
 *   white on red #D12A1B ............ 5.0 : 1
 *   ink on ball #E1F53E ............. 16.2 : 1
 * The high-contrast palette meets AAA (7:1) everywhere.
 */

export interface Palette {
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  /** Primary action fill (red) and its text. */
  primary: string;
  onPrimary: string;
  /** Selected state for chips / segmented controls (calm, not shouting). */
  selected: string;
  onSelected: string;
  /** Dark "ink" panels (scoreboard) and their text/accent. */
  ink: string;
  onInk: string;
  inkAccent: string;
  /** Optic-yellow ball accent, always used as a fill under ink text. */
  ball: string;
  onBall: string;
  /** "Me" (yellow) and "opponent" (red) — fills only, never text colours. */
  me: string;
  onMe: string;
  opp: string;
  onOpp: string;
  danger: string;
  success: string;
  recording: string;
  focus: string;
  scrim: string;
  /** Soft drop shadow for white-on-white separation. */
  shadow: string;
}

const BALL = '#E1F53E';
const RED = '#D12A1B';
const INK = '#0F1115';

export const light: Palette = {
  bg: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceAlt: '#F4F4F1',
  border: '#E6E6E1',
  text: INK,
  textMuted: '#5C626C',
  primary: RED,
  onPrimary: '#FFFFFF',
  selected: INK,
  onSelected: '#FFFFFF',
  ink: INK,
  onInk: '#FFFFFF',
  inkAccent: BALL,
  ball: BALL,
  onBall: INK,
  me: BALL,
  onMe: INK,
  opp: RED,
  onOpp: '#FFFFFF',
  danger: '#B3261A',
  success: '#1F7A45',
  recording: '#E8382A',
  focus: '#1F5FD6',
  scrim: 'rgba(15,17,21,0.45)',
  shadow: 'rgba(15,17,21,0.10)',
};

export const dark: Palette = {
  bg: '#0B0C0E',
  surface: '#16181C',
  surfaceAlt: '#1F2227',
  border: '#2C3036',
  text: '#F5F5F2',
  textMuted: '#A5ABB4',
  primary: '#FF4A3A',
  onPrimary: '#0B0C0E',
  selected: '#F5F5F2',
  onSelected: '#0B0C0E',
  ink: '#16181C',
  onInk: '#F5F5F2',
  inkAccent: BALL,
  ball: BALL,
  onBall: INK,
  me: BALL,
  onMe: INK,
  opp: '#FF4A3A',
  onOpp: '#0B0C0E',
  danger: '#FF8A80',
  success: '#7BD3A0',
  recording: '#FF5A4E',
  focus: BALL,
  scrim: 'rgba(0,0,0,0.6)',
  shadow: 'rgba(0,0,0,0.5)',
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
  selected: '#FFFFFF',
  onSelected: '#000000',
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
  shadow: 'transparent',
};

export const space = { xxs: 4, xs: 8, sm: 12, md: 16, lg: 24, xl: 32, xxl: 48 } as const;

export const radius = { sm: 10, md: 16, lg: 24, pill: 999 } as const;

/**
 * Type pairing (chosen from an 8-way specimen test): Instrument Serif carries the
 * editorial voice — headlines and hero numbers — while Geist does every functional job.
 * Scoreboards and buttons use Geist Bold with tabular figures so digits never jitter.
 */
export const fonts = {
  serif: 'InstrumentSerif_400Regular',
  serifItalic: 'InstrumentSerif_400Regular_Italic',
  display: 'Geist_700Bold',
  displayMedium: 'Geist_600SemiBold',
  body: 'Geist_400Regular',
  bodyMedium: 'Geist_500Medium',
  bodyBold: 'Geist_600SemiBold',
} as const;

/**
 * Line height for the serif. Instrument Serif's capitals and ascenders rise above a line box equal
 * to the font size, and iOS clips anything outside the line box (browsers don't), so serif text
 * always gets ~18% headroom.
 */
export const serifLine = (fontSize: number): number => Math.ceil(fontSize * 1.18);

/** Minimum touch target (Apple HIG 44pt, Material 48dp: we use 48). */
export const MIN_TOUCH = 48;
