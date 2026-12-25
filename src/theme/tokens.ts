/**
 * Seam design tokens: "Center court and the poster".
 *
 * Two worlds, one set of colours.
 *   The court. Home, scoring and the welcome are painted like the surface you play on, with
 *   white lines and white type. `courtPalette` repaints every shared component to match.
 *   The poster. Everything after the match sits on white (or black at night) with flat, loud
 *   poster colours: red, blue, sky, pink, sun, green.
 * Corners are nearly square and nothing floats: no hairline cards, no soft shadows.
 *
 * Contrast is checked in __tests__/tokens.test.ts: 4.5:1 for text everywhere, 7:1 in the
 * high-contrast palette.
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
  /** The loud half of a two-tone headline. Large type only. */
  accent: string;
  /** Primary action fill, its text, and the edge it is pressed down onto. */
  primary: string;
  onPrimary: string;
  primaryLip: string;
  /** Selected state for chips / segmented controls. */
  selected: string;
  onSelected: string;
  /** Edge of inputs, chips and secondary buttons: strong enough to show where to tap. */
  outline: string;
  /** The scoreboard panel and its text/accent. */
  ink: string;
  onInk: string;
  inkAccent: string;
  /** A number tile on the scoreboard: `ink` lifted 8% towards white, solid so tiles can flip. */
  boardTile: string;
  /** Sun yellow for the one big action on a screen, always a fill under ink text. */
  ball: string;
  onBall: string;
  ballLip: string;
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

export const BALL = "#E1F53E";
export const INK = "#141414";

/** Flat inks the posters are printed in. */
export const poster = {
  red: "#EE4B2B",
  redDeep: "#CF3A1C",
  blue: "#2343C9",
  sky: "#A5D4F2",
  pink: "#F7B7CB",
  sun: "#FFCF33",
  green: "#1F7A4D",
  greenLight: "#2B8A5A",
  ink: INK,
  white: "#FFFFFF",
} as const;

export const light: Palette = {
  bg: "#FFFFFF",
  surface: "#FFFFFF",
  surfaceAlt: "#EAF3FB",
  border: "#C9D6E2",
  hairline: "#C9D6E2",
  text: INK,
  textMuted: "#51565F",
  textFaint: "#A3A7AE",
  accent: "#E0401F",
  primary: poster.blue,
  onPrimary: "#FFFFFF",
  primaryLip: "#162C8A",
  selected: INK,
  onSelected: "#FFFFFF",
  outline: INK,
  ink: "#17397A",
  onInk: "#FFFFFF",
  inkAccent: BALL,
  boardTile: "#2B5096",
  ball: poster.sun,
  onBall: INK,
  ballLip: "#D9A400",
  me: poster.sun,
  onMe: INK,
  opp: poster.blue,
  onOpp: "#FFFFFF",
  danger: "#B92D14",
  success: "#1B6E45",
  recording: "#E8382A",
  focus: "#141414",
  scrim: "rgba(20,20,20,0.45)",
  shadow: "rgba(20,20,20,0.12)",
  chrome: "rgba(255,255,255,0.94)",
};

export const dark: Palette = {
  bg: "#101216",
  surface: "#171A20",
  surfaceAlt: "#1F242C",
  border: "#343B46",
  hairline: "#343B46",
  text: "#F7F7F4",
  textMuted: "#B2B8C2",
  textFaint: "#6B717A",
  accent: "#FF7A5C",
  primary: poster.sun,
  onPrimary: INK,
  primaryLip: "#B98B00",
  selected: "#F7F7F4",
  onSelected: "#101216",
  outline: "#8D95A1",
  ink: "#17397A",
  onInk: "#FFFFFF",
  inkAccent: BALL,
  boardTile: "#2B5096",
  ball: poster.sun,
  onBall: INK,
  ballLip: "#B98B00",
  me: poster.sun,
  onMe: INK,
  opp: poster.sky,
  onOpp: INK,
  danger: "#FF9384",
  success: "#7BD3A0",
  recording: "#FF5A4E",
  focus: poster.sun,
  scrim: "rgba(0,0,0,0.65)",
  shadow: "rgba(0,0,0,0.5)",
  chrome: "rgba(31,36,44,0.95)",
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
  accent: "#FFE600",
  primary: "#FFE600",
  onPrimary: "#000000",
  primaryLip: "#FFE600",
  selected: "#FFFFFF",
  onSelected: "#000000",
  outline: "#FFFFFF",
  ink: "#000000",
  onInk: "#FFFFFF",
  inkAccent: "#FFE600",
  boardTile: "#000000",
  ball: "#FFE600",
  onBall: "#000000",
  ballLip: "#FFE600",
  me: "#FFE600",
  onMe: "#000000",
  opp: "#00E5FF",
  onOpp: "#000000",
  danger: "#FF8585",
  success: "#7CFF9B",
  recording: "#FF3B30",
  focus: "#FFFFFF",
  scrim: "rgba(0,0,0,0.85)",
  shadow: "transparent",
  chrome: "#000000",
};

export type CourtSurface = "hard" | "clay" | "grass" | "indoor" | "carpet";

export interface CourtPaint {
  /** Inside the lines, the run-off around them, and the darkest shade (plates, filled bars). */
  in: string;
  out: string;
  deep: string;
  line: string;
}

const DAY: Record<CourtSurface, Omit<CourtPaint, "line">> = {
  hard: { in: "#2F66C4", out: "#23509F", deep: "#17397A" },
  clay: { in: "#C2552A", out: "#A8441E", deep: "#762C11" },
  grass: { in: "#468339", out: "#366E2E", deep: "#1E4D19" },
  indoor: { in: "#6A4FB3", out: "#523B94", deep: "#36246A" },
  carpet: { in: "#1D7F86", out: "#14666D", deep: "#0B444A" },
};

