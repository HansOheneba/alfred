import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { saveAlways, type TextStory } from '@/components/activity/use-reason';
import { Problem } from '@/components/money/form';
import { CategoryTile } from '@/components/money/payment-row';
import { Spacing } from '@/constants/theme';
import { activityTitle, ADD_CATEGORY, BETWEEN_ACCOUNTS, isPending, needsCategory, paidLabel, payIcon, whenText } from '@/lib/activity-view';
import { categoryLook, UNKNOWN_LOOK } from '@/lib/category-look';
import { rowAmount, type ActivityRow } from '@/lib/overview-view';
import { usePalette } from '@/lib/use-palette';
import { useEdit } from '@/lib/write';

type Props = { row: ActivityRow; today: string; story: TextStory | null; onReason?: () => void; onEdit?: () => void; onRemove?: () => void };

export function PaymentDetail({ row, today, story, onReason, onEdit, onRemove }: Props) {
  const source = story?.source;
  const transfer = row.type === 'transfer';
  const from: Line[] = transfer
    ? [
        { icon: 'arrow.up.right', label: 'From', value: row.from },
        { icon: 'arrow.down.left', label: 'To', value: row.to },
      ]
    : [{ icon: payIcon(paidLabel(row)), label: row.type === 'income' ? 'Paid into' : 'Paid with', value: paidLabel(row), onPress: onEdit }];
  if (source?.label) from.push({ icon: 'text.bubble', label: 'Came from', value: source.label });

  return (
    <>
      <Hero row={row} today={today} />
      {transfer && !onReason ? null : <Reason row={row} story={story} onPress={onReason} />}
      <Section label={transfer ? 'Accounts' : source ? 'Where it came from' : 'How it was paid'}>
        {from.map((line, index) => (
          <LineRow key={line.label} {...line} last={index === from.length - 1 && !source?.text} />
        ))}
        {source?.text ? <OriginalText text={source.text} /> : null}
      </Section>
      {onRemove ? (
        <Section>
          <LineRow icon="trash" label="Remove payment" onPress={onRemove} last arrow={false} />
        </Section>
      ) : null}
    </>
  );
}

function Hero({ row, today }: { row: ActivityRow; today: string }) {
  const palette = usePalette();
  const amount = rowAmount(row);
  const pending = isPending(row);
  return (
    <View style={styles.hero}>
      <CategoryTile look={pending ? UNKNOWN_LOOK : categoryLook(row.category, row.type)} size={64} round />
      <Text accessibilityRole="header" style={[styles.name, { color: palette.ink }]}>
        {activityTitle(row)}
      </Text>
      <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.amount, { color: amount.tone === 'in' ? palette.income : palette.ink }]}>
        {amount.text}
      </Text>
      <View style={styles.when}>
        <SymbolView name={pending ? 'clock' : 'checkmark'} size={13} weight="semibold" tintColor={pending ? palette.muted : palette.income} />
        <Text style={[styles.note, { color: palette.muted }]}>{`${pending ? 'Pending' : 'Logged'} · ${whenText(row, today)}`}</Text>
      </View>
      {amount.tone === 'aside' ? <Text style={[styles.note, { color: palette.muted }]}>Not spending</Text> : null}
    </View>
  );
}

function Reason({ row, story, onPress }: { row: ActivityRow; story: TextStory | null; onPress?: () => void }) {
  const palette = usePalette();
  const waiting = needsCategory(row);
  const shop = waiting || row.type === 'transfer' ? null : story?.shop;
  const label = row.type === 'transfer' ? BETWEEN_ACCOUNTS : waiting ? ADD_CATEGORY : row.category;
  return (
    <Section label="What was it for?">
      <Pressable
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityHint={onPress ? 'Changes what it was for' : undefined}
        disabled={!onPress}
        onPress={onPress}
        style={({ pressed }) => [styles.reason, pressed && styles.pressed]}>
        <CategoryTile look={categoryLook(row.category, row.type)} size={32} round />
        <View style={[styles.rest, styles.reasonRest, shop ? { borderBottomColor: palette.sheetLine, borderBottomWidth: 1 } : null]}>
          <Text style={[styles.label, { color: waiting ? palette.accent : palette.ink }]}>{label}</Text>
          {onPress ? <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={palette.muted} /> : null}
        </View>
      </Pressable>
      {shop ? <Always key={`${row.id} ${row.category}`} row={row} name={shop.name} on={shop.always} /> : null}
    </Section>
  );
}

