import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Glass } from '@/components/glass';
import { SymbolView } from '@/components/symbol';
import { Spacing } from '@/constants/theme';
import { monthName, shortMonthName } from '@/lib/overview-view';
import { usePalette } from '@/lib/use-palette';

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const palette = usePalette();
  return <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.line }, style]}>{children}</View>;
}

export function SectionHead({ title, note, action }: { title: string; note?: string; action?: { title: string; onPress: () => void } }) {
  const palette = usePalette();
  return (
    <View style={styles.sectionHead}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: palette.ink }]}>
        {title}
      </Text>
      {note ? <Text style={[styles.note, { color: palette.muted }]}>{note}</Text> : null}
      {action ? (
        <Pressable accessibilityRole="button" hitSlop={10} onPress={action.onPress} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
          <Text style={[styles.headAction, { color: palette.accent }]}>{action.title}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function RowLine({ inset = 68 }: { inset?: number }) {
  const palette = usePalette();
  return <View style={[styles.line, { marginLeft: inset, backgroundColor: palette.line }]} />;
}

export function MonthSwitcher({ month, first, last, onChange }: { month: string; first: string; last: string; onChange: (by: -1 | 1) => void }) {
  const palette = usePalette();
  const arrow = (by: -1 | 1) => {
    const disabled = by < 0 ? month <= first : month >= last;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={by < 0 ? 'Previous month' : 'Next month'}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => onChange(by)}
        style={({ pressed }) => [styles.arrow, { opacity: disabled ? 0.3 : pressed ? 0.6 : 1 }]}>
        <SymbolView name={by < 0 ? 'chevron.left' : 'chevron.right'} size={13} weight="semibold" tintColor={palette.ink} />
      </Pressable>
    );
  };
  return (
    <Glass interactive style={styles.switcher}>
      {arrow(-1)}
      <Text accessibilityLabel={monthName(month)} style={[styles.month, { color: palette.ink }]}>{shortMonthName(month)}</Text>
      {arrow(1)}
    </Glass>
  );
}

export function EmptyCard({ icon, title, text, children }: { icon: 'chart.bar' | 'chart.pie' | 'list.bullet.rectangle' | 'magnifyingglass'; title: string; text?: string; children?: ReactNode }) {
  const palette = usePalette();
  return (
    <Card style={styles.empty}>
      <View style={[styles.emptyTile, { backgroundColor: palette.accentSoft }]}>
        <SymbolView name={icon} size={22} tintColor={palette.accent} />
      </View>
      <Text style={[styles.emptyTitle, { color: palette.ink }]}>{title}</Text>
      {text ? <Text style={[styles.emptyText, { color: palette.muted }]}>{text}</Text> : null}
      {children}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: Spacing.two },
  sectionTitle: { fontSize: 20, fontWeight: '600' },
  note: { fontSize: 14 },
  headAction: { fontSize: 16, fontWeight: '500' },
  line: { height: StyleSheet.hairlineWidth },
  switcher: { flexDirection: 'row', alignItems: 'center', height: 44, borderRadius: 14 },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  month: { minWidth: 76, fontSize: 16, fontWeight: '600', textAlign: 'center' },
  empty: { alignItems: 'center', padding: Spacing.four, gap: Spacing.two },
  emptyTile: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.one },
  emptyTitle: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  emptyText: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
});
