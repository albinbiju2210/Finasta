import { useEffect, useState } from 'react';
import { DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { AfterRestore } from '@/components/recovery-panel';
import { SQLiteProvider } from 'expo-sqlite';
import { Alert, Button, Platform, StatusBar, Text, View } from 'react-native';
import { palette } from '@/constants/theme';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { acquireDocumentLease } from '@/core/web-ownership';
import { DATABASE_NAME, initializeDatabase } from '@/core/database';

SplashScreen.preventAutoHideAsync();

function StartupFailure({ message }: { message: string }) {
  useEffect(() => { void SplashScreen.hideAsync(); }, []);
  const locked=Platform.OS==='web' && /createSyncAccessHandle|Access Handles|Writable stream/i.test(message);
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 16, backgroundColor: palette.background }}>
      <Text accessibilityRole="header" style={{ fontSize: 22, color: palette.text }}>FINASTA couldn&apos;t open your data</Text>
      <Text accessibilityRole="alert" style={{ color: palette.text }}>{locked?'Browser storage is still in use. Close other FINASTA tabs, wait a moment and retry. Keep your site data.':message}</Text>
      {locked && <Button title="Retry opening FINASTA" onPress={()=>window.location.reload()} />}
      <Text style={{ color: palette.text }}>Keep your app data. Close FINASTA and reopen it with the latest supported build. If this continues, seek recovery help before clearing storage or reinstalling.</Text>
    </View>
  );
}

class DatabaseError extends Error {}

function failStartup(error: Error): never {
  throw new DatabaseError(error.message);
}

export function ErrorBoundary({ error }: { error: Error }) {
  if (!(error instanceof DatabaseError)) throw error;
  return <StartupFailure message={error.message} />;
}

function BrowserDatabaseGate() {
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    let active = true;
    void acquireDocumentLease(navigator.locks).then(() => {
      if (active) setReady(true);
    }, error => {
      if (active) setFailure(error instanceof Error ? error.message : 'Browser storage unavailable.');
    });
    return () => { active = false; };
  }, []);
  if (failure) return <StartupFailure message={failure} />;
  if (ready) return <AppDatabase />;
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: palette.background }}>
      <Text accessibilityRole="alert" style={{ color: palette.text }}>
        Waiting for FINASTA storage. Close any other FINASTA tabs to continue automatically.
      </Text>
    </View>
  );
}

export default function RootLayout() {
  // A retired test launch must never fall through to the user's file.
  if (process.env.EXPO_PUBLIC_DEBT_SANDBOX === '1') {
    return <StartupFailure message="This preview configuration has retired. No database was opened." />;
  }
  return Platform.OS === 'web' ? <BrowserDatabaseGate /> : <AppDatabase />;
}

// A remount must never borrow the previous provider's live transaction.
// Expo publishes the handle to descendants only after onInit resolves.
const androidConnection = Platform.OS === 'android' ? { useNewConnection: true } : undefined;
async function prepareProvider(db: Parameters<typeof initializeDatabase>[0]) {
  try {
    await initializeDatabase(db);
  } catch (error) {
    // SDK 58 only stores the provider ref after successful initialization.
    if (androidConnection) await db.closeAsync().catch(() => undefined);
    throw error;
  }
}

function AppDatabase() {
  const [generation, setGeneration] = useState(0);
  return (
    <SQLiteProvider
      databaseName={DATABASE_NAME}
      options={androidConnection}
      onInit={prepareProvider}
      onError={failStartup}
    >
      <ThemeProvider
        value={{ ...DefaultTheme, colors: { ...DefaultTheme.colors, primary: palette.accent, background: palette.background,
          card: palette.backgroundElement, text: palette.text, border: palette.border, notification: palette.danger } }}
      >
        <StatusBar barStyle="dark-content" />
        <AnimatedSplashOverlay />
        <AfterRestore.Provider value={() => {
          setGeneration(g => g + 1);
          const message = 'Your verified backup replaced the previous data.';
          if (Platform.OS === 'web') window.alert('Restore complete. ' + message);
          else Alert.alert('Restore complete', message);
        }}>
        <Stack key={generation} screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="income" />
          <Stack.Screen name="transfers" />
          <Stack.Screen name="accounts/[id]" />
          <Stack.Screen name="transfer-details/[id]" />
          <Stack.Screen name="commitments/[id]" />
        </Stack>
        </AfterRestore.Provider>
      </ThemeProvider>
    </SQLiteProvider>
  );
}
