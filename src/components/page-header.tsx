import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

// Desktop scrollbars consume horizontal space on long pages. Match Home's
// overlay-free web gutter while keeping the platform indicator on native.
export const pageScrollProps = { showsVerticalScrollIndicator: Platform.OS !== 'web' };

// Modals sit outside the screen's SafeAreaView.
export function sheetInsets(insets: { top: number; bottom: number; left: number; right: number }) {
  return {
    paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12,
    paddingLeft: insets.left + 12, paddingRight: insets.right + 12,
  };
}

type HeaderProps = {
  leading: ReactNode;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
};

// The parent owns safe areas and page gutters. Intrinsic widths let a long
// title or enlarged text move the actions onto a second, end-aligned line.
export function PageHeader({ leading, children, style }: HeaderProps) {
  return (
    <View testID="page-header" style={[styles.header, style]}>
      <View testID="header-leading" style={styles.leading}>{leading}</View>
      {!!children && (
        <View testID="header-actions" style={styles.actions}>
          {children}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap',
    alignItems: 'center', gap: 12,
  },
  leading: { minWidth: 0, maxWidth: '100%', flexShrink: 1, alignItems: 'flex-start' },
  actions: {
    marginStart: 'auto', maxWidth: '100%', minWidth: 0,
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center',
    justifyContent: 'flex-end', gap: 8,
  },
});
