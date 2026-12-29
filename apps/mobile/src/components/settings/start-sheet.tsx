import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { RowLine } from '@/components/money/parts';
import { BottomSheet } from '@/components/money/sheet';
import { Disc } from '@/components/settings/rows';
import { SymbolView } from '@/components/symbol';
import { START_SCREENS } from '@/lib/settings-view';
import { startScreen, useStartScreen } from '@/lib/start-screen';
import { usePalette } from '@/lib/use-palette';

export function StartSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const palette = usePalette();
  const chosen = useStartScreen();
  return (
    <BottomSheet open={open} title="Start screen" onClose={onClose}>
      <View accessibilityRole="radiogroup">
        {START_SCREENS.map(({ value, label, detail }, index) => (
          <View key={value}>
            {index ? <RowLine inset={0} /> : null}
            <Pressable
              accessibilityRole="radio"
              accessibilityLabel={`${label}. ${detail}`}
              accessibilityState={{ checked: value === chosen }}
              onPress={() => {
                void Haptics.selectionAsync();
                startScreen.set(value);
              }}
              style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
              {value === 'chat' ? <Image source={require('@/assets/images/alfred.png')} style={styles.face} /> : <Disc icon="house" />}
              <View style={styles.words}>
                <Text style={[styles.label, { color: palette.ink }]}>{label}</Text>
                <Text style={[styles.detail, { color: palette.muted }]}>{detail}</Text>
              </View>
              {value === chosen ? <SymbolView name="checkmark" size={17} weight="medium" tintColor={palette.accent} /> : null}
            </Pressable>
          </View>
        ))}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 65, paddingVertical: 10 },
  face: { width: 40, height: 40 },
  words: { flex: 1 },
  label: { fontSize: 17, lineHeight: 22 },
  detail: { fontSize: 14, lineHeight: 19 },
});
