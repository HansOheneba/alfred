import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SymbolView } from '@/components/symbol';
import { Corners, Spacing } from '@/constants/theme';
import { filterChips, NO_FILTERS, type ActivityFilters } from '@/lib/activity-view';
import { usePalette } from '@/lib/use-palette';

export function FilterChips({ filters, onChange }: { filters: ActivityFilters; onChange: (filters: ActivityFilters) => void }) {
  const palette = usePalette();
  const chips = filterChips(filters);
  if (!chips.length) return null;
  return (
    <View style={styles.row}>
      <View style={styles.chips}>
        {chips.map((chip) => (
          <Pressable
            key={chip.key}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${chip.label}`}
            hitSlop={4}
            onPress={() => onChange(chip.without)}
            style={({ pressed }) => [styles.chip, { backgroundColor: palette.accentSoft }, pressed && styles.pressed]}>
            <Text numberOfLines={1} style={[styles.text, { color: palette.accent }]}>
              {chip.label}
            </Text>
            <SymbolView name="xmark" size={11} weight="medium" tintColor={palette.accent} />
          </Pressable>
        ))}
      </View>
      {chips.length > 1 ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear filters" hitSlop={12} onPress={() => onChange(NO_FILTERS)} style={({ pressed }) => [styles.clear, pressed && styles.pressed]}>
          <Text style={[styles.text, { color: palette.accent }]}>Clear</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: Spacing.two, paddingBottom: 18 },
  chips: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 36, maxWidth: '100%', borderRadius: Corners.pill, paddingLeft: 12, paddingRight: 11 },
  text: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  clear: { height: 36, justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