function Always({ row, name, on }: { row: ActivityRow; name: string; on: boolean }) {
  const palette = usePalette();
  const [always, setAlways] = useState(on);
  const { edit, run } = useEdit();
  const title = `Always ${row.category} for ${name}`;
  const change = async (next: boolean) => {
    setAlways(next);
    if (!(await run(() => saveAlways(row, next)))) setAlways(!next);
  };
  return (
    <>
      <View style={styles.always}>
        <View style={styles.words}>
          <Text style={[styles.label, { color: palette.ink }]}>{title}</Text>
          <Text style={[styles.small, { color: palette.muted }]}>Next time, no question</Text>
        </View>
        <Switch accessibilityLabel={title} value={always} disabled={edit.status === 'saving'} onValueChange={(next) => void change(next)} trackColor={{ true: palette.accent }} />
      </View>
      {edit.status === 'failed' ? (
        <View style={styles.problem}>
          <Problem text={edit.text} />
        </View>
      ) : null}
    </>
  );
}

function OriginalText({ text }: { text: string }) {
  const palette = usePalette();
  return (
    <View style={styles.original}>
      <Text style={[styles.small, { color: palette.muted }]}>Original text</Text>
      <Text selectable style={[styles.text, { color: palette.ink }]}>
        {text}
      </Text>
    </View>
  );
}

function Section({ label, children }: { label?: string; children: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.section}>
      {label ? <Text style={[styles.sectionLabel, { color: palette.muted }]}>{label}</Text> : null}
      <View style={[styles.box, { backgroundColor: palette.surface2 }]}>{children}</View>
    </View>
  );
}

type Line = { icon: SFSymbol; label: string; value?: string; onPress?: () => void };

function LineRow({ icon, label, value, onPress, last, arrow = true }: Line & { last: boolean; arrow?: boolean }) {
  const palette = usePalette();
  return (
    <Pressable
      accessible
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={value ? `${label}, ${value}` : label}
      accessibilityHint={onPress && value ? 'Edits this payment' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.line, pressed && styles.pressed]}>
      <View style={styles.icon}>
        <SymbolView name={icon} size={19} tintColor={palette.ink} />
      </View>
      <View style={[styles.rest, styles.lineRest, last ? null : { borderBottomColor: palette.sheetLine, borderBottomWidth: 1 }]}>
        <Text style={[styles.label, { color: palette.ink }]}>{label}</Text>
        {value ? (
          <Text numberOfLines={1} style={[styles.value, { color: palette.muted }]}>
            {value}
          </Text>
        ) : null}
        {onPress && arrow ? <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={palette.muted} /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 4, paddingTop: 2 },
  name: { fontSize: 20, lineHeight: 26, fontWeight: '600', textAlign: 'center', marginTop: Spacing.two },
  amount: { fontSize: 34, lineHeight: 41, fontWeight: '700', fontVariant: ['tabular-nums'] },
  when: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  note: { fontSize: 15, lineHeight: 20 },
  section: { gap: Spacing.two },
  sectionLabel: { fontSize: 14, lineHeight: 19, fontWeight: '500', paddingLeft: Spacing.three },
  box: { borderRadius: 20, overflow: 'hidden' },
  pressed: { opacity: 0.6 },
  reason: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: Spacing.three },
  rest: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingRight: 14 },
  reasonRest: { minHeight: 56 },
  label: { flexShrink: 1, flexGrow: 1, fontSize: 17, lineHeight: 22 },
  always: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 66, paddingVertical: 10, paddingLeft: Spacing.three, paddingRight: 14 },
  words: { flex: 1 },
  small: { fontSize: 14, lineHeight: 19 },
  problem: { paddingBottom: 12, paddingHorizontal: Spacing.three },
  line: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: Spacing.three },
  lineRest: { minHeight: 54 },
  icon: { width: 21, alignItems: 'center' },
  value: { flexShrink: 1, fontSize: 16, lineHeight: 22, textAlign: 'right' },
  original: { gap: 4, paddingHorizontal: Spacing.three, paddingTop: 14, paddingBottom: Spacing.three },
  text: { fontSize: 15, lineHeight: 20 },
});
