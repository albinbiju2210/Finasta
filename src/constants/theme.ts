import '@/global.css';
import { Platform, StyleSheet } from 'react-native';

export const liquid = {
  base: '#f6f6f6',
  type: '#131417',
  label: '#36383d',
  secondary: 'rgba(26, 29, 34, 0.075)',
  selection: 'rgba(255, 255, 255, 0.68)',
  fallback: '#f4f4f5',
  keyline: 'rgba(24, 25, 29, 0.15)',
  reflection: 'rgba(255, 255, 255, 0.97)',
  tint: 'rgba(255, 255, 255, 0.15)',
  success: '#135943',
  danger: '#8d3341',
  successMuted: '#dceae4',
  dangerMuted: '#f3e1e3',
  shadow: '0px 6px 12px rgba(22,23,26,0.12)',
  dockHeight: 64,
  dockInset: 12,
  layers: {
    row: { radius: 24, blur: 4, displacement: 20, tint: 'rgba(255,255,255,0.21)' },
    choice: { radius: 24, blur: 4, displacement: 14, tint: 'rgba(255,255,255,0.15)' },
    tab: { radius: 30, blur: 5, displacement: 26, tint: 'rgba(255,255,255,0.54)' },
    control: { radius: 28, blur: 5, displacement: 19, tint: 'rgba(255,255,255,0.32)' },
    balance: { radius: 42, blur: 5, displacement: 34, tint: 'rgba(255,255,255,0.12)' },
    metric: { radius: 26, blur: 5, displacement: 22, tint: 'rgba(255,255,255,0.24)' },
    trend: { radius: 30, blur: 6, displacement: 16, tint: 'rgba(255,255,255,0.26)' },
    track: { radius: 27, blur: 4, displacement: 12, tint: 'rgba(255,255,255,0.16)' },
    segment: { radius: 24, blur: 4, displacement: 24, tint: 'rgba(255,255,255,0.63)' },
    dock: { radius: 38, blur: 8, displacement: 30, tint: 'rgba(255,255,255,0.40)' },
  },
} as const;
export type LiquidLayer = keyof typeof liquid.layers;

export const palette = {
  background: liquid.base,
  backgroundElement: liquid.fallback,
  elevated: '#e5e5e7',
  card: 'rgba(255,255,255,0.50)',
  surfaceMuted: '#e1e2e5',
  backgroundSelected: '#d9dce1',
  border: liquid.keyline,
  rim: 'rgba(26,29,34,0.24)',
  highlight: liquid.secondary,
  input: liquid.selection,
  sheet: Platform.OS === 'web' ? 'rgba(250,250,251,0.89)' : liquid.fallback,
  scrim: 'rgba(23,24,29,0.32)',
  text: liquid.type,
  textSecondary: liquid.label,
  muted: '#595b61',
  primary: liquid.type,
  primaryForeground: '#ffffff',
  accent: liquid.type,
  soft: liquid.label,
  success: liquid.success,
  successMuted: liquid.successMuted,
  danger: liquid.danger,
  dangerMuted: liquid.dangerMuted,
  warning: '#805209',
  wallet: '#dce9e6',
  credit: '#e6e3ee',
  heroGradient: 'linear-gradient(137deg, #ffffff, #efeff1)',
} as const;
export type ThemeColor = Exclude<keyof typeof palette, `${string}Gradient`>;

export const Brand = {
  name: 'FINASTA',
  tagline: 'Your money. Your clarity. Your control.',
  primary: palette.primary,
  navy: palette.background,
  ivory: palette.text,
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
export const Shadows = {
  card: 'inset 1px 2px 6px rgba(0,0,0,0.07), inset -2px -3px 6px white, 0px 4px 9px rgba(22,23,26,0.09)',
  elevated: '0px 12px 32px rgba(22,23,26,0.20)',
} as const;

export const type = StyleSheet.create({
  title: { fontSize: 31, fontWeight: '600', letterSpacing: -1, color: palette.text },
  heading: { fontSize: 19, fontWeight: '600', letterSpacing: -0.4, color: palette.text },
  body: { fontSize: 14, lineHeight: 21, color: palette.textSecondary },
  meta: { fontSize: 13, lineHeight: 19, color: palette.textSecondary },
  number: { fontVariant: ['tabular-nums'], letterSpacing: -0.3, color: palette.text },
  balance: { fontVariant: ['tabular-nums'], fontSize: 39, letterSpacing: -1.3, fontWeight: '500', color: palette.text },
});

const edge = { borderWidth: 1, borderColor: palette.border, borderBottomColor: liquid.reflection };
export const glass = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  content: { width: '100%', maxWidth: 800, alignSelf: 'center', padding: Spacing.three, paddingBottom: Spacing.six },
  card: { borderRadius: liquid.layers.row.radius },
  panel: { borderRadius: liquid.layers.trend.radius },
  hero: { borderRadius: liquid.layers.balance.radius },
  sheet: { ...edge, backgroundColor: palette.sheet, borderRadius: 28,
    boxShadow: `inset 3px 4px 10px rgba(0,0,0,0.10), inset -4px -5px 10px white, ${Shadows.elevated}`,
    ...(Platform.OS === 'web' ? { backdropFilter: 'blur(18px)' } : {}),
    backgroundImage: 'linear-gradient(145deg, rgba(255,255,255,0.6), transparent 60%, rgba(255,255,255,0.35))' },
  button: { minHeight: Spacing.six, alignItems: 'center', justifyContent: 'center',
    backgroundColor: palette.primary, borderRadius: Radius.full, paddingVertical: 10, paddingHorizontal: 16 },
  choice: { minHeight: 48, maxWidth: '100%', borderRadius: liquid.layers.choice.radius,
    paddingHorizontal: 14, paddingVertical: 9, justifyContent: 'center', alignItems: 'center' },
  secondary: { ...edge, backgroundColor: liquid.selection, boxShadow: Shadows.card },
  destructive: { backgroundColor: palette.dangerMuted, borderColor: palette.danger, borderWidth: 1 },
  input: { fontSize: 16, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, minHeight: 48,
    backgroundColor: palette.input, borderWidth: 1, borderColor: palette.rim, color: palette.text },
  track: { height: 8, borderRadius: Radius.full, backgroundColor: palette.surfaceMuted, overflow: 'hidden' },
});
