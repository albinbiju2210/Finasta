import { useLocalSearchParams } from 'expo-router';
import { BudgetDashboard } from '@/components/budget-dashboard';

export default function BudgetDetailsScreen() {
  const { budgetId, period } = useLocalSearchParams<{ budgetId: string; period?: string }>();
  return <BudgetDashboard key={budgetId} budgetId={budgetId} initialPeriod={period} />;
}
