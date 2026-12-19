import { BlurTargetView, BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { createContext, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { liquid, type LiquidLayer } from '@/constants/theme';

type Target = RefObject<ComponentRef<typeof View> | null>;
const Backdrop = createContext<Target | undefined>(undefined);

const CacheGlass = createContext(false);

export function LiquidScene({ children, cacheGlass = false }: { children: ReactNode; cacheGlass?: boolean }) {
  const { height, width } = useWindowDimensions();
  const target = useRef<ComponentRef<typeof View>>(null);
  const local = cacheGlass && Platform.OS === 'android' && Number(Platform.Version) >= 31;
  const Canvas = local ? View : BlurTargetView;
  return <Backdrop.Provider value={target}>
    <Canvas renderToHardwareTextureAndroid={Platform.OS === 'android'} ref={target} pointerEvents="none" style={styles.sky}>
      <Text accessible={false} importantForAccessibility="no" allowFontScaling={false} style={styles.grid}>
        {('.'.repeat(Math.ceil(width / 17)) + '\n').repeat(Math.ceil(height / 17))}
      </Text>
    </Canvas>
    <CacheGlass.Provider value={local}>{children}</CacheGlass.Provider>
  </Backdrop.Provider>;
}

export function Lens({ layer = 'control' }: { layer?: LiquidLayer }) {
  const target = useContext(Backdrop);
  const cache = useContext(CacheGlass);
  const [fits, setFits] = useState(false);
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
    ? layer === 'segment' ? 'rgba(255,255,255,0.97)' : cache ? 'rgba(237,237,239,0.90)' : 'rgba(255,255,255,0.90)'
    : canBlur ? tint : layer === 'segment' ? liquid.reflection : liquid.fallback;
  const lens = <View pointerEvents="none" style={cache ? [shape, styles.inset] : shape}>
    {cache && <View style={styles.sample}>
      <Text accessible={false} importantForAccessibility="no" allowFontScaling={false}
        style={[styles.grid, styles.sampleDots, { filter: [{ blur }] }]}>{dots}</Text>
    </View>}
    {!cache && canBlur && <BlurView style={StyleSheet.absoluteFill} tint="light" intensity={blur * 5}
      blurTarget={target} blurMethod="dimezisBlurViewSdk31Plus" />}
    {/* Avoid a second hardware layer inside a cached lens. */}
    <View renderToHardwareTextureAndroid={!cache && Platform.OS === 'android' && (layer === 'row' || layer === 'choice' || layer === 'control')}
      style={[styles.film, layer === 'segment' && styles.segment, { borderRadius: radius, backgroundColor: surface }]} />
  </View>;
  if (!cache) return lens;
  // Only the static dot field is behind this lens. Keep live content and
  // interaction outside its texture. Include the shadow in the layer bounds.
  return <View pointerEvents="none" style={styles.extent} renderToHardwareTextureAndroid={fits}
    onLayout={({ nativeEvent: { layout } }) => setFits(layout.height <= 480 && layout.width <= 640)}>
    {lens}
  </View>;
}

// The only Android backdrop in these scenes is a repeating 17 dp grid.
// Sample the same pattern locally so scrolling does not invalidate a
// screen-sized blur target. RenderEffect blurs the sample under the film.
const dots = ('.'.repeat(42) + '\n').repeat(32);
const styles = StyleSheet.create({
  sample: { ...StyleSheet.absoluteFill, backgroundColor: liquid.base },
  sampleDots: { left: -10, top: -10, right: -10, bottom: -10, width: 'auto' },
  extent: { position: 'absolute', top: -20, bottom: -20, left: -20, right: -20 },
  inset: { top: 20, bottom: 20, left: 20, right: 20 },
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
