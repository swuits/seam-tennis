import { Archivo_600SemiBold, Archivo_800ExtraBold } from '@expo-google-fonts/archivo';
import { Inter_400Regular, Inter_500Medium, Inter_700Bold } from '@expo-google-fonts/inter';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from '@/lib/auth';
import { AutoSync } from '@/features/sync/AutoSync';
import { ThemeProvider, useTheme } from '@/theme';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

function Navigator() {
  const t = useTheme();
  const header = {
    headerStyle: { backgroundColor: t.color.bg },
    headerTintColor: t.color.text,
    headerTitleStyle: { fontFamily: t.fonts.displayMedium },
    headerShadowVisible: false,
    contentStyle: { backgroundColor: t.color.bg },
    // Native iOS push/pop (interactive swipe-back), fade for reduced motion.
    animation: t.reduceMotion ? ('fade' as const) : ('default' as const),
  };
  return (
    <>
      <StatusBar style={t.isDark ? 'light' : 'dark'} />
      <Stack screenOptions={header}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Seam' }} />
        <Stack.Screen name="match/new" options={{ title: 'New match', presentation: 'modal' }} />
        <Stack.Screen name="match/[id]/live" options={{ title: 'Live match', headerShown: false, gestureEnabled: false, animation: 'fade_from_bottom' }} />
        <Stack.Screen name="match/[id]/index" options={{ title: 'Match' }} />
        <Stack.Screen name="match/[id]/review" options={{ title: 'Review' }} />
        <Stack.Screen name="practice/[id]" options={{ title: 'Practice' }} />
        <Stack.Screen name="opponent/[id]" options={{ title: 'Head to head' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Screen name="auth" options={{ title: 'Account', presentation: 'modal' }} />
        <Stack.Screen name="share/[token]" options={{ title: 'Shared match' }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [loaded, error] = useFonts({ Archivo_600SemiBold, Archivo_800ExtraBold, Inter_400Regular, Inter_500Medium, Inter_700Bold });

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync().catch(() => undefined);
  }, [loaded, error]);

  // If fonts fail we still render with system fonts rather than block the app.
  if (!loaded && !error) return null;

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
