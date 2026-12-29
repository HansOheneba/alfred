import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { AmountInput, Chips, Problem } from '@/components/money/form';
import { BudgetList, Meter } from '@/components/money/budget-rows';
import { Card, EmptyCard, MonthSwitcher, RowLine, SectionHead } from '@/components/money/parts';
import { CategoryTile, PaymentRow } from '@/components/money/payment-row';
import { MoneyScroll } from '@/components/money/screen';
import { RoundButton } from '@/components/round-button';
import { Sheet, useSheet, type SheetAction, type SheetHandle } from '@/components/money/sheet';
import { Spacing } from '@/constants/theme';
import { offerAmount, offerText, quickAmounts, startAmount } from '@/lib/budget-edit';
import { budgetCategories } from '@/lib/categories';
import { categoryLook } from '@/lib/category-look';
import { useCustomCategories } from '@/lib/custom-categories';
import { dayName, money, MONTHS, typedMinor, whole } from '@/lib/money';
import { useOverview, useOverviewChanged } from '@/lib/overview';
import { budgetLine, daysLeft, firstBudgetMonth, monthBudgets, shiftMonth, watching, type Budget, type LedgerRow, type Overview, type Tracked } from '@/lib/overview-view';
import { readBudgetPayments } from '@/lib/transaction-pages';
import { usePalette } from '@/lib/use-palette';
import { failed, succeeded, useEdit, write, type WriteResult } from '@/lib/write';

const monthOnly = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1];

type BudgetForm = { category: string; amount: string; pick: boolean; quickFrom: number };
type BudgetOpen = { budget: Budget; form: null } | { budget: Budget | null; form: BudgetForm };

const newForm = (): BudgetForm => ({ category: '', amount: '', pick: true, quickFrom: 0 });
const changeForm = (budget: Budget): BudgetForm => ({ category: budget.category, amount: startAmount({ budgetMinor: budget.budgetMinor }), pick: false, quickFrom: budget.budgetMinor });
const offerForm = (category: string, offerMinor: number): BudgetForm => ({ category, amount: startAmount({ offerMinor }), pick: false, quickFrom: offerMinor });

export default function BudgetsScreen() {
  const { load, refresh } = useOverview();
  const [picked, setMonth] = useState<string | null>(null);
  const sheet = useSheet<BudgetOpen>();
  const monthOf = (overview: Overview) => picked ?? overview.today.slice(0, 7);
  return (
    <MoneyScroll
      title="Budgets"
      load={load}
      refresh={refresh}
      right={(overview) => (
        <View style={styles.controls}>
          <MonthSwitcher
            month={monthOf(overview)}
            first={firstBudgetMonth(overview)}
            last={overview.today.slice(0, 7)}
            onChange={(by) => setMonth(shiftMonth(monthOf(overview), by))}
          />
          <RoundButton icon="plus" label="Add a budget" shape="square" onPress={() => sheet.show({ budget: null, form: newForm() })} />
        </View>
      )}>
      {(overview) => <Month overview={overview} month={monthOf(overview)} sheet={sheet} />}
    </MoneyScroll>
  );
}

function Month({ overview, month, sheet }: { overview: Overview; month: string; sheet: SheetHandle<BudgetOpen> }) {
  const thisMonth = overview.today.slice(0, 7);
  const budgets = monthBudgets(overview, month);
  const before = monthBudgets(overview, shiftMonth(month, -1));
  const tracked = watching(overview, month);
  const add = () => sheet.show({ budget: null, form: newForm() });
  return (
    <>
      {budgets.length || tracked.length ? (
        <View>
          <SectionHead title="Your budgets" />
          <BudgetList
            budgets={budgets}
            tracked={tracked}
            currency={overview.currency}
            onOpen={(budget) => sheet.show({ budget, form: null })}
            offer={(item) => (item.offerMinor ? <Offer key={`${item.category}-${item.offerMinor}`} item={item} offerMinor={item.offerMinor} currency={overview.currency} month={thisMonth} onChange={(form) => sheet.show({ budget: null, form })} /> : null)}
          />
        </View>
      ) : (
        <EmptyCard icon="chart.pie" title={`No budgets for ${monthOnly(month)}`} text="Tell Alfred in the Alfred tab, like “I want to set a budget for food”.">
          <View style={styles.emptyActions}>
            {before.length ? <CopyBudgets from={before} month={month} /> : null}
            <Button title="Add a budget" kind={before.length ? 'plain' : 'primary'} onPress={add} />
          </View>
        </EmptyCard>
      )}
      <BudgetSheet sheet={sheet} overview={overview} month={month} taken={budgets.map((budget) => budget.category)} />
    </>
  );
}

