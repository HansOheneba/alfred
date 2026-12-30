import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Problem } from '@/components/money/form';
import { Sheet } from '@/components/money/sheet';
import { Flag } from '@/components/settings/flag';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import { capitalised, currencyChoices, currencyName, CURRENCY_CHANGE_NOTE } from '@/lib/currency';
import { usePalette } from '@/lib/use-palette';

export function CurrencyPage({ open, current, saving, problem, onSave, onClose }: { open: boolean; current: string; saving: boolean; problem: string | null; onSave: (code: string) => Promise<boolean>; onClose: () => void }) {
  const palette = usePalette();
  const [search, setSearch] = useState('');
  const codes = currencyChoices(search, current);
  const pick = (code: string) => {
    if (code === current) return onClose();
    Alert.alert(`Change your currency to ${code}?`, CURRENCY_CHANGE_NOTE, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Change currency', onPress: async () => (await onSave(code)) && onClose() },
    ]);
  };
  return (
    <Sheet open={open} title="Currency" onClose={onClose} onDismissed={() => setSearch('')}>
      <View style={[styles.search, { backgroundColor: palette.surface2 }]}>
        <SymbolView name="magnifyingglass" size={17} tintColor={palette.muted} />
        <TextInput
          style={[styles.input, { color: palette.ink }]}
          value={search}
          onChangeText={setSearch}
          placeholder="Search currencies"
          placeholderTextColor={palette.muted}
          selectionColor={palette.accent}
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          accessibilityLabel="Search currencies"
        />
      </View>
      {problem ? <Problem text={problem} /> : null}
      {codes.length ? (
        <View accessibilityRole="radiogroup" style={styles.list}>
          {codes.map((code) => (
            <Pressable
              key={code}
              accessibilityRole="radio"
              accessibilityLabel={`${currencyName(code)}, ${code}`}
              accessibilityState={{ checked: code === current, disabled: saving }}
              disabled={saving}
              onPress={() => pick(code)}
              style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
              <Flag code={code} />
              <View style={styles.words}>
                <Text numberOfLines={1} style={[styles.name, { color: palette.ink }]}>
                  {capitalised(currencyName(code))}
                </Text>
                <Text style={[styles.code, { color: palette.muted }]}>{code}</Text>
              </View>
              {code === current ? <SymbolView name="checkmark" size={17} weight="medium" tintColor={palette.accent} /> : null}
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={[styles.none, { color: palette.muted }]}>No currency matches “{search.trim()}”.</Text>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44, borderRadius: Corners.pill, paddingHorizontal: 14 },
  input: { flex: 1, height: 44, fontSize: 17 },
  list: { marginTop: -6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 62, paddingVertical: 10 },
  words: { flex: 1 },
  name: { fontSize: 17, lineHeight: 22 },
  code: { fontSize: 14, lineHeight: 19 },
  none: { fontSize: 15, lineHeight: 21, textAlign: 'center', paddingVertical: 24 },
});
