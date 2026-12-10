import { SegmentedControl } from '@expo/ui/community/segmented-control';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { AmountInput, ChipButton, Chips, DateField, Field, Problem, TextField } from '@/components/money/form';
import { Card, CategoryTile } from '@/components/money/parts';
import { Sheet, type SheetAction, type SheetHandle } from '@/components/money/sheet';
import { Spacing } from '@/constants/theme';
import { categoryLook } from '@/lib/category-look';
import { matchingName, paymentCategories, type CustomCategory } from '@/lib/categories';
import { useCustomCategories } from '@/lib/custom-categories';
import { dayName } from '@/lib/money';
import { useOverviewChanged } from '@/lib/overview';
import { rowAmount, rowDetail, rowTitle, type ActivityRow, type LedgerRow, type Overview } from '@/lib/overview-view';
import { draftReady, editedRow, isEditable, paymentChanges, paymentStart, paymentWays, REMOVE_NOTE, removeQuestion, type PaymentDraft } from '@/lib/payment-edit';
import { usePalette } from '@/lib/use-palette';
import { useEdit, write } from '@/lib/write';

type Editing = { draft: PaymentDraft; made: string[] };
/** The payment the sheet shows, and the edit to it while the form is open. */
export type PaymentOpen = { row: ActivityRow; editing: Editing | null };

/** Chips shown before "More". */
const SHOWN = 6;
const MAX_CATEGORY = 40;
const KINDS = ['Spent', 'Received'] as const;

export function PaymentSheet({ sheet, overview }: { sheet: SheetHandle<PaymentOpen>; overview: Overview }) {
  const changed = useOverviewChanged();
  const categories = useCustomCategories({ later: true });
  const { edit, run, reset } = useEdit();
  const open = sheet.item;
  const saving = edit.status === 'saving';

  const startEditing = (row: LedgerRow) => {
    reset();
    categories.reload();
    sheet.update({ row, editing: { draft: paymentStart(row), made: [] } });
  };
  const stopEditing = (row: LedgerRow) => {
    reset();
    sheet.update({ row, editing: null });
  };
  const save = async (row: LedgerRow, editing: Editing) => {
    const changes = paymentChanges(paymentStart(row), editing.draft);
    if (!changes) return stopEditing(row);
    const saved = await run(() => write('/api/transactions', 'PATCH', { transactionId: row.id, changes }, 'Couldn’t save'));
    if (!saved) return;
    sheet.update({ row: editedRow(row, changes), editing: null });
    void changed();
  };
  const remove = (row: LedgerRow) => {
    Alert.alert(removeQuestion(rowTitle(row)), REMOVE_NOTE, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Remove payment',
        style: 'destructive',
        onPress: async () => {
          const removed = await run(() => write('/api/transactions', 'DELETE', { transactionId: row.id }, 'That payment couldn’t be removed.'));
          if (!removed) return;
          sheet.close();
          void changed();
        },
      },
    ]);
  };

  let title = open?.row.type === 'transfer' ? 'Transfer' : 'Payment';
  let leading: SheetAction | undefined;
  let trailing: SheetAction | undefined;
  const row = open && isEditable(open.row) ? open.row : null;
  if (row && open?.editing) {
    const editing = open.editing;
    title = 'Edit payment';
    leading = { title: 'Cancel', onPress: () => stopEditing(row), disabled: saving };
    trailing = { title: 'Save', onPress: () => void save(row, editing), disabled: !draftReady(editing.draft), busy: saving };
  } else if (row) {
    leading = { title: 'Done', onPress: sheet.close };
    trailing = { title: 'Edit', onPress: () => startEditing(row), disabled: saving };
  }

  return (
    <Sheet
      open={sheet.open}
      title={title}
      onClose={sheet.close}
      onDismissed={() => {
        reset();
        sheet.dismissed();
      }}
      leading={leading}
      trailing={trailing}>
      {row && open?.editing ? (
        <PaymentForm
          key={row.id}
          row={row}
          editing={open.editing}
          overview={overview}
          custom={categories.custom}
          onChange={(editing) => sheet.update({ row, editing })}
        />
      ) : open ? (
        <PaymentDetail row={open.row} today={overview.today} onEdit={row ? () => startEditing(row) : undefined} />
      ) : null}
      {edit.status === 'failed' ? <Problem text={edit.text} /> : null}
      {row && !open?.editing ? <Button title="Remove payment" kind="danger" busy={saving} onPress={() => remove(row)} /> : null}
    </Sheet>
  );
}

