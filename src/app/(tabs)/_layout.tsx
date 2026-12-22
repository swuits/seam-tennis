import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { ColorValue } from 'react-native';
import { useTheme } from '@/theme';

type IconName = keyof typeof Ionicons.glyphMap;

const icon =
  (name: IconName) =>
  ({ color, size }: { color: ColorValue; size: number }) => <Ionicons name={name} color={typeof color === 'string' ? color : undefined} size={size} />;

export default function TabsLayout() {
  const t = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.color.text,
        tabBarInactiveTintColor: t.color.textMuted,
        tabBarStyle: { backgroundColor: t.color.surface, borderTopColor: t.color.border, minHeight: 60 },
        tabBarLabelStyle: { fontFamily: t.fonts.bodyBold, fontSize: 12 },
        tabBarActiveBackgroundColor: t.isHighContrast ? t.color.surfaceAlt : undefined,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('tennisball') }} />
      <Tabs.Screen name="matches" options={{ title: 'Matches', tabBarIcon: icon('list') }} />
      <Tabs.Screen name="practice" options={{ title: 'Practice', tabBarIcon: icon('fitness') }} />
      <Tabs.Screen name="profile" options={{ title: 'You', tabBarIcon: icon('person-circle') }} />
    </Tabs>
  );
}
