import { useEffect, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BudgetDetail } from '@/components/budgets/budget-detail';
import { changeForm, LimitFooter, type BudgetForm } from '@/components/budgets/limit-form';
import { Chips, Field } from '@/components/money/form';
import { ConfirmSheet, Sheet, type SheetHandle } from '@/components/money/sheet';
import { Spacing } from '@/constants/theme';
import { offerAmount } from '@/lib/budget-edit';
import { monthOnly } from '@/lib/budgets-view';
import { budgetCategories } from '@/lib/categories';
import { useCustomCategories } from '@/lib/custom-categories';
import { typedMinor } from '@/lib/money';
import { useOverviewChanged } from '@/lib/overview';
import type { Budget, Overview } from '@/lib/overview-view';
import { useEdit, write } from '@/lib/write';

export type BudgetOpen = { budget: Budget; form: null } | { budget: Budget | null; form: BudgetForm };

export function BudgetSheet({ sheet, overview, month, taken }: { sheet: SheetHandle<BudgetOpen>; overview: Overview; month: string; taken: string[] }) {
  const changed = useOverviewChanged();
  const { edit, run, reset } = useEdit();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [removal, setRemoval] = useState<'no' | 'asking' | 'done'>('no');
  const form = sheet.item?.form ?? null;
  const budget = sheet.item?.budget ?? null;
  const saving = edit.status === 'saving' || removal === 'done';
  const problem = edit.status === 'failed' ? edit.text : null;

  const change = (next: BudgetForm) => sheet.update({ budget, form: next });
  const cancel = () => {
    reset();
    if (budget) sheet.update({ budget, form: null });
    else sheet.close();
  };
  const save = async (form: BudgetForm) => {
    const saved = await run(() => write('/api/budgets', 'POST', { category: form.category, amount: offerAmount(typedMinor(form.amount)), period: month }, 'Couldn’t save that budget.'));
    if (!saved) return;
    sheet.close();
    void changed();
  };
  const ask = () => {
    reset();
    setRemoval('asking');
  };
  const keep = () => {
    reset();
    setRemoval('no');
  };
  const remove = async (budget: Budget) => {
    const removed = await run(() => write('/api/budgets', 'DELETE', { budgetId: budget.budgetId }, 'Couldn’t remove that budget.'));
    if (!removed) return;
    setRemoval('done');
    void changed();
  };

  return (
    <Sheet
      open={sheet.open}
      title={form?.pick ? 'New budget' : form ? `${form.category} budget` : (budget?.category ?? '')}
      onClose={sheet.close}
      onDismissed={() => {
        keep();
        sheet.dismissed();
      }}
      leading={form ? { title: budget ? 'Cancel' : 'Close', onPress: cancel, disabled: saving } : undefined}
      trailing={budget && !form ? { title: 'Edit', onPress: () => sheet.update({ budget, form: changeForm(budget) }) } : undefined}
      footer={
        form ? (
          <LimitFooter
            form={form}
            page={height - insets.top - Math.max(insets.bottom, Spacing.three)}
            pad={form.typing && removal === 'no'}
            caption={month === overview.today.slice(0, 7) ? 'each month' : `in ${monthOnly(month)}`}
            overview={overview}
            saving={saving}
            problem={removal === 'no' ? problem : null}
            onChange={change}
            onSave={() => void save(form)}
            onRemove={budget ? ask : undefined}
          />
        ) : undefined
      }>
      {form?.pick ? <WhatFor form={form} overview={overview} taken={taken} onChange={change} /> : null}
      {budget && !form ? <BudgetDetail key={budget.budgetId} budget={budget} month={month} today={overview.today} /> : null}
      {budget ? (
        <ConfirmSheet
          open={removal === 'asking'}
          title={`Remove your ${budget.category} budget?`}
          text={`This takes the limit off ${monthOnly(month)}. Your payments stay where they are.`}
          confirm="Remove"
          cancel="Keep it"
          busy={saving}
          problem={problem}
          onConfirm={() => void remove(budget)}
          onClose={keep}
          // iOS drops the page's own close while this is still over it.
          onDismissed={() => {
            if (removal === 'done') sheet.close();
          }}
        />
      ) : null}
    </Sheet>
  );
}

function WhatFor({ form, overview, taken, onChange }: { form: BudgetForm; overview: Overview; taken: string[]; onChange: (form: BudgetForm) => void }) {
  const { custom, reload } = useCustomCategories({ later: true });
  useEffect(reload, [reload]);
  return (
    <Field label="What for">
      <Chips
        items={budgetCategories({ used: overview.firstPage.categories, custom, taken })}
        picked={form.category}
        onPick={(category) => onChange({ ...form, category, typing: true })}
      />
    </Field>
  );
}
