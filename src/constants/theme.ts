
import '@/global.css';
import { Platform } from 'react-native';

export const Colors = {
  light: {
    background: '#F5F2EA',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#EAEFE9',
    text: '#172D40',
    textSecondary: '#78847F',
    primary: '#236B4C',
    primaryForeground: '#FFFFFF',
    accent: '#DCE9DF',
    border: '#E8E4DA',
    success: '#23845B',
    danger: '#C65B55',
    warning: '#C58B3B',
    card: '#FFFFFF',
    surfaceMuted: '#EFEEE8',
  },
  dark: {
    background: '#111C21',
    backgroundElement: '#1C2A30',
    backgroundSelected: '#293B36',
    text: '#F1F3ED',
    textSecondary: '#A0ADA7',
    primary: '#65A985',
    primaryForeground: '#10241B',
    accent: '#263D32',
    border: '#304047',
    success: '#65B88B',
    danger: '#E17D76',
    warning: '#E1B36C',
    card: '#1C2A30',
    surfaceMuted: '#243239',
  },
} as const;

export type ThemeColor =
  keyof typeof Colors.light &
  keyof typeof Colors.dark;

export const Brand = {
  name: 'FINASTA',
  tagline: 'Your money. Your clarity. Your control.',
  primary: '#236B4C',
  navy: '#172D40',
  ivory: '#F5F2EA',
} as const;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    serif: 'Georgia, serif',
    rounded: 'system-ui',
    mono: 'monospace',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 48,
  seven: 64,
  eight: 80,
} as const;

export const Radius = {
  small: 8,
  medium: 12,
  large: 18,
  extraLarge: 24,
  full: 999,
} as const;

export const Layout = {
  maxContentWidth: 1200,
  sidebarWidth: 248,
  mobileBreakpoint: 768,
} as const;

export const BottomTabInset =
  Platform.select({ ios: 50, android: 80 }) ?? 0;

export const MaxContentWidth = Layout.maxContentWidth;