import { Image } from 'expo-image';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { usePalette } from '@/lib/use-palette';

/** Shown between signing in and the first page. */
export function SigningIn() {
  const palette = usePalette();
  return (
    <View accessible accessibilityLabel="Signing you in" accessibilityState={{ busy: true }} style={[styles.page, { backgroundColor: palette.bg }]}>
      <Image source={require('@/assets/images/icon.png')} style={styles.picture} accessibilityIgnoresInvertColors />
      <Text style={[styles.text, { color: palette.ink }]}>Signing you in</Text>
      <ActivityIndicator color={palette.accent} style={styles.spinner} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20 },
  picture: { width: 72, height: 72 },
  text: { fontSize: 20, lineHeight: 26, fontWeight: '600' },
  spinner: { height: 28 },
});
