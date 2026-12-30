import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { Sheet } from '@/components/money/sheet';
import { Asked, type StepProps } from '@/components/onboarding/asked';
import { Card, Disc, Row, StepPage, Strong } from '@/components/onboarding/parts';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import { flagFor } from '@/lib/currency';
import { findCurrencies, nameOf } from '@/lib/onboarding-currencies';
import { currencyRows } from '@/lib/onboarding-view';
import { usePalette } from '@/lib/use-palette';

export function CurrencyStep({ own, answers, said, onAnswer, onNext }: StepProps & { own: string }) {
  const palette = usePalette();
  const [searching, setSearching] = useState(false);
  const pick = (currency: string) => {
    void Haptics.selectionAsync();
    onAnswer({ currency });
    setSearching(false);
  };
  return (
    <StepPage footer={<Button title="Continue" onPress={onNext} />}>
      <Asked
        said={said}
        spoken={`Nice to meet you, ${answers.name}. Which money do you use day to day?`}
        question={
          <>
            Nice to meet you, {answers.name}. Which money do you use <Strong>day to day</Strong>?
          </>
        }>
        <Card>
          {currencyRows(own, answers.currency).map((code) => (
            <CurrencyRow key={code} code={code} name={nameOf(code)} on={code === answers.currency} onPress={() => pick(code)} />
          ))}
          <Pressable accessibilityRole="button" onPress={() => setSearching(true)} style={({ pressed }) => pressed && { backgroundColor: palette.surface2 }}>
            <Row picture={<Disc icon="magnifyingglass" size={42} color={palette.ink} background={palette.surface2} />} title="Another currency" last>
              <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={palette.muted} />
            </Row>
          </Pressable>
        </Card>
      </Asked>
      <CurrencySheet open={searching} picked={answers.currency} onPick={pick} onClose={() => setSearching(false)} />
    </StepPage>
  );
}

function CurrencyRow({ code, name, on, last = false, onPress }: { code: string; name: string; on: boolean; last?: boolean; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable accessibilityRole="radio" accessibilityLabel={`${name}, ${code}`} accessibilityState={{ checked: on }} onPress={onPress} style={({ pressed }) => pressed && { backgroundColor: palette.surface2 }}>
      <Row picture={<Flag code={code} />} title={name} detail={code} strong={on} last={last}>
        {on ? <SymbolView name="checkmark" size={17} weight="semibold" tintColor={palette.accent} /> : null}
      </Row>
    </Pressable>
  );
}

/** The flag blown up past a circle, which cuts it round. */
function Flag({ code }: { code: string }) {
  const palette = usePalette();
  const flag = flagFor(code);
  return (
    <View style={[styles.flag, { borderColor: palette.lineStrong, backgroundColor: palette.surface2 }]}>
      {flag ? (
        <Text allowFontScaling={false} style={styles.emoji}>
          {flag}
        </Text>
      ) : (
        <Text allowFontScaling={false} style={[styles.code, { color: palette.muted }]}>
          {code}
        </Text>
      )}
    </View>
  );
}

function CurrencySheet({ open, picked, onPick, onClose }: { open: boolean; picked: string; onPick: (code: string) => void; onClose: () => void }) {
  const palette = usePalette();
  const [search, setSearch] = useState('');
  const found = findCurrencies(search);
  return (
    <Sheet open={open} title="Your currency" onClose={onClose} onDismissed={() => setSearch('')}>
      <View style={[styles.search, { backgroundColor: palette.surface2 }]}>
        <SymbolView name="magnifyingglass" size={17} tintColor={palette.muted} />
        <TextInput
          style={[styles.searchInput, { color: palette.ink }]}
          value={search}
          onChangeText={setSearch}
          placeholder="Search"
          placeholderTextColor={palette.muted}
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          accessibilityLabel="Search currencies"
        />
      </View>
      {found.length ? (
        <Card>
          {found.map(({ code, name }, index) => (
            <CurrencyRow key={code} code={code} name={name} on={code === picked} last={index === found.length - 1} onPress={() => onPick(code)} />
          ))}
        </Card>
      ) : (
        <Text style={[styles.none, { color: palette.muted }]}>No currency by that name.</Text>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flag: { width: 42, height: 42, borderRadius: 21, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  emoji: { position: 'absolute', width: 120, height: 92, left: -39.5, top: -25.5, fontSize: 76, lineHeight: 92, textAlign: 'center' },
  code: { fontSize: 13, fontWeight: '600' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44, borderRadius: Corners.pill, paddingHorizontal: 14 },
  searchInput: { flex: 1, height: 44, fontSize: 17 },
  none: { fontSize: 15, textAlign: 'center', paddingVertical: 24 },
});
