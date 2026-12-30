import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NumberPad } from '@/components/budgets/number-pad';
import { Button } from '@/components/button';
import { Problem } from '@/components/money/form';
import { CategoryTile } from '@/components/money/payment-row';
import { Corners, Spacing } from '@/constants/theme';
import { amountReady, decimalsFor, quickAmounts, shownAmount, startAmount } from '@/lib/budget-edit';
import { categoryLook } from '@/lib/category-look';
import { typedMinor, whole } from '@/lib/money';
import type { Budget, Overview } from '@/lib/overview-view';
import { usePalette } from '@/lib/use-palette';

/** `pick`: the category is still theirs to choose. `typing`: the number pad is up. */
export type BudgetForm = { category: string; amount: string; pick: boolean; fromMinor: number; typing: boolean };

export const newForm = (): BudgetForm => ({ category: '', amount: '', pick: true, fromMinor: 0, typing: false });
export const changeForm = (budget: Budget): BudgetForm => ({ category: budget.category, amount: startAmount({ budgetMinor: budget.budgetMinor }), pick: false, fromMinor: budget.budgetMinor, typing: true });
export const offerForm = (category: string, offerMinor: number): BudgetForm => ({ category, amount: startAmount({ offerMinor }), pick: false, fromMinor: offerMinor, typing: true });

const PAD = 241;
const AROUND = 196;
const REMOVE = 48;
const CATEGORIES = 176;
const WITH_TILE = 166;

/** The page's height, less what's around the amount: header, quick amounts, buttons, number pad and categories. */
function amountHeight(page: number, form: BudgetForm, pad: boolean, removable: boolean): number {
  const free = page - AROUND - (pad ? PAD : 0) - (removable ? REMOVE : 0);
  if (!form.pick) return Math.max(100, free);
  return Math.max(100, pad ? Math.min(150, free - CATEGORIES) : free - CATEGORIES - 40);
}

export function LimitFooter({ form, page, pad, caption, overview, saving, problem, onChange, onSave, onRemove }: {
  form: BudgetForm;
  page: number;
  pad: boolean;
  caption: string;
  overview: Overview;
  saving: boolean;
  problem: string | null;
  onChange: (form: BudgetForm) => void;
  onSave: () => void;
  onRemove?: () => void;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { currency } = overview;
  const below = Math.max(insets.bottom, Spacing.three);
  const ready = !!form.category && amountReady(form.amount);
  const minor = typedMinor(form.amount);
  const shown = shownAmount(form.amount);
  const room = amountHeight(page, form, pad, !!onRemove);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${currency} ${shown} ${caption}`}
        accessibilityHint={pad ? undefined : 'Opens the number pad'}
        onPress={() => onChange({ ...form, typing: true })}
        style={[styles.amount, { height: room }]}>
        {form.pick || room < WITH_TILE ? null : <CategoryTile look={categoryLook(form.category)} size={64} />}
        <View style={styles.typed}>
          <Text maxFontSizeMultiplier={1.2} style={[styles.currency, { color: palette.muted }]}>
            {currency}
          </Text>
          <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2} style={[styles.number, { color: form.amount ? palette.ink : palette.faint }]}>
            {shown}
          </Text>
          {pad ? <View style={[styles.cursor, { backgroundColor: palette.accent }]} /> : null}
        </View>
        <Text maxFontSizeMultiplier={1.4} style={[styles.caption, { color: palette.muted }]}>
          {caption}
        </Text>
      </Pressable>
      <View style={styles.quick}>
        {quickAmounts(overview, form).map((value) => {
          const on = minor === value * 100;
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityLabel={`${currency} ${whole(value * 100)}`}
              accessibilityState={{ selected: on }}
              hitSlop={{ top: 4, bottom: 4 }}
              onPress={() => onChange({ ...form, amount: String(value) })}
              style={({ pressed }) => [styles.choice, { backgroundColor: on ? palette.accent : palette.surface2, opacity: pressed ? 0.7 : 1 }]}>
              <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.4} style={[styles.choiceText, { color: on ? palette.accentInk : palette.ink }]}>
                {whole(value * 100)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {problem ? (
        <View style={styles.problem}>
          <Problem text={problem} />
        </View>
      ) : null}
      <View style={[styles.actions, pad && styles.abovePad]}>
        <Button title="Save" kind={ready ? 'primary' : 'secondary'} disabled={!ready} busy={saving} onPress={onSave} />
        {onRemove ? (
          <Pressable accessibilityRole="button" disabled={saving} onPress={onRemove} style={({ pressed }) => [styles.remove, { opacity: pressed ? 0.5 : 1 }]}>
            <Text style={[styles.removeText, { color: palette.danger }]}>Remove this budget</Text>
          </Pressable>
        ) : null}
      </View>
      {pad ? (
        <View style={{ marginHorizontal: -Spacing.three, marginBottom: -below }}>
          <NumberPad value={form.amount} decimals={decimalsFor(currency)} below={insets.bottom} onChange={(amount) => onChange({ ...form, amount })} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  amount: { alignItems: 'center', justifyContent: 'center', gap: Spacing.two },
  typed: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' },
  currency: { fontSize: 20, lineHeight: 26, fontWeight: '500' },
  number: { flexShrink: 1, fontSize: 48, lineHeight: 56, fontWeight: '700', fontVariant: ['tabular-nums'] },
  cursor: { width: 2, height: 42, borderRadius: 1 },
  caption: { fontSize: 16, lineHeight: 22 },
  quick: { flexDirection: 'row', gap: Spacing.two },
  choice: { flex: 1, minHeight: 40, borderRadius: Corners.pill, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  choiceText: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  problem: { paddingTop: 12 },
  actions: { paddingTop: 14, gap: Spacing.one },
  abovePad: { paddingBottom: 12 },
  remove: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  removeText: { fontSize: 16, lineHeight: 22, fontWeight: '500' },
});
