import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { SymbolView } from 'expo-symbols';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, useColorScheme } from 'react-native';

import { CategoryTile } from '@/components/money/parts';
import { Spacing } from '@/constants/theme';
import { categoryLook } from '@/lib/category-look';
import { usePalette } from '@/lib/use-palette';

export function Field({ label, children }: { label: string; children: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: palette.muted }]}>{label}</Text>
      {children}
    </View>
  );
}

export function Problem({ text }: { text: string }) {
  const palette = usePalette();
  return (
    <Text style={[styles.problem, { color: palette.danger }]} accessibilityRole="alert">
      {text}
    </Text>
  );
}

/** The amount, large, after the currency, with the decimal keypad. */
export function AmountInput({ currency, value, onChange, label, autoFocus = false }: { currency: string; value: string; onChange: (value: string) => void; label: string; autoFocus?: boolean }) {
  const palette = usePalette();
  return (
    <View style={[styles.amount, { backgroundColor: palette.surface2 }]}>
      <Text style={[styles.currency, { color: palette.muted }]}>{currency}</Text>
      <TextInput
        style={[styles.amountInput, { color: palette.ink }]}
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        placeholder="0.00"
        placeholderTextColor={palette.muted}
        accessibilityLabel={label}
        autoFocus={autoFocus}
        selectTextOnFocus
      />
    </View>
  );
}

export function TextField({ value, onChange, label, maxLength }: { value: string; onChange: (value: string) => void; label: string; maxLength: number }) {
  const palette = usePalette();
  return (
    <TextInput
      style={[styles.text, { color: palette.ink, backgroundColor: palette.surface2 }]}
      value={value}
      onChangeText={onChange}
      maxLength={maxLength}
      accessibilityLabel={label}
      returnKeyType="done"
    />
  );
}

/** A wrap of choices, one picked; categories show their tile. */
export function Chips({ items, picked, onPick, kind, extra }: { items: readonly string[]; picked: string; onPick: (item: string) => void; kind?: 'expense' | 'income'; extra?: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.chips} accessibilityRole="radiogroup">
      {items.map((item) => {
        const on = item === picked;
        return (
          <Pressable
            key={item}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onPick(item)}
            style={({ pressed }) => [styles.chip, { backgroundColor: on ? palette.accent : palette.surface2, opacity: pressed ? 0.7 : 1 }]}>
            {kind ? <CategoryTile look={categoryLook(item, kind)} size={22} /> : null}
            <Text style={[styles.chipText, { color: on ? '#ffffff' : palette.ink }]}>{item}</Text>
          </Pressable>
        );
      })}
      {extra}
    </View>
  );
}

export function ChipButton({ title, icon, onPress }: { title: string; icon: 'plus' | 'ellipsis'; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.chip, styles.chipOutline, { borderColor: palette.line, opacity: pressed ? 0.6 : 1 }]}>
      <SymbolView name={icon} size={14} weight="semibold" tintColor={palette.accent} />
      <Text style={[styles.chipText, { color: palette.accent }]}>{title}</Text>
    </Pressable>
  );
}

/** A row in a list of choices, with a checkmark on the one picked. */
export function CheckRow({ label, detail, lead, on, onPress, disabled = false }: { label: string; detail?: string; lead?: string | null; on: boolean; onPress: () => void; disabled?: boolean }) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.check, { opacity: disabled ? 0.45 : 1 }, pressed && { backgroundColor: palette.surface2 }]}>
      {lead ? <Text style={styles.lead}>{lead}</Text> : null}
      <Text style={[styles.checkLabel, { color: palette.ink }]}>{label}</Text>
      {detail ? <Text style={[styles.checkDetail, { color: palette.muted }]}>{detail}</Text> : null}
      <View style={styles.mark}>{on ? <SymbolView name="checkmark" size={16} weight="semibold" tintColor={palette.accent} /> : null}</View>
    </Pressable>
  );
}

const dateOf = (ymd: string) => new Date(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)), 12);
const ymdOf = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const clockDate = (minute: number) => new Date(2000, 0, 1, Math.floor(minute / 60), minute % 60);

/** The system's compact date picker, for a "YYYY-MM-DD" date up to `latest`. */
export function DateField({ value, latest, onChange, label }: { value: string; latest: string; onChange: (value: string) => void; label: string }) {
  const palette = usePalette();
  const dark = useColorScheme() === 'dark';
  return (
    <DateTimePicker
      value={dateOf(value)}
      maximumDate={dateOf(latest)}
      mode="date"
      display="compact"
      accentColor={palette.accent}
      themeVariant={dark ? 'dark' : 'light'}
      testID={label}
      onValueChange={(_event, date) => onChange(ymdOf(date))}
    />
  );
}

/** The system's compact time picker, for minutes after midnight within `range`. */
export function TimeField({ minute, range, onChange, disabled }: { minute: number; range: { from: number; to: number }; onChange: (minute: number) => void; disabled: boolean }) {
  const palette = usePalette();
  const dark = useColorScheme() === 'dark';
  return (
    <DateTimePicker
      value={clockDate(minute)}
      minimumDate={clockDate(range.from)}
      maximumDate={clockDate(range.to)}
      mode="time"
      display="compact"
      accentColor={palette.accent}
      themeVariant={dark ? 'dark' : 'light'}
      disabled={disabled}
      onValueChange={(_event, date) => onChange(date.getHours() * 60 + date.getMinutes())}
    />
  );
}

const styles = StyleSheet.create({
  field: { gap: Spacing.two },
  label: { fontSize: 13, fontWeight: '500', letterSpacing: 0.2 },
  problem: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
  amount: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.two, borderRadius: 16, paddingHorizontal: Spacing.three, paddingVertical: 12 },
  currency: { fontSize: 20, fontWeight: '600' },
  amountInput: { flex: 1, fontSize: 34, fontWeight: '600', fontVariant: ['tabular-nums'], padding: 0 },
  text: { fontSize: 17, borderRadius: 12, paddingHorizontal: 12, height: 44 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  chipOutline: { borderWidth: StyleSheet.hairlineWidth },
  chipText: { fontSize: 15, fontWeight: '500' },
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: Spacing.three, minHeight: 48, paddingVertical: 12 },
  lead: { fontSize: 20 },
  checkLabel: { flex: 1, fontSize: 16 },
  checkDetail: { fontSize: 15 },
  mark: { width: 20, alignItems: 'flex-end' },
});
