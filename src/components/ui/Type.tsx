/**
 * Editorial type helpers.
 *
 * - <Headline>Every point, <Em>kept.</Em></Headline>: bold title whose last words drop to grey,
 *   the two-tone headline Apple uses on its product pages.
 * - <Eyebrow>: tiny letter-spaced label above titles and sections.
 * - <Numeral value="63.4" unit="%" />: big light number whose decimals and unit are dimmed,
 *   so the eye reads the whole number first.
 */
import { ReactNode, useEffect, useState } from "react";
import { Platform, StyleProp, Text, TextStyle, View, ViewStyle } from "react-native";
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
} from "react-native-reanimated";
import { launchDelay } from "@/lib/launchClock";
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

const DIGITS = "0123456789".split("");

function Digit({
  digit,
  index,
  height,
  textStyle,
}: {
  digit: number;
  index: number;
  height: number;
  textStyle: StyleProp<TextStyle>;
}) {
  const at = useSharedValue(0);
  const [wait] = useState(() => launchDelay() + 220 + index * 60);
  const first = useSharedValue(true);
  useEffect(() => {
    const roll = withSpring(digit, {
      dampingRatio: 1,
      duration: 900,
      reduceMotion: ReduceMotion.System,
    });
    at.set(first.value ? withDelay(wait, roll) : roll);
    first.set(false);
  }, [digit, at, first, wait]);
  const column = useAnimatedStyle(() => ({
    transform: [{ translateY: -at.value * height }],
  }));
  return (
    <View style={{ height, overflow: "hidden" }}>
      <Animated.View style={column}>
        {DIGITS.map((d) => (
          <Text key={d} style={[textStyle, { height, lineHeight: height }]}>
            {d}
          </Text>
        ))}
      </Animated.View>
    </View>
  );
}

/** A headline number whose digits roll into place like an odometer, and roll on when it changes. */
export function Odometer({
  value,
  unit,
  size = 44,
  style,
  accessibilityLabel,
}: {
  value: number;
  unit?: string;
  size?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const text = value.toLocaleString("en-US");
  const height = Math.round(size * 1.14);
  const face: TextStyle = {
    ...t.type.numeral,
    fontSize: size,
    letterSpacing: -size * 0.036,
    lineHeight: height,
  };
  if (t.reduceMotion)
    return (
      <Numeral
        value={text}
        unit={unit}
        size={size}
        style={style as StyleProp<TextStyle>}
        accessibilityLabel={accessibilityLabel}
      />
    );
  return (
    <View
      accessible
      accessibilityRole={Platform.OS === "web" ? "image" : "text"}
      accessibilityLabel={accessibilityLabel ?? `${text}${unit ?? ""}`}
      style={[{ flexDirection: "row", alignItems: "baseline" }, style]}
    >
      <View
        style={{ flexDirection: "row" }}
        importantForAccessibility="no-hide-descendants"
        aria-hidden
      >
        {[...text].map((ch, i) =>
          /\d/.test(ch) ? (
            // Keyed from the right, so 999 → 1,000 adds a digit in front instead of shifting all.
            <Digit
              key={text.length - i}
              digit={Number(ch)}
              index={i}
              height={height}
              textStyle={face}
            />
          ) : (
            <Text key={text.length - i} style={face}>
              {ch}
            </Text>
          ),
        )}
      </View>
      {unit ? (
        <Text
          aria-hidden
          style={[
            face,
            {
              fontSize: size * 0.5,
              letterSpacing: 0,
              color: t.color.textMuted,
            },
          ]}
        >
          {unit}
        </Text>
      ) : null}
    </View>
  );
}
