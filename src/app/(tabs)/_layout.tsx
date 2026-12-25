import { Tabs } from "expo-router";
import { FloatingTabBar, TabMeta } from "@/components/ui/FloatingTabBar";
import { pageLayout } from "@/components/ui/PageLayout";
import { ScrollChromeProvider } from "@/components/ui/ScrollChrome";
import { browserMovesPages } from "@/lib/pageMotion";
import { useTheme } from "@/theme";
import { TAB_MOVE, tabScene } from "@/theme/motion";

const META: Record<string, TabMeta> = {
  index: { label: "Home", icon: "tennisball" },
  matches: { label: "Matches", icon: "list" },
  practice: { label: "Practice", icon: "fitness" },
  profile: { label: "You", icon: "person-circle" },
};

export default function TabsLayout() {
  const t = useTheme();
  // Tabs come in from the side you're heading to. A browser moves the whole page instead.
  const moves = browserMovesPages
    ? { animation: "none" as const }
    : t.reduceMotion
      ? { animation: "fade" as const }
      : { animation: "shift" as const, transitionSpec: TAB_MOVE, sceneStyleInterpolator: tabScene };
  return (
    <ScrollChromeProvider>
      <Tabs
        screenLayout={pageLayout}
        screenOptions={{
          headerShown: false,
          ...moves,
        }}
        tabBar={(props) => <FloatingTabBar {...props} meta={META} />}
      >
        <Tabs.Screen name="index" options={{ title: "Home" }} />
        <Tabs.Screen name="matches" options={{ title: "Matches" }} />
        <Tabs.Screen name="practice" options={{ title: "Practice" }} />
        <Tabs.Screen name="profile" options={{ title: "You" }} />
      </Tabs>
    </ScrollChromeProvider>
  );
}
