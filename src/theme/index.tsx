import { createContext, ReactNode, useContext, useMemo } from 'react';
import { TextStyle, useColorScheme } from 'react-native';
import { useAppStore } from '@/store/useAppStore';
import { dark, fonts, highContrast, light, MIN_TOUCH, Palette, radius, serifLine, space } from './tokens';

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
    /** Compact serif for card titles. */
    serifTitle: TextStyle;
  };
}

const build = (color: Palette, isDark: boolean, isHighContrast: boolean, large: boolean, reduceMotion: boolean): Theme => {
  const tabular: TextStyle = { fontVariant: ['tabular-nums'] };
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
      hero: { fontFamily: fonts.serif, fontSize: 50, lineHeight: serifLine(50), letterSpacing: -1.3, color: color.text },
      title: { fontFamily: fonts.serif, fontSize: 36, lineHeight: serifLine(36), letterSpacing: -0.6, color: color.text },
      heading: { fontFamily: fonts.displayMedium, fontSize: 18, lineHeight: 24, letterSpacing: -0.3, color: color.text },
      body: { fontFamily: fonts.body, fontSize: 16, lineHeight: 23, color: color.text },
      bodyStrong: { fontFamily: fonts.bodyBold, fontSize: 16, lineHeight: 23, color: color.text },
      small: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: color.textMuted },
      label: {
        fontFamily: fonts.bodyBold,
        fontSize: 10.5,
        lineHeight: 16,
        letterSpacing: 1.8,
        textTransform: 'uppercase',
        color: color.textMuted,
      },
      score: { fontFamily: fonts.display, fontSize: 56, lineHeight: 60, color: color.text, ...tabular },
      numeral: { fontFamily: fonts.numeral, fontSize: 44, lineHeight: 50, letterSpacing: -1.6, color: color.text, ...tabular },
      serifTitle: { fontFamily: fonts.serif, fontSize: 26, lineHeight: serifLine(26), letterSpacing: -0.4, color: color.text },
    },
  };
};

const ThemeContext = createContext<Theme>(build(light, false, false, false, false));

export function ThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme();
  const { theme, highContrast: hc, largeButtons, reduceMotion } = useAppStore((s) => s.settings);
  const value = useMemo(() => {
    const isDark = theme === 'dark' || (theme === 'system' && scheme === 'dark');
    const palette = hc ? highContrast : isDark ? dark : light;
    return build(palette, isDark || hc, hc, largeButtons, reduceMotion);
  }, [scheme, theme, hc, largeButtons, reduceMotion]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = (): Theme => useContext(ThemeContext);
