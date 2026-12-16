export const primaryTabs = [
  { name: 'index', href: '/', label: 'Home', icon: 'home', sf: 'house' },
  { name: 'accounts', href: '/accounts', label: 'Accounts', icon: 'account_balance_wallet', sf: 'wallet.bifold' },
  { name: 'transactions', href: '/transactions', label: 'Activity', icon: 'swap_horiz', sf: 'arrow.left.arrow.right' },
  { name: 'budgets', href: '/budgets', label: 'Budgets', icon: 'pie_chart', sf: 'chart.pie' },
  { name: '(more)', href: '/explore', label: 'More', icon: 'grid_view', sf: 'square.grid.2x2' },
] as const;