function CopyBudgets({ from, month }: { from: Budget[]; month: string }) {
  const changed = useOverviewChanged();
  const { edit, run } = useEdit();
  const copy = async () => {
    await run(async (): Promise<WriteResult<object>> => {
      const results = await Promise.all(from.map((item) => write('/api/budgets', 'POST', { category: item.category, amount: item.amount, period: month }, '')));
      if (results.every((result) => result.ok)) return { ok: true, body: {} };
      return { ok: false, text: results.some((result) => result.ok) ? 'Some budgets didn’t copy. Try again.' : 'Couldn’t copy them. Try again.' };
    });
    await changed();
  };
  return (
    <>
      <Button title={`Use ${monthOnly(from[0].period)}’s budgets`} busy={edit.status === 'saving'} onPress={() => void copy()} />
      {edit.status === 'failed' ? <Problem text={edit.text} /> : null}
    </>
  );
}

type OfferState = { status: 'shown' } | { status: 'setting' } | { status: 'failed'; text: string } | { status: 'hidden' };

function Offer({ item, offerMinor, currency, month, onChange }: { item: Tracked; offerMinor: number; currency: string; month: string; onChange: (form: BudgetForm) => void }) {
  const palette = usePalette();
  const changed = useOverviewChanged();
  const [state, setState] = useState<OfferState>({ status: 'shown' });
  if (state.status === 'hidden') return null;

  const set = async () => {
    setState({ status: 'setting' });
    const result = await write('/api/budgets', 'POST', { category: item.category, amount: offerAmount(offerMinor), period: month }, 'That budget couldn’t be set. Try again.');
    if (!result.ok) {
      failed();
      return setState({ status: 'failed', text: result.text });
    }
    succeeded();
    await changed();
    setState({ status: 'shown' });
  };
  const notNow = async () => {
    setState({ status: 'hidden' });
    const result = await write('/api/budgets/tracked', 'PATCH', { category: item.category }, 'That couldn’t be saved.');
    if (result.ok) return void changed();
    failed();
    setState({ status: 'failed', text: result.text });
  };

  const setting = state.status === 'setting';
  return (
    <View style={[styles.offer, { backgroundColor: palette.accentSoft }]}>
      <Text style={[styles.offerText, { color: palette.ink }]}>{offerText(item.category, offerMinor, currency)}</Text>
      <View style={styles.offerActions}>
        <OfferButton title="Set it" strong busy={setting} onPress={() => void set()} />
        <OfferButton title="Change" disabled={setting} onPress={() => onChange(offerForm(item.category, offerMinor))} />
        <View style={styles.spacer} />
        <OfferButton title="Not now" disabled={setting} onPress={() => void notNow()} />
      </View>
      {state.status === 'failed' ? <Problem text={state.text} /> : null}
    </View>
  );
}

function OfferButton({ title, onPress, strong = false, busy = false, disabled = false }: { title: string; onPress: () => void; strong?: boolean; busy?: boolean; disabled?: boolean }) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.offerButton, strong && { backgroundColor: palette.accent }, { opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}>
      {busy ? <ActivityIndicator color="#ffffff" /> : <Text style={[styles.offerButtonText, { color: strong ? '#ffffff' : palette.accent }]}>{title}</Text>}
    </Pressable>
  );
}

