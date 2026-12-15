import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { initializeDatabase } from '@/core/database';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <SQLiteProvider
      databaseName="finasta.db"
      onInit={initializeDatabase}
    >
      <ThemeProvider
        value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}
      >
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
