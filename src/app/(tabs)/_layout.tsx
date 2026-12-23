import { Tabs } from 'expo-router';
import { FloatingTabBar, TabMeta } from '@/components/ui/FloatingTabBar';
import { ScrollChromeProvider } from '@/components/ui/ScrollChrome';

const META: Record<string, TabMeta> = {
  index: { label: 'Home', icon: 'tennisball' },
  matches: { label: 'Matches', icon: 'list' },
  practice: { label: 'Practice', icon: 'fitness' },
  profile: { label: 'You', icon: 'person-circle' },
};

export default function TabsLayout() {
  return (
    <ScrollChromeProvider>
      <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <FloatingTabBar {...props} meta={META} />}>
        <Tabs.Screen name="index" options={{ title: 'Home' }} />
        <Tabs.Screen name="matches" options={{ title: 'Matches' }} />
        <Tabs.Screen name="practice" options={{ title: 'Practice' }} />
        <Tabs.Screen name="profile" options={{ title: 'You' }} />
      </Tabs>
    </ScrollChromeProvider>
  );
}
