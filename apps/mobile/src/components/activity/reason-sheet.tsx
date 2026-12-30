import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { askNewCategory } from '@/components/activity/new-category';
import { saveReason } from '@/components/activity/use-reason';
import { Problem } from '@/components/money/form';
import { CategoryTile } from '@/components/money/payment-row';
import { BottomSheet } from '@/components/money/sheet';
import { Corners } from '@/constants/theme';
import { activityTitle, BETWEEN_ACCOUNTS, needsCategory, reasonList, whenText } from '@/lib/activity-view';
import type { CustomCategory, Kind } from '@/lib/categories';
import { categoryLook, TRANSFER_LOOK, type CategoryLook } from '@/lib/category-look';
import { money } from '@/lib/money';
import type { ActivityRow } from '@/lib/overview-view';
import { isEditable } from '@/lib/payment-edit';
import { usePalette } from '@/lib/use-palette';
import { useEdit } from '@/lib/write';

type Props = {
  row: ActivityRow | null;
  open: boolean;
  /** For a transfer, which way the money went. */
  kind: Kind;
  /** Whether the payment came from a bank text, so it can also be a move between their own accounts. */
  fromText: boolean;
  custom: readonly CustomCategory[];
  today: string;
  onSaved: (row: ActivityRow, choice: string) => void;
  onClose: () => void;
  onDismissed?: () => void;
};

export function ReasonSheet({ row, open, onSaved, onClose, onDismissed, ...rest }: Props) {
  const { edit, run, reset } = useEdit();
  const [saving, setSaving] = useState<string | null>(null);
  const busy = edit.status === 'saving';

  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };
  const choose = async (choice: string) => {
    if (!row || busy) return;
    if (choice === currentOf(row)) return close();
    setSaving(choice);
    const saved = await run(() => saveReason(row, choice, rest.fromText));
    setSaving(null);
    if (saved) onSaved(row, choice);
  };

  return (
    <BottomSheet open={open} title="What was it for?" onClose={close} onDismissed={onDismissed} trailing={{ title: 'Cancel', onPress: close, disabled: busy }}>
      {row ? <Choices key={row.id} row={row} saving={saving} onChoose={(choice) => void choose(choice)} {...rest} /> : null}
      {edit.status === 'failed' ? <Problem text={edit.text} /> : null}
    </BottomSheet>
  );
}

const currentOf = (row: ActivityRow) => (row.type === 'transfer' ? BETWEEN_ACCOUNTS : needsCategory(row) ? null : row.category);

function Choices({ row, kind, fromText, custom, today, saving, onChoose }: Omit<Props, 'row' | 'open' | 'onSaved' | 'onClose' | 'onDismissed'> & { row: ActivityRow; saving: string | null; onChoose: (choice: string) => void }) {
  const palette = usePalette();
  const { height } = useWindowDimensions();
  const [all, setAll] = useState(false);
  const current = currentOf(row);
  const { first, more } = reasonList(kind, custom, current);
  const own = isEditable(row);
  const shown = all ? [...first, ...more] : first;
  const choice = (label: string, look: CategoryLook, onPress: () => void, wide = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected: label === current, busy: label === saving, disabled: saving !== null }}
      disabled={saving !== null}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, wide && styles.wide, label === current && { backgroundColor: palette.accentSoft }, pressed && { backgroundColor: palette.surface2 }]}>
      {label === saving ? (
        <View style={styles.spinner}>
          <ActivityIndicator color={palette.accent} />
        </View>
      ) : (
        <CategoryTile look={look} />
      )}
      <Text numberOfLines={1} style={[styles.label, { color: palette.ink }]}>
        {label}
      </Text>
    </Pressable>
  );

  return (
    <>
      <Text numberOfLines={1} style={[styles.what, { color: palette.muted }]}>
        {`${activityTitle(row)} · ${money(row.minor, row.currency)} · ${whenText(row, today)}`}
      </Text>
      <ScrollView style={[styles.scroll, { maxHeight: height * 0.55 }]} contentContainerStyle={styles.grid} alwaysBounceVertical={false}>
        {shown.map((item) => choice(item, categoryLook(item, kind), () => onChoose(item)))}
        {fromText ? choice(BETWEEN_ACCOUNTS, TRANSFER_LOOK, () => onChoose(BETWEEN_ACCOUNTS), true) : null}
        {own && !all && more.length ? choice('More', { tone: 'other', icon: 'square.grid.2x2' }, () => setAll(true), true) : null}
        {own && all ? choice('New category', { tone: 'other', icon: 'plus' }, () => askNewCategory(kind, [...first, ...more], onChoose), true) : null}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  what: { fontSize: 15, lineHeight: 20, marginTop: -8 },
  scroll: { marginHorizontal: -8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 2 },
  choice: { width: '50%', height: 56, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: Corners.pill, paddingLeft: 8, paddingRight: 10 },
  wide: { width: '100%' },
  spinner: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  label: { flexShrink: 1, fontSize: 16, lineHeight: 22 },
});
