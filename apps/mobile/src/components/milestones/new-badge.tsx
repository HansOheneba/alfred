import { StatusBar } from 'expo-status-bar';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Confetti } from '@/components/art/confetti';
import { GlowRings } from '@/components/art/glow-rings';
import { Medal } from '@/components/art/medal';
import { badgeEarnedWords, type Badge } from '@/lib/milestones-view';
import { usePalette } from '@/lib/use-palette';
import { succeeded } from '@/lib/write';

export function NewBadge({ badge, open, onClose, onDismissed }: { badge: Badge | null; open: boolean; onClose: () => void; onDismissed: () => void }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  if (!badge) return null;
  return (
    <Modal visible={open} animationType="fade" presentationStyle="fullScreen" onShow={succeeded} onRequestClose={onClose} onDismiss={onDismissed}>
      <StatusBar style="light" />
      <View
        style={[
          styles.page,
          { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 24), backgroundColor: palette.heroTop, backgroundImage: `linear-gradient(142deg, ${palette.heroTop} 8%, ${palette.heroBottom} 71%)` },
        ]}>
        <View style={styles.stage}>
          <GlowRings look={badge.id} />
          <Animated.View entering={ZoomIn.springify().delay(150)}>
            <Medal badge={badge.id} state="earned" width={234} />
          </Animated.View>
          <Confetti />
        </View>
        <View style={styles.words}>
          <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={[styles.name, { color: palette.heroInk }]}>
            {badge.name}
          </Text>
          <Text style={[styles.text, { color: palette.heroInk }]}>{badgeEarnedWords(badge)}</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.done, { backgroundColor: palette.heroInk }, pressed && styles.pressed]}>
          <Text style={[styles.doneText, { color: palette.heroBottom }]}>Nice</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: 24, overflow: 'hidden' },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  words: { minHeight: 156, alignItems: 'center', gap: 7 },
  name: { fontSize: 34, lineHeight: 41, fontWeight: '700', textAlign: 'center' },
  text: { fontSize: 17, lineHeight: 24, textAlign: 'center', opacity: 0.8 },
  done: { minHeight: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  doneText: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  pressed: { opacity: 0.7 },
});
