import { Stack } from 'expo-router';

export default function BudgetsLayout() {
  return (
    <Stack>
      <Stack.Screen
        name="index"
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="[budgetId]"
        options={{ headerShown: false }}
      />
    </Stack>
  );
}
