import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/button';
import { BottomSheet } from '@/components/money/sheet';
import { Corners, Spacing } from '@/constants/theme';
import { filterCategories, filterWays, NO_FILTERS, SHOW_CHOICES, toggled, type ActivityFilters } from '@/lib/activity-view';
import { usePalette } from '@/lib/use-palette';

type Props = { open: boolean; filters: ActivityFilters; categories: readonly string[]; methods: readonly string[]; onApply: (filters: ActivityFilters) => void; onClose: () => void };

export function FilterSheet({ open, filters, onApply, onClose, ...choices }: Props) {
  const [draft, setDraft] = useState(filters);
  const [shown, setShown] = useState(open);
  if (shown !== open) {
    setShown(open);
    if (open) setDraft(filters);
  }
  return (
    <BottomSheet open={open} title="Filters" onClose={onClose} trailing={{ title: 'Clear', onPress: () => setDraft(NO_FILTERS) }}>
      <Choices {...choices} draft={draft} onChange={setDraft} />
      <View style={styles.apply}>
        <Button
          title="Apply"
          onPress={() => {
            onApply(draft);
            onClose();
          }}
        />
      </View>
    </BottomSheet>
  );
}

function Choices({ categories, methods, draft, onChange }: { categories: readonly string[]; methods: readonly string[]; draft: ActivityFilters; onChange: (draft: ActivityFilters) => void }) {
  const { height } = useWindowDimensions();
  const names = filterCategories([...categories, ...draft.categories.filter((item) => !categories.includes(item))]);
  const ways = filterWays([...methods, ...draft.paid]);
  return (
    <ScrollView style={[styles.scroll, { maxHeight: height * 0.55 }]} contentContainerStyle={styles.groups} alwaysBounceVertical={false} showsVerticalScrollIndicator={false}>
      <Group label="Show">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.across} contentContainerStyle={styles.acrossRow} accessibilityRole="radiogroup">
          {SHOW_CHOICES.map(([value, label]) => (
            <Choice key={value} label={label} on={draft.show === value} one onPress={() => onChange({ ...draft, show: value })} />
          ))}
        </ScrollView>
      </Group>
      {names.length ? (
        <Group label="Category">
          <View style={styles.wrap}>
            {names.map((item) => (
              <Choice key={item} label={item} on={draft.categories.includes(item)} onPress={() => onChange({ ...draft, categories: toggled(draft.categories, item) })} />
            ))}
          </View>
        </Group>
      ) : null}
      {ways.length ? (
        <Group label="Paid with">
          <View style={styles.wrap}>
            {ways.map((item) => (
              <Choice key={item} label={item} on={draft.paid.includes(item)} onPress={() => onChange({ ...draft, paid: toggled(draft.paid, item) })} />
            ))}
          </View>
        </Group>
      ) : null}
    </ScrollView>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={[styles.label, { color: palette.muted }]}>
        {label}
      </Text>
      {children}
    </View>
  );
}

function Choice({ label, on, one = false, onPress }: { label: string; on: boolean; one?: boolean; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole={one ? 'radio' : 'checkbox'}
      accessibilityState={{ checked: on }}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, { backgroundColor: on ? palette.accent : palette.surface2 }, pressed && styles.pressed]}>
      <Text numberOfLines={1} style={[styles.choiceText, { color: on ? palette.accentInk : palette.ink }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scroll: { marginHorizontal: -22 },
  groups: { gap: 20, paddingHorizontal: 22 },
  group: { gap: Spacing.two },
  label: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
  across: { marginHorizontal: -22 },
  acrossRow: { gap: Spacing.two, paddingHorizontal: 22 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  choice: { height: 40, maxWidth: '100%', borderRadius: Corners.pill, paddingHorizontal: 14, justifyContent: 'center' },
  choiceText: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  pressed: { opacity: 0.7 },
  apply: { paddingTop: 12 },
});
