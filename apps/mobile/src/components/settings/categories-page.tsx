import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Chips, Problem } from '@/components/money/form';
import { CategoryTile } from '@/components/money/payment-row';
import { Sheet } from '@/components/money/sheet';
import { Segments } from '@/components/settings/segments';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import { builtInCategories, fallbackCategory, KIND_LABEL, mergeTargets, type CustomCategory, type Kind } from '@/lib/categories';
import { categoryLook } from '@/lib/category-look';
import { useCustomCategories } from '@/lib/custom-categories';
import { useOverviewChanged } from '@/lib/overview';
import { usePalette } from '@/lib/use-palette';
import { useEdit, write } from '@/lib/write';

const KINDS: readonly { value: Kind; label: string }[] = [
  { value: 'expense', label: KIND_LABEL.expense },
  { value: 'income', label: KIND_LABEL.income },
];

export function CategoriesPage({ open, onClose }: { open: boolean; onClose: () => void }) {
  const palette = usePalette();
  const changed = useOverviewChanged();
  const { load, custom, reload } = useCustomCategories({ later: true });
  const { edit, run, reset } = useEdit();
  const [kind, setKind] = useState<Kind>('expense');
  const [removing, setRemoving] = useState<{ category: CustomCategory; moveTo: string } | null>(null);
  useEffect(() => {
    if (open) reload();
  }, [open, reload]);
  const busy = edit.status === 'saving';
  const mine = custom.filter((item) => item.type === kind);

  const add = () =>
    Alert.prompt(kind === 'expense' ? 'New spending category' : 'New money in category', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Add',
        onPress: async (typed?: string) => {
          const name = (typed ?? '').trim();
          if (name && (await run(() => write('/api/categories', 'POST', { name, type: kind }, 'Couldn’t add it')))) reload();
        },
      },
    ]);
  const remove = async ({ category, moveTo }: { category: CustomCategory; moveTo: string }) => {
    if (!(await run(() => write('/api/categories', 'DELETE', { categoryId: category.categoryId, moveTo }, 'Couldn’t remove it')))) return;
    setRemoving(null);
    reload();
    void changed();
  };
  const back = () => {
    reset();
    setRemoving(null);
  };
  const problem = edit.status === 'failed' ? <Problem text={edit.text} /> : null;

  return (
    <Sheet
      open={open}
      title={removing ? `Remove ${removing.category.name}` : 'Categories'}
      leading={removing ? { title: 'Back', onPress: back, disabled: busy } : undefined}
      footer={removing ? <Button title="Remove category" kind="danger" busy={busy} onPress={() => void remove(removing)} /> : undefined}
      onClose={onClose}
      onDismissed={() => {
        back();
        setKind('expense');
      }}>
      {removing ? (
        <View style={styles.part}>
          <Heading title="Move its payments to" />
          <Chips items={mergeTargets(removing.category, custom)} picked={removing.moveTo} kind={removing.category.type} onPick={(moveTo) => setRemoving({ ...removing, moveTo })} />
          {problem}
        </View>
      ) : (
        <>
          <Segments label="Kind" choices={KINDS} value={kind} onPick={setKind} />
          <View style={styles.part}>
            <Heading title="Yours" />
            {load.status === 'error' ? <Problem text={load.text} /> : null}
            {load.status === 'loading' ? <ActivityIndicator color={palette.accent} accessibilityLabel="Loading" style={styles.loading} /> : null}
            <View style={styles.chips}>
              {mine.map((item) => (
                <CategoryChip
                  key={item.categoryId}
                  name={item.name}
                  kind={kind}
                  disabled={busy}
                  onRemove={() => {
                    reset();
                    setRemoving({ category: item, moveTo: fallbackCategory(item.type) });
                  }}
                />
              ))}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add a category"
                accessibilityState={{ busy }}
                disabled={busy}
                onPress={add}
                style={({ pressed }) => [styles.chip, styles.add, { backgroundColor: palette.accentSoft, opacity: pressed ? 0.6 : 1 }]}>
                <SymbolView name="plus" size={14} weight="semibold" tintColor={palette.accent} />
                <Text style={[styles.name, { color: palette.accent }]}>Add</Text>
              </Pressable>
            </View>
            {problem}
          </View>
          <View style={styles.part}>
            <Heading title="Alfred’s" />
            <View style={styles.chips}>
              {builtInCategories(kind).map((name) => (
                <CategoryChip key={name} name={name} kind={kind} />
              ))}
            </View>
          </View>
        </>
      )}
    </Sheet>
  );
}

function Heading({ title }: { title: string }) {
  const palette = usePalette();
  return (
    <Text accessibilityRole="header" style={[styles.heading, { color: palette.muted }]}>
      {title}
    </Text>
  );
}

function CategoryChip({ name, kind, disabled, onRemove }: { name: string; kind: Kind; disabled?: boolean; onRemove?: () => void }) {
  const palette = usePalette();
  return (
    <View style={[styles.chip, { backgroundColor: palette.surface2 }, onRemove && styles.removable]}>
      <CategoryTile look={categoryLook(name, kind)} size={30} />
      <Text numberOfLines={1} style={[styles.name, { color: palette.ink }]}>
        {name}
      </Text>
      {onRemove ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${name}`} disabled={disabled} hitSlop={{ top: 1, bottom: 1, right: 4 }} onPress={onRemove} style={({ pressed }) => [styles.remove, { opacity: pressed ? 0.5 : 1 }]}>
          <SymbolView name="xmark" size={11} weight="semibold" tintColor={palette.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  part: { gap: 10 },
  heading: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { maxWidth: '100%', minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 6, paddingRight: 14, borderRadius: Corners.pill },
  removable: { paddingRight: 0 },
  add: { paddingLeft: 14 },
  name: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  remove: { width: 36, height: 42, marginLeft: -8, alignItems: 'center', justifyContent: 'center' },
  loading: { alignSelf: 'flex-start', paddingVertical: 14 },
});
