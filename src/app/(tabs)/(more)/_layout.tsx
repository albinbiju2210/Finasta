import { palette as c } from '@/constants/theme';
import { Stack } from 'expo-router';

export const unstable_settings = { initialRouteName: 'explore' };

export default function MoreLayout() {
  return (
    <Stack screenOptions={{ headerTintColor: c.accent, headerShadowVisible: false }}>
      <Stack.Screen name="explore" options={{ headerShown: false, title: 'More' }} />
      <Stack.Screen name="savings" options={{ title: 'Savings' }} />
      <Stack.Screen name="commitments" options={{ title: 'Commitments' }} />
      <Stack.Screen name="settings" options={{ title: 'Settings' }} />
      <Stack.Protected guard={__DEV__}>
        <Stack.Screen name="database-test" options={{ title: 'Database test' }} />
      </Stack.Protected>
    </Stack>
  );
}
