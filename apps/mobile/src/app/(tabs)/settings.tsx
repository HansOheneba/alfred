import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { usePalette } from '@/lib/use-palette';

/** For now: who is signed in, and signing out. The rest of Settings comes in phase 4. */
export default function SettingsScreen() {
  const palette = usePalette();
  const { session } = useAuth();

  function confirmSignOut() {
    Alert.alert('Sign out of Alfred?', 'You can sign back in with your email.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void supabase.auth.signOut({ scope: 'local' }) },
    ]);
  }

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: palette.bg }} contentContainerStyle={styles.content}>
      <View style={[styles.card, { backgroundColor: palette.surface2, borderColor: palette.line }]}>
        <Text style={[styles.label, { color: palette.muted }]}>Signed in as</Text>
        <Text style={[styles.email, { color: palette.ink }]}>{session?.user.email ?? '—'}</Text>
      </View>
      <Button title="Sign out" kind="danger" onPress={confirmSignOut} />
      <Text style={[styles.note, { color: palette.muted }]}>The rest of Settings arrives in phase 4.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.three },
  card: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: Spacing.three, gap: Spacing.one },
  label: { fontSize: 13 },
  email: { fontSize: 17, fontWeight: '500' },
  note: { fontSize: 14, textAlign: 'center' },
});
