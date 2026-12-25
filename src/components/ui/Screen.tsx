import { BlurView } from "expo-blur";
import { ReactNode, useState } from "react";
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
import { Enter } from "./Enter";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { arrivesWithPage } from "@/lib/pageMotion";
import { useTheme } from "@/theme";
import { arrivals, springs } from "@/theme/motion";
import { useScrollChrome } from "./ScrollChrome";

interface Props {
  children: ReactNode;
  scroll?: boolean;
  /** Poster title at the top of the screen. */
  title?: ReactNode;
  /** Plain-text title for the compact header that appears on scroll (defaults to `title` if it is a string). */
  compactTitle?: string;
  /** One quiet line under the title. */
  note?: string;
  right?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  edges?: ("top" | "bottom" | "left" | "right")[];
  /** Fade the content in when the screen first opens. Off for screens that stagger their own blocks. */
  animateIn?: boolean;
}

const COLLAPSE_AT = 64;
export const PAGE_GUTTER = 20;
export const PAGE_WIDTH = 760;

/**
 * Page scaffold with a collapsing title: the big title scrolls away with the content and
 * a compact, translucent header fades in with the same words (spatially continuous: the title
 * never teleports). Scroll direction also drives the floating tab bar.
 */
export function Screen({
  children,
  scroll = true,
  title,
  compactTitle,
  note,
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
        <Text accessibilityRole="header" style={t.type.hero}>
          {title}
        </Text>
        {note ? (
          <Text style={[t.type.body, { color: t.color.textMuted, marginTop: 8 }]}>
            {note}
          </Text>
        ) : null}
      </View>
      {right}
    </Animated.View>
  ) : null;
  // A page that is carried in by a transition is already moving; a second entrance would blur it.
  const [enters] = useState(() => animateIn && !arrivesWithPage());
  const Content = enters ? Enter : View;
  const inner = (
    <Content
      {...(enters ? { arrival: arrivals.screen } : null)}
      style={[styles.content, contentStyle]}
    >
      {header}
      {children}
    </Content>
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

/** A part of a page, opened by a thick rule like the bars on a tournament poster. */
export function Section({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={{ marginTop: 40 }}>
      <View style={[styles.sectionHead, { borderTopColor: t.color.text }]}>
        <Text
          accessibilityRole="header"
          style={[t.type.cardTitle, { flex: 1 }]}
        >
          {title}
        </Text>
        {action}
      </View>
      {children}
    </View>
  );
}

type Tone = "surface" | "alt" | "ink";

/** A flat block of colour, no shadow, no outline. Inside an <InkTheme> it is printed in that ink. */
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
  return (
    <View
      style={[
        {
          backgroundColor: tone === "ink" ? t.color.ink : t.color.surfaceAlt,
          borderRadius: t.radius.md,
          padding: t.space.md + 2,
          borderWidth: t.isHighContrast ? 1.5 : 0,
          borderColor: t.color.border,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Rows divided by a thin rule (settings, stats). */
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
    paddingHorizontal: PAGE_GUTTER,
    paddingBottom: 140,
    width: "100%",
    maxWidth: PAGE_WIDTH,
    alignSelf: "center",
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingTop: 20,
    paddingBottom: 8,
    gap: 12,
  },
  sectionHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: 4,
    paddingTop: 10,
    marginBottom: 14,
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