function PaymentDetail({ row, today, onEdit }: { row: ActivityRow; today: string; onEdit?: () => void }) {
  const palette = usePalette();
  const amount = rowAmount(row);
  const color = { in: palette.income, out: palette.outgoing, moved: palette.transfer, aside: palette.ink }[amount.tone];
  return (
    <>
      <View style={styles.hero}>
        <CategoryTile look={categoryLook(row.category, row.type)} size={64} />
        <Text style={[styles.heroTitle, { color: palette.ink }]}>{rowTitle(row)}</Text>
        <Text style={[styles.heroAmount, { color }]}>{amount.text}</Text>
        {amount.tone === 'aside' ? <Text style={[styles.note, { color: palette.muted }]}>Not spending</Text> : null}
        <Text style={[styles.note, { color: palette.muted }]}>{dayName(row.date, today)}</Text>
      </View>
      <Card>
        {rowDetail(row, today).map(([label, value], index) => (
          <Pressable
            key={label}
            disabled={!onEdit}
            accessibilityRole={onEdit ? 'button' : undefined}
            accessibilityHint={onEdit ? 'Edits this payment' : undefined}
            onPress={onEdit}
            style={({ pressed }) => [styles.line, index > 0 && { borderTopColor: palette.line, borderTopWidth: StyleSheet.hairlineWidth }, pressed && { backgroundColor: palette.surface2 }]}>
            <Text style={[styles.lineLabel, { color: palette.muted }]}>{label}</Text>
            <Text style={[styles.lineValue, { color: palette.ink }]} selectable={!onEdit}>
              {value}
            </Text>
            {onEdit ? <SymbolView name="chevron.right" size={12} weight="semibold" tintColor={palette.muted} /> : null}
          </Pressable>
        ))}
      </Card>
    </>
  );
}

/** The web's payment form: kind, amount, name, category, day and how it was paid. */
function PaymentForm({ row, editing, overview, custom, onChange }: { row: LedgerRow; editing: Editing; overview: Overview; custom: CustomCategory[]; onChange: (editing: Editing) => void }) {
  const palette = usePalette();
  const [more, setMore] = useState(false);
  const { draft, made } = editing;
  const start = paymentStart(row);
  const set = (change: Partial<PaymentDraft>) => onChange({ draft: { ...draft, ...change }, made });
  const choices = paymentCategories({ type: draft.type, start, used: overview.firstPage.categories, custom, made });
  const shown = more ? choices : choices.slice(0, Math.max(SHOWN, choices.indexOf(draft.category) + 1));
  const kindName = draft.type === 'expense' ? 'spending' : 'money in';

  const newCategory = () =>
    Alert.prompt('New category', `Name a ${kindName} category for this payment.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Add',
        onPress: (typed?: string) => {
          const name = matchingName(typed ?? '', choices);
          if (!name) return;
          if (name.length > MAX_CATEGORY) return Alert.alert('That name is too long', 'Use a category name of up to 40 letters, numbers, spaces or simple punctuation.');
          onChange({ draft: { ...draft, category: name }, made: choices.includes(name) ? made : [name, ...made] });
        },
      },
    ]);

  return (
    <>
      <SegmentedControl
        values={[...KINDS]}
        selectedIndex={draft.type === 'expense' ? 0 : 1}
        accessibilityLabel="Spent or received"
        onValueChange={(value) => set({ type: value === 'Received' ? 'income' : 'expense', category: '' })}
      />
      <AmountInput currency={row.currency} value={draft.amount} onChange={(amount) => set({ amount })} label="Amount" />
      <Field label="What was it?">
        <TextField value={draft.description} onChange={(description) => set({ description })} label="What was it?" maxLength={200} />
      </Field>
      <Field label="Category">
        <Chips
          items={shown}
          picked={draft.category}
          kind={draft.type}
          onPick={(category) => set({ category })}
          extra={
            <>
              {!more && choices.length > shown.length ? <ChipButton title="More" icon="ellipsis" onPress={() => setMore(true)} /> : null}
              <ChipButton title="New" icon="plus" onPress={newCategory} />
            </>
          }
        />
      </Field>
      <View style={styles.when}>
        <Text style={[styles.whenLabel, { color: palette.ink }]}>When</Text>
        <DateField value={draft.date} latest={overview.today} onChange={(date) => set({ date })} label="When" />
      </View>
      <Field label="Paid with">
        <Chips items={paymentWays(overview.firstPage.methods ?? [], start.paid)} picked={draft.paid} onPick={(paid) => set({ paid })} />
      </Field>
    </>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 6, paddingTop: Spacing.two },
  heroTitle: { fontSize: 22, fontWeight: '600', textAlign: 'center', marginTop: Spacing.two },
  heroAmount: { fontSize: 28, fontWeight: '600', fontVariant: ['tabular-nums'] },
  note: { fontSize: 13 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.three, paddingHorizontal: Spacing.three, paddingVertical: 14 },
  lineLabel: { fontSize: 15 },
  lineValue: { flex: 1, fontSize: 15, textAlign: 'right' },
  when: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.three },
  whenLabel: { fontSize: 17 },
});
