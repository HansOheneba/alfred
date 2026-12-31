import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';

import { AiPermissionAsk } from '@/components/ai/permission-sheet';
import { SigningIn } from '@/components/auth/signing-in';
import { useAiPermission } from '@/lib/ai-permission';
import { AuthProvider, useAuth } from '@/lib/auth';
import { useOnboarding } from '@/lib/onboarding';
import { OverviewProvider } from '@/lib/overview';

SplashScreen.preventAutoHideAsync();

function Routes() {
  const { session, loading } = useAuth();
  const onboarding = useOnboarding(session?.user.id ?? null).status;
  const permission = useAiPermission(session?.user.id ?? null);
  const waiting = loading || permission === 'checking' || onboarding === 'checking';

  useEffect(() => {
    if (!waiting) SplashScreen.hideAsync();
  }, [waiting]);

  if (loading) return null;
  if (waiting) return <SigningIn />;
  return (
    <OverviewProvider key={session?.user.id ?? 'signed-out'}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={!!session && onboarding === 'done'}>
          <Stack.Screen name="(tabs)" />
        </Stack.Protected>
        <Stack.Protected guard={!!session && onboarding === 'needed'}>
          <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
        </Stack.Protected>
        <Stack.Protected guard={!session}>
          <Stack.Screen name="sign-in" options={{ animation: 'fade' }} />
        </Stack.Protected>
      </Stack>
      {session ? <AiPermissionAsk /> : null}
    </OverviewProvider>
  );
}

export default function RootLayout() {
  const dark = useColorScheme() === 'dark';
  return (
    <ThemeProvider value={dark ? DarkTheme : DefaultTheme}>
      <AuthProvider>
        <Routes />
      </AuthProvider>
    </ThemeProvider>
  );
}
