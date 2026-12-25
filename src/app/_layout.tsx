import { useFonts } from "expo-font";
import { router, Stack } from "expo-router";
import { HeaderBackButton } from "expo-router/react-navigation";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Launch } from "@/components/brand/Launch";
import { pageLayout } from "@/components/ui/PageLayout";
import { AuthProvider } from "@/lib/auth";
import { browserMovesPages, installPageMotion } from "@/lib/pageMotion";
import { prepareSounds } from "@/lib/sounds";
import { AutoSync } from "@/features/sync/AutoSync";
import { RecordingRecovery } from "@/features/live/RecordingRecovery";
import { useAppStore } from "@/store/useAppStore";
import { ThemeProvider, useTheme } from "@/theme";
import { fontFiles } from "@/theme/tokens";

const isReduced = (): boolean =>
  useAppStore.getState().settings.reduceMotion || matchMedia("(prefers-reduced-motion: reduce)").matches;

SplashScreen.preventAutoHideAsync().catch(() => undefined);

function Navigator() {
  const t = useTheme();
  useEffect(() => installPageMotion(isReduced), []);
  const header = {
    headerStyle: { backgroundColor: t.color.bg },
    headerTintColor: t.color.text,
    headerTitleStyle: { ...t.fonts.displayMedium, fontSize: 16 },
    headerShadowVisible: false,
    contentStyle: { backgroundColor: t.color.bg },
    // Native iOS push/pop, with swipe-back from anywhere on the screen (not just the edge), like
    // iOS 26. Android gets the same right-to-left slide. Reduce Motion: a plain cross-fade.
    animation: t.reduceMotion
      ? ("fade" as const)
      : Platform.OS === "android"
        ? ("ios_from_right" as const)
        : ("default" as const),
    fullScreenGestureEnabled: true,
    // In a browser the header's own back button would skip the page transition.
    ...(browserMovesPages
      ? {
          headerLeft: ({ canGoBack, ...props }: { canGoBack?: boolean }) =>
            canGoBack ? <HeaderBackButton {...props} onPress={() => router.back()} /> : null,
        }
      : null),
  };
  // In a browser the page shows past the app's edges when you overscroll, and tints its toolbar.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    document.documentElement.style.backgroundColor = t.color.bg;
    document.body.style.backgroundColor = t.color.bg;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.color.bg);
  }, [t.color.bg]);
  return (
    <>
      <StatusBar style={t.isDark ? "light" : "dark"} />
      <Stack screenOptions={header} screenLayout={pageLayout}>
        <Stack.Screen
          name="(tabs)"
          options={{ headerShown: false, title: "Seam" }}
        />
        <Stack.Screen
          name="welcome"
          options={{
            title: "Welcome",
            headerShown: false,
            gestureEnabled: false,
            animation: "fade",
          }}
        />
        <Stack.Screen
          name="match/new"
          options={{ title: "New match", presentation: "modal" }}
        />
        <Stack.Screen
          name="match/import"
          options={{ title: "Import a match", presentation: "modal" }}
        />
        <Stack.Screen
          name="match/[id]/live"
          options={{
            title: "Live match",
            headerShown: false,
            gestureEnabled: false,
            animation: "fade_from_bottom",
          }}
        />
        <Stack.Screen name="match/[id]/index" options={{ title: "Match" }} />
        <Stack.Screen name="match/[id]/review" options={{ title: "Review" }} />
        <Stack.Screen name="analysis/[id]" options={{ title: "Analysis" }} />
        <Stack.Screen name="trends" options={{ title: "Your game" }} />
        <Stack.Screen name="practice/[id]" options={{ title: "Practice" }} />
        <Stack.Screen
          name="opponent/[id]"
          options={{ title: "Head to head" }}
        />
        <Stack.Screen name="settings" options={{ title: "Settings" }} />
        <Stack.Screen
          name="auth"
          options={{ title: "Account", presentation: "modal" }}
        />
        <Stack.Screen
          name="share/[token]"
          options={{ title: "Shared match" }}
        />
      </Stack>
    </>
  );
}

const LOAD_LIMIT_MS = 3000;

/**
 * True once the lettering is loaded and saved data is read, so the first screen is the right one
 * (theme, welcome or Home) and never changes typeface in front of you.
 */
function useAppReady(): boolean {
  const [lettered, failed] = useFonts(fontFiles);
  const [late, setLate] = useState(false);
  useEffect(() => {
    const limit = setTimeout(() => setLate(true), LOAD_LIMIT_MS);
    return () => clearTimeout(limit);
  }, []);
  const stored = useStoreReady();
  // Without its fonts the app still works in the system's: better than waiting any longer.
  return stored && (lettered || failed !== null || late);
}

function useStoreReady(): boolean {
  const [ready, setReady] = useState(() => useAppStore.persist.hasHydrated());
  useEffect(() => {
    if (ready) return;
    const done = () => setReady(true);
    const stop = useAppStore.persist.onFinishHydration(done);
    if (useAppStore.persist.hasHydrated()) done();
    // If storage can't be read, open anyway rather than sit on the splash forever.
    const limit = setTimeout(done, LOAD_LIMIT_MS);
    return () => {
      stop();
      clearTimeout(limit);
    };
  }, [ready]);
  return ready;
}

export default function RootLayout() {
  const ready = useAppReady();
  useEffect(() => {
    void prepareSounds();
  }, []);

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <AutoSync />
          <RecordingRecovery />
          <Launch ready={ready}>{ready ? <Navigator /> : null}</Launch>
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
