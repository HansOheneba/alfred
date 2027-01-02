import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SymbolView } from '@/components/symbol';
import { Corners, Spacing } from '@/constants/theme';
import { activityTitle, ADD_CATEGORY, isPending, rowTime } from '@/lib/activity-view';
import { categoryLook, UNKNOWN_LOOK, type CategoryLook } from '@/lib/category-look';
import { listAmount, rowAmount, type ActivityRow } from '@/lib/overview-view';
import { usePalette, useTones } from '@/lib/use-palette';

export function CategoryTile({ look, size = 40 }: { look: CategoryLook; size?: number }) {
  const tone = useTones()[look.tone];
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: size / 2, backgroundColor: tone.bg }]}>
      <SymbolView name={look.icon} size={size * 0.5} tintColor={tone.fg} />
    </View>
  );
}

/** `plain` drops the side padding, for a list that isn't in a card. `onAddCategory` shows the Add category tag. */
export function PaymentRow({ row, subtitle, onPress, plain = false, onAddCategory }: {
  row: ActivityRow;
  subtitle: string;
  onPress?: () => void;
  plain?: boolean;
  onAddCategory?: () => void;
}) {
  const palette = usePalette();
  const amount = rowAmount(row);
  const title = activityTitle(row);
  const time = rowTime(row);
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${title}, ${subtitle}, ${[amount.text, time].filter(Boolean).join(', ')}${onAddCategory ? ', no category yet' : ''}`}
      accessibilityActions={onAddCategory ? [{ name: 'category', label: ADD_CATEGORY }] : undefined}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'category') onAddCategory?.();
      }}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.payment, plain && styles.plain, pressed && (plain ? styles.pressed : { backgroundColor: palette.surface2 })]}>
      <CategoryTile look={isPending(row) ? UNKNOWN_LOOK : categoryLook(row.category, row.type)} />
      <View style={styles.what}>
        <Text numberOfLines={1} style={[styles.title, { color: palette.ink }]}>
          {title}
        </Text>
        <View style={styles.detail}>
          <Text numberOfLines={1} style={[styles.sub, { color: palette.muted }]}>
            {subtitle}
          </Text>
          {onAddCategory ? (
            <Pressable
              accessibilityRole="button"
              hitSlop={{ top: 12, bottom: 14, left: 8, right: 24 }}
              onPress={onAddCategory}
              style={({ pressed }) => [styles.tag, { backgroundColor: palette.accentSoft }, pressed && styles.pressed]}>
              <Text style={[styles.tagText, { color: palette.accent }]}>{ADD_CATEGORY}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      <View style={styles.amount}>
        <Text style={[styles.amountText, amount.tone === 'in' && styles.amountIn, { color: amount.tone === 'in' ? palette.income : amount.tone === 'out' ? palette.outgoing : palette.muted }]}>{listAmount(row)}</Text>
        {time ? <Text style={[styles.time, { color: palette.muted }]}>{time}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center' },
  payment: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingHorizontal: Spacing.three, paddingVertical: 8 },
  plain: { paddingHorizontal: 0 },
  pressed: { opacity: 0.6 },
  what: { flex: 1 },
  title: { fontSize: 17, lineHeight: 22 },
  detail: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sub: { flexShrink: 1, fontSize: 14, lineHeight: 19 },
  tag: { borderRadius: Corners.pill, paddingHorizontal: 8, paddingVertical: 1 },
  tagText: { fontSize: 12, lineHeight: 18, fontWeight: '500' },
  amount: { alignItems: 'flex-end' },
  amountText: { fontSize: 16, lineHeight: 22, fontVariant: ['tabular-nums'] },
  amountIn: { fontWeight: '500' },
  time: { fontSize: 13, lineHeight: 19, fontVariant: ['tabular-nums'] },
});
