import { BlurView } from "expo-blur";
import { ReactNode } from "react";
import {
  Platform,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from "react-native";
import Animated, {
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  Extrapolation,
} from "react-native-reanimated";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { useTheme } from "@/theme";
import { screenIn, springs } from "@/theme/motion";
import { useScrollChrome } from "./ScrollChrome";

interface Props {
  children: ReactNode;
  scroll?: boolean;
  /** Large editorial title at the top of the screen. */
  title?: ReactNode;
  /** Plain-text title for the compact header that appears on scroll (defaults to `title` if it is a string). */
  compactTitle?: string;
  eyebrow?: string;
  right?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  edges?: ("top" | "bottom" | "left" | "right")[];
  /** Fade the content in when the screen first opens. Off for screens that stagger their own blocks. */
  animateIn?: boolean;
}

const COLLAPSE_AT = 64;

/**
 * Page scaffold with a collapsing title: the big serif title scrolls away with the content and
 * a compact, translucent header fades in with the same words (spatially continuous: the title
 * never teleports). Scroll direction also drives the floating tab bar.
 */
export function Screen({
  children,
  scroll = true,
  title,
  compactTitle,
  eyebrow,
  right,
  contentStyle,
  edges = ["top", "left", "right"],
  animateIn = true,
}: Props) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const chrome = useScrollChrome();
  const y = useSharedValue(0);
  const lastY = useSharedValue(0);
  const small = compactTitle ?? (typeof title === "string" ? title : undefined);

  const onScroll = useAnimatedScrollHandler((e) => {
    const next = e.contentOffset.y;
    y.set(next);
    if (chrome) {
      const dy = next - lastY.value;
      if (next < 40 || dy < -6)
        chrome.compact.set(withSpring(0, springs.snappy));
      else if (dy > 6) chrome.compact.set(withSpring(1, springs.snappy));
    }
    lastY.set(next);
  });

  const bar = useAnimatedStyle(() => ({
    opacity: interpolate(
      y.value,
      [COLLAPSE_AT - 24, COLLAPSE_AT],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }));
  const barTitle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: interpolate(
          y.value,
          [COLLAPSE_AT - 24, COLLAPSE_AT + 12],
          [8, 0],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));
  const big = useAnimatedStyle(() => ({
    opacity: interpolate(
      y.value,
      [0, COLLAPSE_AT],
      [1, 0.2],
      Extrapolation.CLAMP,
    ),
    transform: [
      {
        scale: interpolate(y.value, [-120, 0], [1.08, 1], Extrapolation.CLAMP),
      },
    ],
  }));

  const header = title ? (
    <Animated.View style={[styles.header, big]}>
      <View style={{ flex: 1 }}>
        {eyebrow ? (
          <Text style={[t.type.label, { marginBottom: 6 }]}>{eyebrow}</Text>
        ) : null}
        <Text accessibilityRole="header" style={t.type.hero}>
          {title}
        </Text>
      </View>
      {right}
    </Animated.View>
  ) : null;
  const inner = (
    <Animated.View
      entering={animateIn ? screenIn : undefined}
      style={[styles.content, contentStyle]}
    >
      {header}
      {children}
    </Animated.View>
  );
  const glass = !t.isHighContrast && Platform.OS !== "android";
  return (
    <SafeAreaView
      edges={edges}
      style={[styles.fill, { backgroundColor: t.color.bg }]}
    >
      {scroll ? (
        <Animated.ScrollView
          onScroll={onScroll}
          scrollEventThrottle={16}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          {inner}
        </Animated.ScrollView>
      ) : (
        inner
      )}
      {scroll && small ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.compact,
            {
              height: insets.top + 44,
              paddingTop: insets.top,
              borderBottomColor: t.color.border,
            },
            bar,
          ]}
        >
          {glass ? (
            <BlurView
              tint={t.isDark ? "dark" : "light"}
              intensity={60}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: glass ? t.color.chrome : t.color.bg },
            ]}
          />
          <Animated.Text
            importantForAccessibility="no"
            style={[
              styles.compactTitle,
              { color: t.color.text, ...t.fonts.displayMedium },
              barTitle,
            ]}
            numberOfLines={1}
          >
            {small}
          </Animated.Text>
        </Animated.View>
      ) : null}
    </SafeAreaView>
  );
}

export function Section({
  title,
  children,
  action,
  eyebrow,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  eyebrow?: string;
}) {
  const t = useTheme();
  return (
    <View style={{ marginTop: t.space.xl }}>
      <View style={styles.sectionHead}>
        <View style={{ flex: 1 }}>
          {eyebrow ? (
            <Text style={[t.type.label, { marginBottom: 2 }]}>{eyebrow}</Text>
          ) : null}
          <Text
            accessibilityRole="header"
            style={eyebrow ? t.type.cardTitle : t.type.label}
          >
            {title}
          </Text>
        </View>
        {action}
      </View>
      {children}
    </View>
  );
}

type Tone = "surface" | "alt" | "ink" | "ball";

/** Soft, low shadow that separates white surfaces from a white page. */
export function useElevation(level: 1 | 2 = 1): ViewStyle {
  const t = useTheme();
  if (t.isHighContrast || t.isDark) return {};
  return level === 1
    ? {
        shadowColor: "#0E0F12",
        shadowOpacity: 0.045,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 6 },
        elevation: 2,
      }
    : {
        shadowColor: "#0E0F12",
        shadowOpacity: 0.1,
        shadowRadius: 28,
        shadowOffset: { width: 0, height: 14 },
        elevation: 8,
      };
}

export function Card({
  children,
  style,
  tone = "surface",
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?: Tone;
}) {
  const t = useTheme();
  const elevation = useElevation(1);
  const bg = {
    ink: t.color.ink,
    alt: t.color.surfaceAlt,
    ball: t.color.ball,
    surface: t.color.surface,
  }[tone];
  const outlined = tone === "surface" && !t.isHighContrast;
  return (
    <View
      style={[
        {
          backgroundColor: bg,
          borderRadius: t.radius.lg,
          padding: t.space.md + 2,
          borderWidth: t.isHighContrast
            ? 1.5
            : outlined
              ? StyleSheet.hairlineWidth
              : 0,
          borderColor: t.color.border,
        },
        tone === "surface" ? elevation : null,
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Hairline-divided rows inside a card (settings, stats): the "unslop" list. */
export function Rows({ children }: { children: ReactNode }) {
  const t = useTheme();
  const items = (Array.isArray(children) ? children : [children])
    .flat()
    .filter(Boolean);
  return (
    <View>
      {items.map((child, i) => (
        <View
          key={i}
          style={
            i > 0
              ? {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: t.color.hairline,
                }
              : null
          }
        >
          {child}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scroll: { flexGrow: 1 },
  content: {
    flex: 1,
    paddingHorizontal: 20,
    paddingBottom: 140,
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingTop: 20,
    paddingBottom: 8,
    gap: 12,
  },
  sectionHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginBottom: 12,
    gap: 12,
  },
  compact: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  compactTitle: { fontSize: 19, marginTop: 2 },
});