const channels = (hex: string): number[] =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** `amount` of `b` mixed into `a`, both #RRGGBB. */
export const mix = (a: string, b: string, amount: number): string => {
  const other = channels(b);
  return `#${channels(a)
    .map((c, i) =>
      Math.round(c + (other[i] - c) * amount)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`.toUpperCase();
};

export const fade = (hex: string, alpha: number): string =>
  `rgba(${channels(hex).join(",")},${alpha})`;

export type Mode = "light" | "dark" | "highContrast";

/** The court's paint. Dark mode is the same court in a night session. */
export function courtPaint(surface: CourtSurface, mode: Mode): CourtPaint {
  if (mode === "highContrast")
    return { in: "#000000", out: "#000000", deep: "#000000", line: "#FFFFFF" };
  const day = DAY[surface];
  if (mode === "light") return { ...day, line: "#FFFFFF" };
  const night = (c: string): string => mix(c, "#04060C", 0.42);
  return { in: night(day.in), out: night(day.out), deep: night(day.deep), line: "#E9EDF5" };
}

/** Every shared component, repainted to stand on a court. */
export function courtPalette(surface: CourtSurface, mode: Mode): Palette {
  if (mode === "highContrast") return highContrast;
  const c = courtPaint(surface, mode);
  return {
    ...light,
    bg: c.out,
    surface: c.deep,
    surfaceAlt: c.deep,
    border: fade("#FFFFFF", 0.35),
    hairline: fade("#FFFFFF", 0.45),
    text: "#FFFFFF",
    textMuted: mix("#FFFFFF", c.out, 0.12),
    textFaint: mix("#FFFFFF", c.out, 0.4),
    accent: BALL,
    primary: poster.sun,
    onPrimary: INK,
    primaryLip: "#B98B00",
    selected: "#FFFFFF",
    onSelected: c.deep,
    outline: "#FFFFFF",
    ink: c.deep,
    boardTile: c.in,
    me: BALL,
    opp: "#FFFFFF",
    onOpp: INK,
    danger: "#FFE1DB",
    success: "#D7FFE6",
    recording: BALL,
    focus: BALL,
    chrome: c.deep,
  };
}

/** Components printed in ink on a flat block of sun, sky or pink. The same by day and by night. */
export function inkPalette(ink: "sun" | "sky" | "pink"): Palette {
  const paper = poster[ink];
  return {
    ...light,
    bg: paper,
    surface: paper,
    surfaceAlt: paper,
    border: mix(paper, INK, 0.3),
    hairline: mix(paper, INK, 0.3),
    textMuted: mix(paper, INK, 0.82),
    accent: INK,
    ball: ink === "sun" ? poster.white : poster.sun,
    danger: "#7E1A08",
    success: "#0E4A2C",
  };
}

/** One flat colour per surface (swatches, stamps). */
export const courts = {
  clay: DAY.clay.in,
  grass: DAY.grass.in,
  hard: DAY.hard.in,
  indoor: DAY.indoor.in,
  carpet: DAY.carpet.in,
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

export const radius = { sm: 4, md: 6, lg: 8, xl: 12, pill: 999 } as const;

/**
 * Type. Archivo for reading and, cut narrow and heavy, for scores and numbers, like lettering
 * painted on a court. Anybody, wide and black, is the poster face: big titles only.
 * Static cuts made by scripts/make-fonts.py. Each file is its own family, so styles name a file
 * and never set `fontWeight` (phones would fake a bold on top). Letters a file lacks, such as
 * Chinese or Greek, come from the system font.
 */
export const fontFiles = {
  SeamText: require("../../assets/fonts/SeamText.ttf"),
  SeamTextBold: require("../../assets/fonts/SeamTextBold.ttf"),
  SeamScore: require("../../assets/fonts/SeamScore.ttf"),
  SeamPoster: require("../../assets/fonts/SeamPoster.ttf"),
  SeamPosterNarrow: require("../../assets/fonts/SeamPosterNarrow.ttf"),
} as const;

export type FontName = keyof typeof fontFiles;

/** The family to put in a style or an SVG: on the web, with the system font behind it. */
export const family = (name: FontName): string =>
  Platform.OS === "web" ? `${name}, system-ui, sans-serif` : name;

const face = (name: FontName): TextStyle => ({
  fontFamily: family(name),
  fontWeight: "normal",
});

/** Spread into a style: `{ ...t.fonts.bodyBold, fontSize: 15 }`. */
export const fonts = {
  /** Poster titles. */
  title: face("SeamPoster"),
  titleNarrow: face("SeamPosterNarrow"),
  /** Quotes and asides. */
  quote: face("SeamText"),
  /** Scores, numbers and short labels on big controls. */
  display: face("SeamScore"),
  numeral: face("SeamScore"),
  displayMedium: face("SeamTextBold"),
  body: face("SeamText"),
  bodyMedium: face("SeamTextBold"),
  bodyBold: face("SeamTextBold"),
} satisfies Record<string, TextStyle>;

/** Line height for display sizes: poster type is set solid. */
export const displayLine = (fontSize: number): number =>
  Math.ceil(fontSize * 1.02);

/** Poster titles are set tight: letters nearly touch. */
export const displayTracking = (fontSize: number): number =>
  fontSize <= 20 ? 0 : -Math.round(fontSize * 0.04 * 10) / 10;

/** Minimum touch target (Apple HIG 44pt, Material 48dp: we use 48). */
export const MIN_TOUCH = 48;
