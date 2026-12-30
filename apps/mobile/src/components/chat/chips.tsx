import { router } from 'expo-router';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Corners } from '@/constants/theme';
import { tabFor } from '@/lib/app-link';
import type { Chat } from '@/lib/chat-store';
import { API_URL } from '@/lib/config';
import { isSuggested } from '@/lib/message-view';
import type { ChatChoice } from '@/lib/thread';
import { usePalette } from '@/lib/use-palette';

export function Chip({ label, onPress, disabled = false, filled = false }: { label: string; onPress: () => void; disabled?: boolean; filled?: boolean }) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={{ top: 5, bottom: 5 }}
      style={({ pressed }) => [
        styles.chip,
        filled ? { backgroundColor: palette.accent, borderColor: palette.accent } : { backgroundColor: palette.surface, borderColor: palette.lineStrong },
        { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 },
      ]}>
      <Text style={[styles.label, { color: filled ? palette.accentInk : palette.ink }]}>{label}</Text>
    </Pressable>
  );
}

export function Answers({ choices, chat, locked }: { choices: ChatChoice[]; chat: Chat; locked: boolean }) {
  return (
    <View style={styles.answers}>
      {choices.map((item) => {
        if (item.choice !== undefined) return <Chip key={item.choice} label={item.label} filled={isSuggested(item)} disabled={locked} onPress={() => void chat.choose(item.choice, item.label)} />;
        const tab = tabFor(item.href);
        return <Chip key={item.href} label={tab ? item.label : `${item.label} ↗`} disabled={locked} onPress={() => (tab ? router.navigate(tab) : void Linking.openURL(`${API_URL}${item.href}`).catch(() => undefined))} />;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 34, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 13, paddingVertical: 7, borderWidth: 1, borderRadius: Corners.pill },
  label: { fontSize: 14, lineHeight: 18, fontWeight: '500' },
});
