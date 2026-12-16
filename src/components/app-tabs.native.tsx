import { Platform } from 'react-native';
import { liquid } from '@/constants/theme';
import { NativeTabs } from 'expo-router/native-tabs';

import { primaryTabs } from './navigation-items';

export default function AppTabs() {
  const normal = liquid.label;
  const selected = liquid.type;
  return (
    <NativeTabs
      backgroundColor={Platform.OS === 'ios' ? liquid.tint : liquid.fallback}
      blurEffect="systemThinMaterialLight"
      shadowColor={liquid.keyline}
      rippleColor={liquid.selection}
      tintColor={selected}
      indicatorColor={liquid.keyline}
      iconColor={{ default: normal, selected }}
      labelStyle={{ default: { color: normal }, selected: { color: selected } }}>
      {primaryTabs.map(({ name, label, icon, sf }) => (
        <NativeTabs.Trigger key={name} name={name}>
          <NativeTabs.Trigger.Label>{label}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={sf} md={icon} />
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