function BudgetSheet({ sheet, overview, month, taken }: { sheet: SheetHandle<BudgetOpen>; overview: Overview; month: string; taken: string[] }) {
  const changed = useOverviewChanged();
  const categories = useCustomCategories({ later: true });
  const { edit, run, reset } = useEdit();
  const form = sheet.item?.form ?? null;
  const budget = sheet.item?.budget ?? null;
  const saving = edit.status === 'saving';

  const editForm = (budget: Budget) => {
    reset();
    sheet.update({ budget, form: changeForm(budget) });
  };
  const cancel = () => {
    reset();
    if (budget) sheet.update({ budget, form: null });
    else sheet.close();
  };
  const save = async (form: BudgetForm) => {
    const saved = await run(() => write('/api/budgets', 'POST', { category: form.category, amount: form.amount.replace(/,/g, '').trim(), period: month }, 'Couldn’t save that budget.'));
    if (!saved) return;
    sheet.close();
    void changed();
  };
  const remove = (budget: Budget) => {
    Alert.alert(`Remove your ${budget.category} budget for ${monthOnly(month)}?`, undefined, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const removed = await run(() => write('/api/budgets', 'DELETE', { budgetId: budget.budgetId }, 'Couldn’t remove that budget.'));
          if (!removed) return;
          sheet.close();
          void changed();
        },
      },
    ]);
  };

  let title = budget ? `${budget.category} budget` : 'Budget';
  let leading: SheetAction | undefined;
  let trailing: SheetAction | undefined;
  if (form) {
    title = form.category ? `${form.category} each month` : 'New budget';
    leading = { title: 'Cancel', onPress: cancel, disabled: saving };
    trailing = { title: 'Save', onPress: () => void save(form), disabled: !form.category || !(typedMinor(form.amount) > 0), busy: saving };
  } else if (budget) {
    leading = { title: 'Done', onPress: sheet.close };
    trailing = { title: 'Edit', onPress: () => editForm(budget) };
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
      {form ? (
        <LimitForm
          form={form}
          currency={overview.currency}
          choices={form.pick ? budgetCategories({ used: overview.firstPage.categories, custom: categories.custom, taken }) : []}
          onOpen={categories.reload}
          onChange={(next) => sheet.update({ budget, form: next })}
        />
      ) : budget ? (
        <BudgetDetail key={budget.budgetId} budget={budget} month={month} today={overview.today} />
      ) : null}
      {edit.status === 'failed' ? <Problem text={edit.text} /> : null}
      {budget && form ? <Button title="Remove this budget" kind="remove" busy={saving} onPress={() => remove(budget)} /> : null}
    </Sheet>
  );
}

