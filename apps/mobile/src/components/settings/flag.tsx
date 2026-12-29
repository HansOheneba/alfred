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
  emoji: { position: 'absolute', width: 120, height: 92, left: -39, top: -25, fontSize: 76, lineHeight: 92, textAlign: 'center' },
  code: { fontSize: 12, fontWeight: '600' },
});
