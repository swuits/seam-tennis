import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { Tabs } from 'expo-router';
import { useEffect } from 'react';
import { ColorValue, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useTheme } from '@/theme';
import { springs } from '@/theme/motion';

type IconName = keyof typeof Ionicons.glyphMap;

/** Outline when idle, filled + a small spring pop when the tab becomes active. */
function TabIcon({ name, focused, color, size }: { name: IconName; focused: boolean; color: ColorValue; size: number }) {
  const scale = useSharedValue(1);
  useEffect(() => {
    if (focused) scale.value = withSequence(withTiming(1.16, { duration: 110 }), withSpring(1, springs.lively));
  }, [focused, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const glyph = (focused ? name : `${name}-outline`) as IconName;
  return (
    <Animated.View style={style}>
      <Ionicons name={glyph} color={typeof color === 'string' ? color : undefined} size={size} />
    </Animated.View>
  );
}

const icon =
  (name: IconName) =>
  ({ color, size, focused }: { color: ColorValue; size: number; focused: boolean }) => <TabIcon name={name} focused={focused} color={color} size={size} />;

export default function TabsLayout() {
  const t = useTheme();
  const glass = !t.isHighContrast;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.isHighContrast ? t.color.text : t.color.primary,
        tabBarInactiveTintColor: t.color.textMuted,
        tabBarLabelStyle: { fontFamily: t.fonts.bodyBold, fontSize: 11, letterSpacing: 0.1 },
        tabBarActiveBackgroundColor: t.isHighContrast ? t.color.surfaceAlt : undefined,
        // Translucent material: content scrolls underneath (Screen pads its bottom for it).
        tabBarStyle: glass
          ? { position: 'absolute', backgroundColor: 'transparent', borderTopColor: t.color.border, borderTopWidth: StyleSheet.hairlineWidth, minHeight: 62, elevation: 0 }
          : { backgroundColor: t.color.surface, borderTopColor: t.color.border, minHeight: 62 },
        tabBarBackground: glass
          ? () => (
              <View style={StyleSheet.absoluteFill}>
                <BlurView tint={t.isDark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'} intensity={90} style={StyleSheet.absoluteFill} />
                <View style={[StyleSheet.absoluteFill, { backgroundColor: t.isDark ? 'rgba(11,12,14,0.55)' : 'rgba(255,255,255,0.72)' }]} />
              </View>
            )
          : undefined,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('tennisball') }} />
      <Tabs.Screen name="matches" options={{ title: 'Matches', tabBarIcon: icon('list') }} />
      <Tabs.Screen name="practice" options={{ title: 'Practice', tabBarIcon: icon('fitness') }} />
      <Tabs.Screen name="profile" options={{ title: 'You', tabBarIcon: icon('person-circle') }} />
    </Tabs>
  );
}
