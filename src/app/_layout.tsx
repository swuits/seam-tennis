import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider } from "@/lib/auth";
import { AutoSync } from "@/features/sync/AutoSync";
import { ThemeProvider, useTheme } from "@/theme";

SplashScreen.preventAutoHideAsync().catch(() => undefined);

function Navigator() {
  const t = useTheme();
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
  };
  return (
    <>
      <StatusBar style={t.isDark ? "light" : "dark"} />
      <Stack screenOptions={header}>
        <Stack.Screen
          name="(tabs)"
          options={{ headerShown: false, title: "Seam" }}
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

export default function RootLayout() {
  // The app uses the built-in system font, so there's nothing to load before the first frame.
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => undefined);
  }, []);

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <AutoSync />
          <Navigator />
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
