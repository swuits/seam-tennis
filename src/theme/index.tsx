import { createContext, ReactNode, useContext, useMemo } from "react";
import { TextStyle, useColorScheme } from "react-native";
import { useAppStore } from "@/store/useAppStore";
import {
  dark,
  fonts,
  highContrast,
  light,
  MIN_TOUCH,
  Palette,
  radius,
  displayLine,
  displayTracking,
  space,
} from "./tokens";

export interface Theme {
  color: Palette;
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
  isDark: boolean,
  isHighContrast: boolean,
  large: boolean,
  reduceMotion: boolean,
): Theme => {
  const tabular: TextStyle = { fontVariant: ["tabular-nums"] };
  return {
    color,
    isDark,
    isHighContrast,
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
        fontSize: 17,
        lineHeight: 22,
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
        fontSize: 11,
        lineHeight: 16,
        letterSpacing: 0.8,
        textTransform: "uppercase",
        color: color.textMuted,
      },
      score: {
        ...fonts.display,
        fontSize: 56,
        lineHeight: 60,
        letterSpacing: displayTracking(56),
        color: color.text,
        ...tabular,
      },
      numeral: {
        ...fonts.numeral,
        fontSize: 44,
        lineHeight: 50,
        letterSpacing: -1.2,
        color: color.text,
        ...tabular,
      },
      cardTitle: {
        ...fonts.displayMedium,
        fontSize: 22,
        lineHeight: 27,
        letterSpacing: displayTracking(22),
        color: color.text,
      },
    },
  };
};

const ThemeContext = createContext<Theme>(
  build(light, false, false, false, false),
);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme();
  const {
    theme,
    highContrast: hc,
    largeButtons,
    reduceMotion,
  } = useAppStore((s) => s.settings);
  const value = useMemo(() => {
    const isDark =
      theme === "dark" || (theme === "system" && scheme === "dark");
    const palette = hc ? highContrast : isDark ? dark : light;
    return build(palette, isDark || hc, hc, largeButtons, reduceMotion);
  }, [scheme, theme, hc, largeButtons, reduceMotion]);
  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export const useTheme = (): Theme => useContext(ThemeContext);
