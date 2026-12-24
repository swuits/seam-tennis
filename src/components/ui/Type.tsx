/**
 * Editorial type helpers.
 *
 * - <Headline>Every point, <Em>kept.</Em></Headline>: bold title whose last words drop to grey,
 *   the two-tone headline Apple uses on its product pages.
 * - <Eyebrow>: tiny letter-spaced label above titles and sections.
 * - <Numeral value="63.4" unit="%" />: big light number whose decimals and unit are dimmed,
 *   so the eye reads the whole number first.
 */
import { ReactNode } from "react";
import { StyleProp, Text, TextStyle } from "react-native";
import { useTheme } from "@/theme";
import { displayLine, displayTracking } from "@/theme/tokens";

export function Em({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text style={{ color: t.color.textMuted }}>{children}</Text>;
}

export function Headline({
  children,
  size = 38,
  style,
  header = true,
}: {
  children: ReactNode;
  size?: number;
  style?: StyleProp<TextStyle>;
  header?: boolean;
}) {
  const t = useTheme();
  return (
    <Text
      accessibilityRole={header ? "header" : undefined}
      style={[
        t.type.hero,
        {
          fontSize: size,
          lineHeight: displayLine(size),
          letterSpacing: displayTracking(size),
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export function Eyebrow({
  children,
  style,
  color,
}: {
  children: ReactNode;
  style?: StyleProp<TextStyle>;
  color?: string;
}) {
  const t = useTheme();
  return (
    <Text style={[t.type.label, color ? { color } : null, style]}>
      {children}
    </Text>
  );
}

/** Splits "63.4" into "63" + ".4"; non-numeric values are shown whole. */
export function splitNumber(value: string): [string, string] {
  const m = /^(-?[\d,]+)(\.\d+)?$/.exec(value);
  return m ? [m[1], m[2] ?? ""] : [value, ""];
}

export function Numeral({
  value,
  unit,
  size = 44,
  color,
  style,
  accessibilityLabel,
}: {
  value: string;
  unit?: string;
  size?: number;
  color?: string;
  style?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const [whole, frac] = splitNumber(value);
  // Muted, not faint: dimmed parts are still text and must meet WCAG AA (4.5:1) at small sizes.
  const faint = t.color.textMuted;
  return (
    <Text
      accessibilityLabel={accessibilityLabel ?? `${value}${unit ?? ""}`}
      style={[
        t.type.numeral,
        {
          fontSize: size,
          lineHeight: Math.round(size * 1.14),
          letterSpacing: -size * 0.036,
        },
        color ? { color } : null,
        style,
      ]}
    >
      {whole}
      {frac ? <Text style={{ color: faint }}>{frac}</Text> : null}
      {unit ? (
        <Text style={{ color: faint, fontSize: size * 0.5, letterSpacing: 0 }}>
          {unit}
        </Text>
      ) : null}
    </Text>
  );
}
