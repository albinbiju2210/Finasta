import { useGlassSlot } from './glass-motion';
import { useState } from 'react';
import { Platform, Pressable, Text, TextInput, View, type TextInputProps, type ViewProps } from 'react-native';
import { glass, liquid, palette, type as typography } from '@/constants/theme';
import { SafeAreaView, type SafeAreaViewProps } from 'react-native-safe-area-context';
import { Lens, LiquidScene } from './liquid';

export function GlassScreen({ children, tab, cacheGlass, style, ...props }: SafeAreaViewProps & { tab?: boolean; cacheGlass?: boolean }) {
  return (
    <SafeAreaView {...props} style={[glass.screen, style]}>
      <LiquidScene cacheGlass={cacheGlass}>
        {tab && Platform.OS === 'web' ? (
          <View style={{ flex: 1, minHeight: 0, marginBottom: liquid.dockHeight + liquid.dockInset + 6 }}>
            {children}
          </View>
        ) : children}
      </LiquidScene>
    </SafeAreaView>
  );
}

export function GlassCard({ style, children, ...props }: ViewProps) {
  return (
    <View {...props} style={[glass.panel, { padding: 16, gap: 10 }, style]}>
      <Lens layer="trend" />
      {children}
    </View>
  );
}

export function FinancialSummaryCard({ style, children, ...props }: ViewProps) {
  return (
    <View {...props} style={[glass.hero, { padding: 22, gap: 12 }, style]}>
      <Lens layer="balance" />
      {children}
    </View>
  );
}

export function GlassInput({ style, onFocus, onBlur, ...props }: TextInputProps) {
  const [focused, setFocused] = useState(false);
  return <TextInput placeholderTextColor={palette.muted} selectionColor={Platform.OS === 'web' ? undefined : palette.rim}
    keyboardAppearance="light" {...props}
    onFocus={event => { setFocused(true); onFocus?.(event); }}
    onBlur={event => { setFocused(false); onBlur?.(event); }}
    accessibilityLabel={props.accessibilityLabel ?? props.placeholder}
    style={[glass.input, style, focused && { borderColor: palette.primary }]} />;
}

export function GlassChoice({ label, selected, onPress, disabled, radio, capitalize, style }: {
  label: string; selected: boolean; onPress: () => void; disabled?: boolean;
  radio?: boolean; capitalize?: boolean; style?: ViewProps['style'];
}) {
  const onLayout = useGlassSlot(selected);
  return (
    <Pressable onLayout={onLayout} accessibilityRole={radio ? 'radio' : 'button'} disabled={disabled}
      accessibilityLabel={label} accessibilityState={radio ? { checked: selected, disabled } : { selected, disabled }}
      onPress={onPress} style={({ pressed }) => [glass.choice, style, (pressed || disabled) && { opacity: 0.65 }]}>
      {(!onLayout || !selected) && <Lens layer={selected ? 'segment' : 'choice'} />}
      {onLayout && selected && <Text style={{ position: 'absolute', left: 3, fontSize: 11, color: palette.text }}>✓</Text>}
      <Text style={{ color: selected ? palette.text : palette.textSecondary, fontSize: 14,
        fontWeight: onLayout ? '600' : selected ? '700' : '500', textTransform: capitalize ? 'capitalize' : 'none' }}>
        {!onLayout && selected ? '✓ ' : ''}{label}
      </Text>
    </Pressable>
  );
}

export function GlassButton({ label, onPress, light, disabled, destructive }: {
  label: string; onPress: () => void; light?: boolean; disabled?: boolean; destructive?: boolean;
}) {
  const color = destructive ? palette.danger : light ? palette.soft : palette.primaryForeground;
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [glass.button, { maxWidth: '100%' }, light && { backgroundColor: 'transparent' }, destructive && glass.destructive,
        (pressed || disabled) && { opacity: 0.7 }]}>
      {light && !destructive && <Lens layer="control" />}
      <Text style={[typography.body, { color, fontWeight: '600', textAlign: 'center' }]}>{label}</Text>
    </Pressable>
  );
}
