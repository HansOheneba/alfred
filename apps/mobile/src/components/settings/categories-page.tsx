import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Problem } from '@/components/money/form';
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
        <View accessibilityRole="radiogroup">
          <Heading title="Move its payments to" />
          {mergeTargets(removing.category, custom).map((name) => (
            <Row
              key={name}
              name={name}
              kind={removing.category.type}
              own={custom.some((item) => item.name === name)}
              picked={removing.moveTo === name}
              onPress={() => setRemoving({ ...removing, moveTo: name })}
            />
          ))}
          {problem}
        </View>
      ) : (
        <>
          <Segments label="Kind" choices={KINDS} value={kind} onPick={setKind} />
          <View style={styles.close}>
            <Heading title="Yours" />
            {load.status === 'error' ? <Problem text={load.text} /> : null}
            {load.status === 'loading' ? <ActivityIndicator color={palette.accent} accessibilityLabel="Loading" style={styles.loading} /> : null}
            {mine.map((item) => (
              <Row key={item.categoryId} name={item.name} kind={kind} own>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${item.name}`}
                  disabled={busy}
                  onPress={() => {
                    reset();
                    setRemoving({ category: item, moveTo: fallbackCategory(item.type) });
                  }}
                  style={({ pressed }) => [styles.trash, { opacity: pressed ? 0.5 : 1 }]}>
                  <SymbolView name="trash" size={18} tintColor={palette.muted} />
                </Pressable>
              </Row>
            ))}
            <Pressable accessibilityRole="button" accessibilityState={{ busy }} disabled={busy} onPress={add} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
              <View style={[styles.add, { borderColor: palette.accent }]}>
                <SymbolView name="plus" size={16} weight="medium" tintColor={palette.accent} />
              </View>
              <Text style={[styles.name, { color: palette.accent }]}>Add a category</Text>
            </Pressable>
            {problem}
          </View>
          <View>
            <Heading title="Built in" />
            {builtInCategories(kind).map((name) => (
              <Row key={name} name={name} kind={kind} />
            ))}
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

function Row({ name, kind, own = false, picked, onPress, children }: { name: string; kind: Kind; own?: boolean; picked?: boolean; onPress?: () => void; children?: ReactNode }) {
  const palette = usePalette();
  const inside = (
    <>
      {own ? (
        <View style={[styles.own, { backgroundColor: palette.accentSoft }]}>
          <SymbolView name="tag" size={17} tintColor={palette.accent} />
        </View>
      ) : (
        <CategoryTile look={categoryLook(name, kind)} size={36} />
      )}
      <Text style={[styles.name, { color: palette.ink }]}>{name}</Text>
      {picked ? <SymbolView name="checkmark" size={17} weight="medium" tintColor={palette.accent} /> : children}
    </>
  );
  if (!onPress) return <View style={styles.row}>{inside}</View>;
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: picked }} onPress={onPress} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
      {inside}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  close: { marginTop: -6 },
  heading: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 54 },
  own: { width: 36, height: 36, borderRadius: Corners.pill, alignItems: 'center', justifyContent: 'center' },
  add: { width: 36, height: 36, borderRadius: Corners.pill, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  name: { flex: 1, fontSize: 17, lineHeight: 22 },
  trash: { width: 44, height: 44, marginRight: -11, alignItems: 'center', justifyContent: 'center' },
  loading: { alignSelf: 'flex-start', paddingVertical: 14 },
});
