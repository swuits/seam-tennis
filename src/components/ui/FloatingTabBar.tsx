/**
 * Floating tab bar.
 *
 * - Floats above content; only the active tab shows its label, on a block of colour that slides
 *   between tabs (it inherits the current position when re-targeted).
 * - Shrinks while you scroll down to read, and comes back on any upward scroll.
 * - The "+" beside it grows into a menu of the things you start from anywhere: a match,
 *   a practice session, or quick scoring without video.
 * Accessibility: a real tablist with selected states; the menu is a modal group with a close.
 */
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import { useEffect, useState } from 'react';
import { LayoutChangeEvent, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { buzz } from '@/lib/feedback';
import { headedTo, movePage } from '@/lib/pageMotion';
import { PaperTheme, useTheme } from '@/theme';
import { springs } from '@/theme/motion';
import { useScrollChrome } from './ScrollChrome';

type IconName = keyof typeof Ionicons.glyphMap;

export interface TabMeta {
  label: string;
  icon: IconName;
}

const MENU: { label: string; detail: string; icon: IconName; href: string; testID: string }[] = [
  { label: 'Start a match', detail: 'Score, record and let Seam call it', icon: 'tennisball', href: '/match/new', testID: 'menu-match' },
  { label: 'Practice session', detail: 'Drills, make or miss, streaks', icon: 'fitness', href: '/practice', testID: 'menu-practice' },
  { label: 'Quick score', detail: 'Scoring only, no camera', icon: 'stopwatch', href: '/match/new?quick=1', testID: 'menu-quick' },
  { label: 'Import a recording', detail: 'Pick a video, Seam keeps the score', icon: 'film', href: '/match/import', testID: 'menu-import' },
];

const pathOfTab = (name: string): string => (name === 'index' ? '/' : `/${name}`);
const MENU_FOLD_MS = 240;
/** Its own layer in the browser's page transitions, so it holds still while pages move under it. */
const STAYS = Platform.OS === 'web' ? ({ viewTransitionName: 'seam-tabs' } as object) : null;

type Props = BottomTabBarProps & { meta: Record<string, TabMeta> };

export function FloatingTabBar(props: Props) {
  return (
    <PaperTheme>
      <Bar {...props} />
    </PaperTheme>
  );
}

function Bar({ state, descriptors, navigateToTab, insets, meta }: Props) {
  const t = useTheme();
  const chrome = useScrollChrome();
  const [open, setOpen] = useState(false);
  /** Still on screen while it folds away. */
  const [showing, setShowing] = useState(false);
  if (open && !showing) setShowing(true);
  const [layouts, setLayouts] = useState<Record<number, { x: number; w: number }>>({});
  const pillX = useSharedValue(0);
  const pillW = useSharedValue(0);
  const menu = useSharedValue(0);
  const narrow = useWindowDimensions().width < 360;
  const glass = !t.isHighContrast && Platform.OS !== 'android';

  useEffect(() => {
    const l = layouts[state.index];
    if (!l) return;
    if (pillW.value === 0) {
      pillX.set(l.x);
      pillW.set(l.w);
    } else {
      pillX.set(withSpring(l.x, springs.snappy));
      pillW.set(withSpring(l.w, springs.snappy));
    }
  }, [layouts, state.index, pillX, pillW]);

  useEffect(() => {
    menu.set(withSpring(open ? 1 : 0, open ? springs.lively : springs.snappy));
    if (open) return;
    const gone = setTimeout(() => setShowing(false), MENU_FOLD_MS);
    return () => clearTimeout(gone);
  }, [open, menu]);

  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: pillX.value }], width: pillW.value }));
  const bar = useAnimatedStyle(() => {
    const c = chrome?.compact.value ?? 0;
    return { transform: [{ translateY: interpolate(c, [0, 1], [0, 10]) }, { scale: interpolate(c, [0, 1], [1, 0.86]) }] };
  });
  const plus = useAnimatedStyle(() => ({ transform: [{ rotate: `${menu.value * 45}deg` }] }));
  const sheet = useAnimatedStyle(() => ({
    opacity: menu.value,
    transform: [{ translateY: interpolate(menu.value, [0, 1], [24, 0]) }, { scale: interpolate(menu.value, [0, 1], [0.6, 1]) }],
  }));
  const scrim = useAnimatedStyle(() => ({ opacity: menu.value }));

  const onLayout = (i: number) => (e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout;
    setLayouts((prev) => (prev[i]?.x === x && prev[i]?.w === width ? prev : { ...prev, [i]: { x, w: width } }));
  };

  const surface = (radius: number) => (
    <>
      {glass ? <BlurView tint={t.isDark ? 'dark' : 'light'} intensity={70} style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]} /> : null}
      <View style={[StyleSheet.absoluteFill, { borderRadius: radius, backgroundColor: glass ? t.color.chrome : t.color.surface, borderWidth: t.isHighContrast ? 1.5 : 0, borderColor: t.color.hairline }]} />
    </>
  );

  return (
    <>
      {showing ? (
        <Animated.View pointerEvents={open ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, scrim]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close menu" style={[StyleSheet.absoluteFill, { backgroundColor: t.color.scrim }]} onPress={() => setOpen(false)} />
        </Animated.View>
      ) : null}
      <View pointerEvents="box-none" style={[styles.wrap, STAYS, { bottom: Math.max(insets.bottom, 10) + 6 }]}>
        {showing ? (
          <Animated.View pointerEvents={open ? 'auto' : 'none'} accessibilityViewIsModal={open} style={[styles.menu, t.isDark || t.isHighContrast ? null : styles.shadow, sheet]}>
            {surface(10)}
            <Text style={[t.type.label, { paddingHorizontal: 14, paddingTop: 6, paddingBottom: 4 }]}>New</Text>
            {MENU.map((item) => (
              <Pressable
                key={item.href}
                testID={item.testID}
                accessibilityRole="button"
                accessibilityLabel={`${item.label}. ${item.detail}`}
                onPress={() => {
                  setOpen(false);
                  router.push(item.href as never);
                }}
                style={({ pressed }) => [styles.menuItem, { backgroundColor: pressed ? t.color.surfaceAlt : 'transparent', minHeight: t.minTouch + 8 }]}
              >
                <View style={[styles.menuIcon, { backgroundColor: item.icon === 'tennisball' ? t.color.ball : t.color.surfaceAlt }]}>
                  <Ionicons name={item.icon} size={18} color={item.icon === 'tennisball' ? t.color.onBall : t.color.text} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[t.type.bodyStrong, { fontSize: 16 }]}>{item.label}</Text>
                  <Text style={[t.type.small, { fontSize: 14 }]}>{item.detail}</Text>
                </View>
              </Pressable>
            ))}
          </Animated.View>
        ) : null}
        <Animated.View style={[styles.row, bar]}>
          <View accessibilityRole="tablist" style={[styles.bar, t.isDark || t.isHighContrast ? null : styles.shadow]}>
            {surface(10)}
            <Animated.View style={[styles.activePill, { backgroundColor: t.color.primary }, pill]} />
            {state.routes.map((route, i) => {
              const m = meta[route.name] ?? { label: descriptors[route.key]?.options.title ?? route.name, icon: 'ellipse' as IconName };
              const focused = i === state.index;
              return (
                <Pressable
                  key={route.key}
                  onLayout={onLayout(i)}
                  testID={`tab-${route.name}`}
                  accessibilityRole="tab"
                  accessibilityLabel={m.label}
                  accessibilityState={{ selected: focused }}
                  aria-selected={focused}
                  onPress={() => {
                    // With quick taps the bar is a step behind: compare with where we are going.
                    const path = pathOfTab(route.name);
                    if (path !== (headedTo() ?? pathOfTab(state.routes[state.index].name))) {
                      buzz('select');
                      movePage(() => navigateToTab(route.key), path);
                    }
                  }}
                  style={[styles.tab, { paddingHorizontal: narrow ? 12 : 16, minHeight: Math.max(t.minTouch, 48) }]}
                >
                  <Ionicons name={(focused ? m.icon : `${m.icon}-outline`) as IconName} size={20} color={focused ? t.color.onPrimary : t.color.textMuted} />
                  {focused ? <Text style={[styles.tabLabel, { color: t.color.onPrimary, ...t.fonts.bodyBold }]}>{m.label}</Text> : null}
                </Pressable>
              );
            })}
          </View>
          <Pressable
            testID="tab-new"
            accessibilityRole="button"
            accessibilityLabel={open ? 'Close new menu' : 'New: match, practice or quick score'}
            accessibilityState={{ expanded: open }}
            aria-expanded={open}
            onPress={() => {
              buzz('select');
              setOpen((o) => !o);
            }}
            style={[styles.plus, { backgroundColor: t.color.ball, width: Math.max(56, t.minTouch + 8), height: Math.max(56, t.minTouch + 8) }, t.isDark || t.isHighContrast ? null : styles.shadow]}
          >
            <Animated.View style={plus}>
              <Ionicons name="add" size={28} color={t.color.onBall} />
            </Animated.View>
          </Pressable>
        </Animated.View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bar: { flexDirection: 'row', alignItems: 'center', padding: 4, borderRadius: 10 },
  shadow: { shadowColor: '#0E0F12', shadowOpacity: 0.16, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 10 },
  activePill: { position: 'absolute', left: 0, top: 4, bottom: 4, borderRadius: 7 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 7 },
  tabLabel: { fontSize: 15 },
  plus: { borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  menu: { width: 300, padding: 8, borderRadius: 10, marginBottom: 12, alignSelf: 'flex-end', marginRight: 16, transformOrigin: 'bottom right' },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 6 },
  menuIcon: { width: 38, height: 38, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
});
