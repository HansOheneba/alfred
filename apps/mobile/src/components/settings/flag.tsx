import { StyleSheet, Text, View } from 'react-native';

import { flagFor } from '@/lib/currency';
import { usePalette } from '@/lib/use-palette';

/** The phone's own flag, drawn larger than the circle that cuts it round. */
export function Flag({ code }: { code: string }) {
  const palette = usePalette();
  const flag = flagFor(code);
  return (
    <View style={[styles.flag, { backgroundColor: palette.surface2 }]}>
      <Text allowFontScaling={false} style={flag ? styles.emoji : [styles.code, { color: palette.muted }]}>
        {flag ?? code}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flag: { width: 42, height: 42, borderRadius: 21, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  emoji: { position: 'absolute', width: 110, height: 74, left: -34, top: -16, fontSize: 60, lineHeight: 74, textAlign: 'center' },
  code: { fontSize: 12, fontWeight: '600' },
});
