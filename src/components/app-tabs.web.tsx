import { Lens } from './liquid';
import { liquid } from '@/constants/theme';
import { TabList, Tabs, TabSlot, TabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { primaryTabs } from './navigation-items';

export default function AppTabs() {
  return (
    <Tabs>
      <TabSlot style={styles.content} />
      <TabList style={styles.dock}>
        <Lens layer="dock" />
        {primaryTabs.map(tab => (
          <TabTrigger key={tab.name} name={tab.name} href={tab.href} asChild>
            <TabButton item={tab} />
          </TabTrigger>
        ))}
      </TabList>
    </Tabs>
  );
}

type ButtonProps = TabTriggerSlotProps & { item: typeof primaryTabs[number] };

function TabButton({ item, isFocused, ref: _tabRef, ...props }: ButtonProps) {
  return (
    <Pressable
      {...props}
      accessibilityLabel={item.label}
      aria-current={isFocused ? 'page' : undefined}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
      <Lens layer="tab" />
      <View style={styles.icon}>
        <SymbolView name={{ web: item.icon }} size={21} tintColor={isFocused ? liquid.type : liquid.label} />
      </View>
      <Text style={[styles.label, isFocused && styles.currentLabel]}>{item.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, minHeight: 0 },
  dock: {
    position: 'absolute', bottom: liquid.dockInset, height: liquid.dockHeight, width: '95%', maxWidth: 540, alignSelf: 'center',
    flexDirection: 'row', padding: 5,
  },
  currentLabel: { color: liquid.type, fontWeight: '700' },
  button: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 50 },
  pressed: { opacity: 0.7 },
  icon: { width: 48, height: 30, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
  label: { fontSize: 11, color: liquid.label, paddingBottom: 4, fontWeight: '500' },
});
