import { previewName } from '@/core/database/personal';
import { DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'react-native';
import { palette } from '@/constants/theme';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { initializeDatabase } from '@/core/database';

SplashScreen.preventAutoHideAsync();

// Explicit opt-in is isolated from the normal v6 database.
const sandbox = process.env.EXPO_PUBLIC_DEBT_SANDBOX === '1';
const init: NonNullable<React.ComponentProps<typeof SQLiteProvider>['onInit']> =
  db => initializeDatabase(db, sandbox ? { personal: true } : undefined);

export default function RootLayout() {

  return (
    <SQLiteProvider
      databaseName={sandbox ? previewName : "finasta.db"}
      onInit={init}
    >
      <ThemeProvider
        value={{ ...DefaultTheme, colors: { ...DefaultTheme.colors, primary: palette.accent, background: palette.background,
          card: palette.backgroundElement, text: palette.text, border: palette.border, notification: palette.danger } }}
      >
        <StatusBar barStyle="dark-content" />
        <AnimatedSplashOverlay />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="income" />
          <Stack.Screen name="transfers" />
          <Stack.Screen name="accounts/[id]" />
          <Stack.Screen name="transfer-details/[id]" />
          <Stack.Screen name="commitments/[id]" />
        </Stack>
      </ThemeProvider>
    </SQLiteProvider>
  );
}
