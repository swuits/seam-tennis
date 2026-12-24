import { Tabs } from "expo-router";
import { FloatingTabBar, TabMeta } from "@/components/ui/FloatingTabBar";
import { ScrollChromeProvider } from "@/components/ui/ScrollChrome";
import { useTheme } from "@/theme";
import { TAB_FADE_MS } from "@/theme/motion";

const META: Record<string, TabMeta> = {
  index: { label: "Home", icon: "tennisball" },
  matches: { label: "Matches", icon: "list" },
  practice: { label: "Practice", icon: "fitness" },
  profile: { label: "You", icon: "person-circle" },
};

export default function TabsLayout() {
  const t = useTheme();
  // A quick cross-fade between tabs; none at all under Reduce Motion.
  const animation = t.reduceMotion ? ("none" as const) : ("fade" as const);
  return (
    <ScrollChromeProvider>
      <Tabs
        screenOptions={{
          headerShown: false,
          animation,
          transitionSpec: {
            animation: "timing",
            config: { duration: TAB_FADE_MS },
          },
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
