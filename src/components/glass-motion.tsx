import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { Pressable, View, type LayoutChangeEvent, type LayoutRectangle, type PressableProps, type ViewProps } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Lens } from './liquid';

type Target = { id: string; box: LayoutRectangle };
type Select = Dispatch<SetStateAction<Target | null>>;
const Choices = createContext<Select | null>(null);
const Dock = createContext<Select | null>(null);
const Selection = createContext<Target | null>(null);

export function GlassMotion({ children, dock }: { children: ReactNode; dock?: boolean }) {
  const [target, select] = useState<Target | null>(null);
  const Group = dock ? Dock : Choices;
  return (
    <Group.Provider value={select}>
      <Selection.Provider value={target}>{children}</Selection.Provider>
    </Group.Provider>
  );
}

// Measure the stationary hit targets, never the moving lens.
export function useGlassSlot(active: boolean, dock = false) {
  const select = useContext(dock ? Dock : Choices);
  const id = useId();
  const [box, measure] = useState<LayoutRectangle>();
  useLayoutEffect(() => {
    if (!active || !select || !box) return;
    select({ id, box });
    return () => select(current => current?.id === id ? null : current);
  }, [active, box, id, select]);
  return select ? (event: LayoutChangeEvent) => {
    const { x, y, width, height } = event.nativeEvent.layout;
    if (!width || !height) return;
    measure(old => old && old.x === x && old.y === y && old.width === width && old.height === height
      ? old : { x, y, width, height });
  } : undefined;
}

function MovingLens({ target, layer }: { target: Target; layer: 'segment' | 'tab' }) {
  const position = useSharedValue(target.box);
  const previous = useRef(target.id);
  useLayoutEffect(() => {
    // Snap on initial layout and reflow. Only a selection change should travel.
    position.value = previous.current === target.id ? target.box : withTiming(target.box, {
      duration: 500, easing: Easing.bezier(0.28, 0.42, 0.22, 1), reduceMotion: ReduceMotion.System,
    });
    previous.current = target.id;
  }, [position, target]);
  const style = useAnimatedStyle(() => ({
    width: position.value.width,
    height: position.value.height,
    transform: [{ translateX: position.value.x }, { translateY: position.value.y }],
  }));
  return (
    <Animated.View pointerEvents="none" accessible={false} style={[{ position: 'absolute', left: 0, top: 0 }, style]}>
      <Lens layer={layer} />
    </Animated.View>
  );
}

export function GlassIndicator({ layer = 'segment' }: { layer?: 'segment' | 'tab' }) {
  const target = useContext(Selection);
  return target && <MovingLens target={target} layer={layer} />;
}

export function GlassGroup({ children, track, ...props }: ViewProps & { track?: boolean }) {
  return (
    <GlassMotion>
      <View {...props}>
        {track && <Lens layer="track" />}
        <GlassIndicator />
        {children}
      </View>
    </GlassMotion>
  );
}

export function GlassSegment({ selected, ...props }: PressableProps & { selected: boolean }) {
  const onLayout = useGlassSlot(selected);
  return <Pressable {...props} accessibilityState={{ selected }} onLayout={onLayout} />;
}
