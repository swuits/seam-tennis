import { createContext, ReactNode, useContext, useMemo } from "react";
import { TextStyle, useColorScheme } from "react-native";
import { useCourtSurface } from "@/components/court/useCourtSurface";
import { useAppStore } from "@/store/useAppStore";
import {
  CourtPaint,
  courtPaint,
  courtPalette,
  CourtSurface,
  fonts,
  highContrast,
  inkPalette,
  light,
  paperPalette,
  MIN_TOUCH,
  Mode,
  Palette,
  radius,
  displayLine,
  displayTracking,
  space,
} from "./tokens";

export interface Theme {
  color: Palette;
  mode: Mode;
  /** What the court is painted with; null on paper and ink blocks laid over it. */
  court: CourtPaint | null;
  isDark: boolean;
  isHighContrast: boolean;
  space: typeof space;
  radius: typeof radius;
  fonts: typeof fonts;
  /** 1 normally, larger when "large buttons" is on. */
  touchScale: number;
  minTouch: number;
  reduceMotion: boolean;
  type: {
    hero: TextStyle;
    title: TextStyle;
    heading: TextStyle;
    body: TextStyle;
    bodyStrong: TextStyle;
    small: TextStyle;
    label: TextStyle;
    score: TextStyle;
    /** Large light numerals for stats and ratings. */
    numeral: TextStyle;
    /** Card titles (semibold). */
    cardTitle: TextStyle;
  };
}

const build = (
  color: Palette,
  mode: Mode,
  large: boolean,
  reduceMotion: boolean,
  court: CourtPaint | null = null,
): Theme => {
  const tabular: TextStyle = { fontVariant: ["tabular-nums"] };
  return {
    color,
    mode,
    court,
    isDark: mode !== "light" || court !== null,
    isHighContrast: mode === "highContrast",
    space,
    radius,
    fonts,
    touchScale: large ? 1.5 : 1,
    minTouch: large ? 64 : MIN_TOUCH,
    reduceMotion,
    type: {
      hero: {
        ...fonts.title,
        fontSize: 38,
        lineHeight: displayLine(38),
        letterSpacing: displayTracking(38),
        color: color.text,
      },
      title: {
        ...fonts.title,
        fontSize: 30,
        lineHeight: displayLine(30),
        letterSpacing: displayTracking(30),
        color: color.text,
      },
      heading: {
        ...fonts.displayMedium,
        fontSize: 18,
        lineHeight: 23,
        color: color.text,
      },
      body: { ...fonts.body, fontSize: 16, lineHeight: 22, color: color.text },
      bodyStrong: {
        ...fonts.bodyBold,
        fontSize: 16,
        lineHeight: 22,
        color: color.text,
      },
      small: {
        ...fonts.body,
        fontSize: 14,
        lineHeight: 19,
        color: color.textMuted,
      },
      label: {
        ...fonts.bodyBold,
        fontSize: 14,
        lineHeight: 18,
        color: color.textMuted,
      },
      score: {
        ...fonts.display,
        fontSize: 56,
        lineHeight: 60,
        color: color.text,
        ...tabular,
      },
      numeral: {
        ...fonts.numeral,
        fontSize: 44,
        lineHeight: 50,
        color: color.text,
        ...tabular,
      },
      cardTitle: {
        ...fonts.display,
        fontSize: 26,
        lineHeight: 30,
        color: color.text,
      },
    },
  };
};

const ThemeContext = createContext<Theme>(
  build(light, "light", false, false),
);

/** The whole app is painted in the surface picked on Home. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme();
  const surface = useCourtSurface();
  const {
    theme,
    highContrast: hc,
    largeButtons,
    reduceMotion,
  } = useAppStore((s) => s.settings);
  const value = useMemo(() => {
    const isDark =
      theme === "dark" || (theme === "system" && scheme === "dark");
    const mode: Mode = hc ? "highContrast" : isDark ? "dark" : "light";
    return build(courtPalette(surface, mode), mode, largeButtons, reduceMotion, courtPaint(surface, mode));
  }, [surface, scheme, theme, hc, largeButtons, reduceMotion]);
  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export const useTheme = (): Theme => useContext(ThemeContext);

/** Repaints everything inside it to be printed on one flat poster ink. */
export function InkTheme({
  ink,
  children,
}: {
  ink: "sun" | "sky" | "pink";
  children: ReactNode;
}) {
  const { mode, touchScale, reduceMotion } = useTheme();
  const value = useMemo(
    () =>
      build(
        mode === "highContrast" ? highContrast : inkPalette(ink),
        mode,
        touchScale > 1,
        reduceMotion,
      ),
    [ink, mode, touchScale, reduceMotion],
  );
  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

/** White paper on the court: the tab bar and its menu. */
export function PaperTheme({ children }: { children: ReactNode }) {
  const { mode, touchScale, reduceMotion, court } = useTheme();
  const surface = useCourtSurface();
  const value = useMemo(
    () => build(paperPalette(surface, mode), mode, touchScale > 1, reduceMotion, mode === "light" ? null : court),
    [surface, mode, touchScale, reduceMotion, court],
  );
  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

/** Repaints everything inside it to stand on a court: for a match on another surface than yours. */
export function CourtTheme({
  surface,
  children,
}: {
  surface: CourtSurface;
  children: ReactNode;
}) {
  const { mode, touchScale, reduceMotion } = useTheme();
  const value = useMemo(
    () =>
      build(
        courtPalette(surface, mode),
        mode,
        touchScale > 1,
        reduceMotion,
        courtPaint(surface, mode),
      ),
    [surface, mode, touchScale, reduceMotion],
  );
  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}
