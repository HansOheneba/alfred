import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Spacing } from '@/constants/theme';
import { usePalette } from '@/lib/use-palette';

const ROW = 44;
const NAV = 62;

/** Where the floating title row and nav sit, and the room a page's content leaves for them. */
export function usePageSpace() {
  const insets = useSafeAreaInsets();
  const row = insets.top + 2;
  const nav = Math.max(insets.bottom - 12, 12);
  return { row, nav, top: row + ROW + 16, bottom: nav + NAV + 20, aboveNav: nav + NAV + 14 };
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  const palette = usePalette();
  const { row } = usePageSpace();
  return (
    <View pointerEvents="box-none" style={styles.header}>
      <View
        pointerEvents="none"
        style={[styles.fade, { height: row + ROW + 20, backgroundImage: `linear-gradient(180deg, ${palette.bg} 0%, ${palette.bg} 76%, ${palette.pageClear} 100%)` }]}
      />
      <View pointerEvents="box-none" style={[styles.row, { marginTop: row }]}>
        <Text accessibilityRole="header" numberOfLines={1} style={[styles.title, { color: palette.ink }]}>
          {title}
        </Text>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1 },
  fade: { position: 'absolute', top: 0, left: 0, right: 0 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: ROW, paddingHorizontal: Spacing.three },
  title: { fontSize: 20, lineHeight: 24, fontWeight: '700' },
});