function LimitForm({ form, currency, choices, onOpen, onChange }: { form: BudgetForm; currency: string; choices: string[]; onOpen: () => void; onChange: (form: BudgetForm) => void }) {
  const palette = usePalette();
  useEffect(() => {
    if (form.pick) onOpen();
  }, [form.pick, onOpen]);
  const minor = typedMinor(form.amount);
  return (
    <>
      {form.pick ? <Chips items={choices} picked={form.category} kind="expense" onPick={(category) => onChange({ ...form, category })} /> : null}
      <AmountInput currency={currency} value={form.amount} onChange={(amount) => onChange({ ...form, amount })} label="Amount each month" autoFocus={!form.pick} />
      <View style={styles.quick} accessibilityLabel="Quick amounts">
        {quickAmounts(form.quickFrom).map((value) => {
          const on = minor === value * 100;
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => onChange({ ...form, amount: String(value) })}
              style={({ pressed }) => [styles.quickChip, { backgroundColor: on ? palette.accent : palette.surface2, opacity: pressed ? 0.7 : 1 }]}>
              <Text style={[styles.quickText, { color: on ? '#ffffff' : palette.ink }]}>{whole(value * 100)}</Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

type Payments = { status: 'loading' } | { status: 'ready'; rows: LedgerRow[] } | { status: 'error'; text: string };

function BudgetDetail({ budget, month, today }: { budget: Budget; month: string; today: string }) {
  const palette = usePalette();
  const line = budgetLine(budget, budget.currency);
  const days = daysLeft(month, today);
  const [payments, setPayments] = useState<Payments>({ status: 'loading' });

  useEffect(() => {
    let live = true;
    void readBudgetPayments(budget.category, month).then((result) => {
      if (live) setPayments(result.ok ? { status: 'ready', rows: result.rows } : { status: 'error', text: result.text });
    });
    return () => {
      live = false;
    };
  }, [budget.category, month]);

  const left = line.over ? `${money(budget.spentMinor - budget.budgetMinor, budget.currency)} over` : `${money(budget.remainingMinor, budget.currency)} left`;
  return (
    <>
      <Card style={styles.summary}>
        <View style={styles.head}>
          <CategoryTile look={categoryLook(budget.category)} size={48} />
          <View style={styles.name}>
            <Text style={[styles.category, { color: palette.ink }]}>{budget.category}</Text>
            <Text style={[styles.note, { color: palette.muted }]}>{monthOnly(month)}</Text>
          </View>
          {line.over ? <Text style={[styles.badge, { color: palette.danger, backgroundColor: palette.dangerSoft }]}>Over budget</Text> : null}
        </View>
        <Text style={{ color: palette.muted }}>
          <Text style={[styles.spent, { color: palette.ink }]}>{money(budget.spentMinor, budget.currency)}</Text> of {money(budget.budgetMinor, budget.currency)}
        </Text>
        <Meter fill={line.fill} over={line.over} thick />
        <View style={styles.foot}>
          <Text style={[styles.note, { color: line.over ? palette.danger : palette.muted }]}>{left}</Text>
          <Text style={[styles.note, { color: palette.muted }]}>{days > 0 ? `${days} ${days === 1 ? 'day' : 'days'} left` : 'Month ended'}</Text>
        </View>
      </Card>
      <View>
        <SectionHead
          title="Payments"
          note={payments.status === 'ready' ? `${payments.rows.length} ${month === today.slice(0, 7) ? 'this month' : `in ${monthOnly(month)}`}` : undefined}
        />
        {payments.status === 'loading' ? (
          <ActivityIndicator style={styles.waiting} color={palette.accent} accessibilityLabel="Loading payments" />
        ) : payments.status === 'error' ? (
          <Text style={[styles.empty, { color: palette.danger }]} accessibilityRole="alert">
            {payments.text}
          </Text>
        ) : payments.rows.length ? (
          <Card>
            {payments.rows.map((row, index) => (
              <View key={row.id}>
                {index ? <RowLine /> : null}
                <PaymentRow row={row} subtitle={dayName(row.date, today)} />
              </View>
            ))}
          </Card>
        ) : (
          <Text style={[styles.empty, { color: palette.muted }]}>
            Nothing spent on {budget.category} in {monthOnly(month)} yet.
          </Text>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  controls: { flexDirection: 'row', gap: 8 },
  emptyActions: { alignSelf: 'stretch', gap: Spacing.two, marginTop: Spacing.two },
  offer: { marginHorizontal: Spacing.three, marginBottom: Spacing.three, borderRadius: 14, padding: 12, gap: 10 },
  offerText: { fontSize: 15, lineHeight: 21 },
  offerActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  offerButton: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, minWidth: 64, alignItems: 'center' },
  offerButtonText: { fontSize: 15, fontWeight: '600' },
  spacer: { flex: 1 },
  quick: { flexDirection: 'row', gap: Spacing.two },
  quickChip: { flex: 1, borderRadius: 12, paddingVertical: 10, alignItems: 'center' },
  quickText: { fontSize: 15, fontWeight: '500', fontVariant: ['tabular-nums'] },
  summary: { padding: Spacing.three, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { flex: 1, gap: 2 },
  category: { fontSize: 18, fontWeight: '600' },
  note: { fontSize: 14 },
  badge: { fontSize: 12, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  spent: { fontSize: 28, fontWeight: '600', fontVariant: ['tabular-nums'] },
  foot: { flexDirection: 'row', justifyContent: 'space-between' },
  waiting: { paddingVertical: Spacing.four },
  empty: { fontSize: 15, lineHeight: 21, textAlign: 'center', paddingVertical: Spacing.three },
});
