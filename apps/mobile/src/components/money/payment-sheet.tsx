import { SegmentedControl } from '@expo/ui/community/segmented-control';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { askNewCategory } from '@/components/activity/new-category';
import { PaymentDetail } from '@/components/activity/payment-detail';
import { ReasonSheet } from '@/components/activity/reason-sheet';
import { useTextStory } from '@/components/activity/use-reason';
import { AmountInput, ChipButton, Chips, DateField, Field, Problem, TextField } from '@/components/money/form';
import { ConfirmSheet, Sheet, type SheetAction, type SheetHandle } from '@/components/money/sheet';
import { Spacing } from '@/constants/theme';
import { BETWEEN_ACCOUNTS, isNamed, withCategory } from '@/lib/activity-view';
import { paymentCategories, type CustomCategory } from '@/lib/categories';
import { useCustomCategories } from '@/lib/custom-categories';
import { useOverviewChanged } from '@/lib/overview';
import { rowTitle, type ActivityRow, type LedgerRow, type Overview } from '@/lib/overview-view';
import { draftReady, editedRow, isEditable, paymentChanges, paymentStart, paymentWays, REMOVE_NOTE, removeQuestion, type PaymentDraft } from '@/lib/payment-edit';
import { usePalette } from '@/lib/use-palette';
import { useEdit, write } from '@/lib/write';

type Editing = { draft: PaymentDraft; made: string[] };
export type PaymentOpen = { row: ActivityRow; editing: Editing | null };

const SHOWN = 6;
const KINDS = ['Spent', 'Received'] as const;
/** iOS ignores a request to close a page while a panel over it is still closing. */
const CONFIRM_CLOSES_MS = 450;

type Props = { sheet: SheetHandle<PaymentOpen>; overview: Overview; onChanged?: (id: string, next: ActivityRow | null) => void };

export function PaymentSheet({ sheet, overview, onChanged }: Props) {
  const changed = useOverviewChanged();
  const categories = useCustomCategories({ later: true });
  const { edit, run, reset } = useEdit();
  const [asking, setAsking] = useState<'reason' | 'remove' | null>(null);
  const open = sheet.item;
  const saving = edit.status === 'saving';
  const story = useTextStory(open?.row ?? null);

  const update = (id: string, next: ActivityRow | null) => {
    onChanged?.(id, next);
    void changed();
  };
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
    const next = editedRow(row, changes);
    sheet.update({ row: next, editing: null });
    update(row.id, next);
  };
  const remove = async (row: LedgerRow) => {
    const removed = await run(() => write('/api/transactions', 'DELETE', { transactionId: row.id }, 'That payment couldn’t be removed.'));
    if (!removed) return;
    setAsking(null);
    setTimeout(sheet.close, CONFIRM_CLOSES_MS);
    update(row.id, null);
  };
  const filed = (row: ActivityRow, choice: string) => {
    setAsking(null);
    if (row.type === 'transfer' || choice === BETWEEN_ACCOUNTS) setTimeout(sheet.close, CONFIRM_CLOSES_MS);
    else sheet.update({ row: withCategory(row, choice), editing: null });
    update(row.id, row.type === 'transfer' ? row : withCategory(row, choice));
  };

  let title = open?.row.type === 'transfer' ? 'Transfer' : 'Payment';
  let leading: SheetAction | undefined;
  let trailing: SheetAction | undefined;
  const row = open && isEditable(open.row) ? open.row : null;
  if (row && open?.editing) {
    const editing = open.editing;
    title = 'Edit payment';
    leading = { title: 'Back', onPress: () => stopEditing(row), disabled: saving };
    trailing = { title: 'Save', onPress: () => void save(row, editing), disabled: !draftReady(editing.draft), busy: saving };
  } else if (row) {
    trailing = { title: 'Edit', onPress: () => startEditing(row), disabled: saving };
  }

  return (
    <Sheet
      open={sheet.open}
      title={title}
      onClose={sheet.close}
      onDismissed={() => {
        reset();
        setAsking(null);
        sheet.dismissed();
      }}
      leading={leading}
      trailing={trailing}>
      {row && open?.editing ? (
        <>
          <PaymentForm
            key={row.id}
            row={row}
            editing={open.editing}
            overview={overview}
            custom={categories.custom}
            onChange={(editing) => sheet.update({ row, editing })}
          />
          {edit.status === 'failed' ? <Problem text={edit.text} /> : null}
        </>
      ) : open ? (
        <PaymentDetail
          row={open.row}
          today={overview.today}
          story={story}
          onReason={
            row || story?.reason
              ? () => {
                  categories.reload();
                  setAsking('reason');
                }
              : undefined
          }
          onEdit={row ? () => startEditing(row) : undefined}
          onRemove={
            row
              ? () => {
                  reset();
                  setAsking('remove');
                }
              : undefined
          }
        />
      ) : null}
      {open ? (
        <ReasonSheet
          row={open.row}
          open={asking === 'reason'}
          kind={open.row.type === 'transfer' ? (story?.reason?.direction === 'in' ? 'income' : 'expense') : open.row.type}
          fromText={!!story?.reason}
          custom={categories.custom}
          today={overview.today}
          onSaved={filed}
          onClose={() => setAsking(null)}
        />
      ) : null}
      {row ? (
        <ConfirmSheet
          open={asking === 'remove'}
          title={removeQuestion(rowTitle(row))}
          text={REMOVE_NOTE}
          confirm="Remove payment"
          busy={saving}
          problem={edit.status === 'failed' ? edit.text : null}
          onConfirm={() => void remove(row)}
          onClose={() => setAsking(null)}
        />
      ) : null}
    </Sheet>
  );
}

function PaymentForm({ row, editing, overview, custom, onChange }: { row: LedgerRow; editing: Editing; overview: Overview; custom: CustomCategory[]; onChange: (editing: Editing) => void }) {
  const palette = usePalette();
  const [more, setMore] = useState(false);
  const { draft, made } = editing;
  const start = paymentStart(row);
  const set = (change: Partial<PaymentDraft>) => onChange({ draft: { ...draft, ...change }, made });
  const choices = paymentCategories({ type: draft.type, start, used: overview.firstPage.categories, custom, made }).filter(isNamed);
  const shown = more ? choices : choices.slice(0, Math.max(SHOWN, choices.indexOf(draft.category) + 1));

  const newCategory = () =>
    askNewCategory(draft.type, choices, (name) => onChange({ draft: { ...draft, category: name }, made: choices.includes(name) ? made : [name, ...made] }));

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
  when: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.three },
  whenLabel: { fontSize: 17 },
});
