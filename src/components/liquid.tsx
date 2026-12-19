import { BlurTargetView, BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { createContext, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { liquid, type LiquidLayer } from '@/constants/theme';

type Target = RefObject<ComponentRef<typeof View> | null>;
const Backdrop = createContext<Target | undefined>(undefined);

export function LiquidScene({ children }: { children: ReactNode }) {
  const { height, width } = useWindowDimensions();
  const target = useRef<ComponentRef<typeof View>>(null);
  return <Backdrop.Provider value={target}>
    <BlurTargetView renderToHardwareTextureAndroid={Platform.OS === 'android'} ref={target} pointerEvents="none" style={styles.sky}>
      <Text accessible={false} importantForAccessibility="no" allowFontScaling={false} style={styles.grid}>
        {('.'.repeat(Math.ceil(width / 17)) + '\n').repeat(Math.ceil(height / 17))}
      </Text>
    </BlurTargetView>
    {children}
  </Backdrop.Provider>;
}

export function Lens({ layer = 'control' }: { layer?: LiquidLayer }) {
  const target = useContext(Backdrop);
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    AccessibilityInfo.isReduceTransparencyEnabled().then(setReduced);
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduced);
    return () => sub.remove();
  }, []);
  const { radius, tint, blur } = liquid.layers[layer];
  const shape = [StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' as const, boxShadow: layer === 'choice' ? '0px 2px 4px rgba(22,23,26,0.07)' : liquid.shadow }];
  if (!reduced && Platform.OS === 'ios' && isLiquidGlassAvailable()) {
    return <GlassView pointerEvents="none" style={shape} glassEffectStyle="regular"
      colorScheme="light" tintColor={layer === 'segment' ? liquid.selection : liquid.tint} />;
  }
  const canBlur = !reduced && (Platform.OS === 'ios' ||
    (Platform.OS === 'android' && Number(Platform.Version) >= 31 && !!target));
  // Android's blur can return a much darker sample than the light dot field.
  // Composite a diffuse white film over that sample before the highlights.
  const surface = Platform.OS === 'android' && canBlur
    ? layer === 'segment' ? 'rgba(255,255,255,0.97)' : 'rgba(255,255,255,0.90)'
    : canBlur ? tint : layer === 'segment' ? liquid.reflection : liquid.fallback;
  return <View pointerEvents="none" style={shape}>
    {canBlur && <BlurView style={StyleSheet.absoluteFill} tint="light" intensity={blur * 5}
      blurTarget={target} blurMethod="dimezisBlurViewSdk31Plus" />}
    {/* Cache only fixed decorative pixels. Keep the backdrop sample and controls live. */}
    <View renderToHardwareTextureAndroid={Platform.OS === 'android' && (layer === 'row' || layer === 'choice' || layer === 'control')}
      style={[styles.film, layer === 'segment' && styles.segment, { borderRadius: radius, backgroundColor: surface }]} />
  </View>;
}

const styles = StyleSheet.create({
  sky: { ...StyleSheet.absoluteFill, overflow: 'hidden', backgroundColor: liquid.base },
  grid: { position: 'absolute', width: '110%', left: 7, fontSize: 8, lineHeight: 17,
    letterSpacing: 12, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', color: '#98989a' },
  segment: { borderTopColor: liquid.reflection },
  film: { ...StyleSheet.absoluteFill, borderWidth: 1, borderColor: liquid.keyline,
    borderBottomColor: liquid.reflection, borderRightColor: liquid.reflection,
    // Keep Android gradient stops in the same RGB space. Transparent black
    // can darken the white film when native gradients interpolate the stops.
    backgroundImage: Platform.OS === 'android'
      ? 'linear-gradient(148deg, rgba(255,255,255,0.44), rgba(255,255,255,0.04) 58%, rgba(255,255,255,0.24))'
      : 'linear-gradient(148deg, rgba(255,255,255,0.44), transparent 58%, rgba(255,255,255,0.24))',
    boxShadow: 'inset 3px 5px 10px rgba(0,0,0,0.12), inset -3px -4px 9px rgba(255,255,255,0.85)' },
});
