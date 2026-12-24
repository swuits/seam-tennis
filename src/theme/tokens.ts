/**
 * Seam design tokens — "Centre Court Editorial".
 *
 * A white page, near-black ink, and one optic-yellow accent used sparingly (the ball).
 * Red is reserved for "live" and recording. Primary actions are ink pills, not colour blocks.
 * Depth comes from hairlines and a soft, low shadow; the only dark surface is the scoreboard,
 * styled after the hand-turned green boards at grass-court tournaments.
 *
 * Contrast (light theme, WCAG):
 *   ink #0E0F12 on white ............ 19.1 : 1
 *   muted #626771 on white .......... 5.6 : 1
 *   white on ink .................... 19.1 : 1
 *   ink on ball #E1F53E ............. 16.3 : 1
 *   white on board #123B2C .......... 12.6 : 1
 * The high-contrast palette meets AAA (7:1) everywhere.
 */

import { Platform, TextStyle } from "react-native";

export interface Palette {
  bg: string;
  surface: string;
  /** Quiet fill for inputs, chips and secondary panels. */
  surfaceAlt: string;
  border: string;
  /** Stronger hairline for dividers that must read on white. */
  hairline: string;
  text: string;
  textMuted: string;
  /** Decorative only (dividers, barcode, disabled glyphs) — never for readable text: it fails AA. */
  textFaint: string;
  /** Primary action fill (ink) and its text. */
  primary: string;
  onPrimary: string;
  /** Selected state for chips / segmented controls. */
  selected: string;
  onSelected: string;
  /** The scoreboard panel and its text/accent. */
  ink: string;
  onInk: string;
  inkAccent: string;
  /** A number tile on the scoreboard: `ink` lifted 8% towards white, solid so tiles can flip. */
  boardTile: string;
  /** Optic-yellow ball accent, always a fill under ink text. */
  ball: string;
  onBall: string;
  /** "Me" and "opponent" markers (dots, chart fills) — never the only cue. */
  me: string;
  onMe: string;
  opp: string;
  onOpp: string;
  danger: string;
  success: string;
  recording: string;
  focus: string;
  scrim: string;
  shadow: string;
  /** Translucent chrome (floating tab bar, sticky header) over content. */
  chrome: string;
}

const BALL = "#E1F53E";
const RED = "#D12A1B";
const INK = "#0E0F12";
const BOARD = "#123B2C";

export const light: Palette = {
  bg: "#FFFFFF",
  surface: "#FFFFFF",
  surfaceAlt: "#F5F5F2",
  border: "#ECECE7",
  hairline: "#E2E2DC",
  text: INK,
  textMuted: "#626771",
  textFaint: "#A3A7AE",
  primary: INK,
  onPrimary: "#FFFFFF",
  selected: INK,
  onSelected: "#FFFFFF",
  ink: BOARD,
  onInk: "#FFFFFF",
  inkAccent: BALL,
  boardTile: "#254B3D",
  ball: BALL,
  onBall: INK,
  me: BALL,
  onMe: INK,
  opp: RED,
  onOpp: "#FFFFFF",
  danger: "#B3261A",
  success: "#1F7A45",
  recording: "#E8382A",
  focus: "#1F5FD6",
  scrim: "rgba(14,15,18,0.40)",
  shadow: "rgba(14,15,18,0.08)",
  chrome: "rgba(255,255,255,0.78)",
};

export const dark: Palette = {
  bg: "#0B0C0E",
  surface: "#141619",
  surfaceAlt: "#1C1F23",
  border: "#262A30",
  hairline: "#30353C",
  text: "#F5F5F2",
  textMuted: "#A5ABB4",
  textFaint: "#6B717A",
  primary: "#F5F5F2",
  onPrimary: "#0B0C0E",
  selected: "#F5F5F2",
  onSelected: "#0B0C0E",
  ink: "#0F2B21",
  onInk: "#F5F5F2",
  inkAccent: BALL,
  boardTile: "#223C32",
  ball: BALL,
  onBall: INK,
  me: BALL,
  onMe: INK,
  opp: "#FF5A4A",
  onOpp: "#0B0C0E",
  danger: "#FF8A80",
  success: "#7BD3A0",
  recording: "#FF5A4E",
  focus: BALL,
  scrim: "rgba(0,0,0,0.6)",
  shadow: "rgba(0,0,0,0.5)",
  chrome: "rgba(20,22,25,0.78)",
};

export const highContrast: Palette = {
  bg: "#000000",
  surface: "#000000",
  surfaceAlt: "#141414",
  border: "#FFFFFF",
  hairline: "#FFFFFF",
  text: "#FFFFFF",
  textMuted: "#E6E6E6",
  textFaint: "#CCCCCC",
  primary: "#FFE600",
  onPrimary: "#000000",
  selected: "#FFFFFF",
  onSelected: "#000000",
  ink: "#000000",
  onInk: "#FFFFFF",
  inkAccent: "#FFE600",
  boardTile: "#000000",
  ball: "#FFE600",
  onBall: "#000000",
  me: "#FFE600",
  onMe: "#000000",
  opp: "#00E5FF",
  onOpp: "#000000",
  danger: "#FF6B6B",
  success: "#7CFF9B",
  recording: "#FF3B30",
  focus: "#FFFFFF",
  scrim: "rgba(0,0,0,0.85)",
  shadow: "transparent",
  chrome: "#000000",
};

/** Surface colours for clay, grass, hard and indoor courts (also used for stamps). */
export const courts = {
  clay: "#C4622D",
  grass: "#3E7B3A",
  hard: "#2E5EAA",
  indoor: "#5A5F69",
  carpet: "#7A4E8C",
} as const;

export const space = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export const radius = { sm: 12, md: 18, lg: 24, xl: 30, pill: 999 } as const;

/**
 * Type: Apple's system typeface only. On iPhone and iPad that's SF Pro (iOS switches between the
 * Text and Display cuts by size and applies Apple's own tracking). On the web it's the same font
 * on Apple devices through `-apple-system`. Apple's licence doesn't allow shipping SF Pro to other
 * platforms, so Android and Windows fall back to their own system sans.
 * Hierarchy comes from weight and size, not from a second family.
 */
const SF = Platform.select({
  ios: "System",
  web: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, "Helvetica Neue", Helvetica, Arial, sans-serif',
  default: undefined,
});

const face = (
  fontWeight: TextStyle["fontWeight"],
  fontStyle: TextStyle["fontStyle"] = "normal",
): TextStyle => ({ fontFamily: SF, fontWeight, fontStyle });

/** Spread into a style: `{ ...t.fonts.bodyBold, fontSize: 15 }`. */
export const fonts = {
  /** Large titles (bold). */
  title: face("700"),
  /** Quotes and asides: SF italic. */
  quote: face("400", "italic"),
  display: face("700"),
  /** Big, light numerals (stats, ratings), like the Weather and Clock apps. */
  numeral: face("300"),
  displayMedium: face("600"),
  body: face("400"),
  bodyMedium: face("500"),
  bodyBold: face("600"),
} satisfies Record<string, TextStyle>;

/** Line height for display sizes: SF sits inside its line box, so ~1.1× is enough. */
export const displayLine = (fontSize: number): number =>
  Math.ceil(fontSize * 1.1);

/** Apple-style tight tracking that grows with size (0 at body sizes). */
export const displayTracking = (fontSize: number): number =>
  fontSize <= 20 ? 0 : -Math.round(fontSize * 0.016 * 10) / 10;

/** Minimum touch target (Apple HIG 44pt, Material 48dp: we use 48). */
export const MIN_TOUCH = 48;
