import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/money/parts';
import type { Chat } from '@/lib/chat-store';
import type { Extras } from '@/lib/message-view';
import type { ChatMessage, TeamAnnouncement, UpdateIcon } from '@/lib/thread';
import { usePalette } from '@/lib/use-palette';

/** The Sunday letter's card: the week at a glance. */
export function WeeklyCard({ card }: { card: NonNullable<Extras['weekly']> }) {
  const palette = usePalette();
  return (
    <Card style={styles.weekly}>
      <Text style={[styles.week, { color: palette.muted }]}>{card.weekOf}</Text>
      <Text accessibilityRole="header" style={[styles.weekTitle, { color: palette.ink }]}>
        {card.title}
      </Text>
      {card.rows.map((row, index) => (
        <View key={row.label} accessible style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.line }]}>
          <Text style={[styles.rowText, { color: palette.muted }]}>{row.label}</Text>
          <Text style={[styles.rowText, styles.value, { color: palette.ink }]}>{row.value}</Text>
        </View>
      ))}
    </Card>
  );
}

const ICONS: Record<UpdateIcon, SFSymbol> = {
  sparkle: 'sparkles', chat: 'ellipsis.bubble.fill', budgets: 'chart.pie.fill', bell: 'bell.fill', bolt: 'bolt.fill', wallet: 'wallet.pass.fill',
  coins: 'centsign.circle.fill', 'piggy-bank': 'banknote.fill', 'chart-up': 'chart.line.uptrend.xyaxis', lock: 'lock.fill', phone: 'iphone', sliders: 'slider.horizontal.3',
};

/** A post from the team, or a What's new with its updates. After Got it the button goes and Alfred asks if there's anything to log. */
export function AnnouncementCard({ message: { id, text }, note, chat, locked }: { message: ChatMessage; note: TeamAnnouncement; chat: Chat; locked: boolean }) {
  const palette = usePalette();
  const [state, setState] = useState<'open' | 'busy' | 'failed'>('open');
  const { updates } = note;
  const gotIt = async () => {
    setState('busy');
    setState((await chat.gotIt(id)) ? 'open' : 'failed');
  };
  return (
    <Card style={styles.announcement}>
      <View style={[styles.picture, { backgroundColor: palette.accentSoft }]}>
        <SymbolView name="sparkles" size={40} tintColor={palette.accent} />
      </View>
      <View style={styles.body}>
        <Text style={[styles.pill, { color: palette.accentInk, backgroundColor: palette.accent }]}>New</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>
          {note.title}
        </Text>
        <Text style={[styles.text, { color: palette.muted }]}>{updates?.length ? (updates.length === 1 ? '1 update' : `${updates.length} updates`) : text}</Text>
        {updates?.length ? (
          <View style={styles.updates}>
            {updates.map((update, index) => (
              <View key={index} accessible style={styles.update}>
                <View style={[styles.icon, { backgroundColor: palette.accentSoft }]}>
                  <SymbolView name={ICONS[update.icon]} size={18} tintColor={palette.accent} />
                </View>
                <View style={styles.updateWords}>
                  <Text style={[styles.heading, { color: palette.ink }]}>{update.heading}</Text>
                  {update.line ? <Text style={[styles.line, { color: palette.muted }]}>{update.line}</Text> : null}
                </View>
              </View>
            ))}
          </View>
        ) : null}
        {note.gotIt ? null : (
          <View style={styles.gotIt}>
            <Button compact title="Got it" busy={state === 'busy'} disabled={locked} onPress={gotIt} />
          </View>
        )}
        {state === 'failed' ? (
          <Text accessibilityRole="alert" style={[styles.failed, { color: palette.muted }]}>
            That didn’t go through. Try again.
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  weekly: { alignSelf: 'stretch', maxWidth: 360, padding: 16, borderRadius: 24 },
  week: { fontSize: 13, lineHeight: 18 },
  weekTitle: { marginTop: 2, marginBottom: 8, fontSize: 20, lineHeight: 28, fontWeight: '700', letterSpacing: -0.4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, paddingVertical: 10 },
  rowText: { flexShrink: 1, fontSize: 14, lineHeight: 20 },
  value: { fontWeight: '600', textAlign: 'right' },
  announcement: { alignSelf: 'stretch', maxWidth: 360 },
  picture: { height: 120, alignItems: 'center', justifyContent: 'center' },
  body: { alignItems: 'flex-start', gap: 8, padding: 16 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden', fontSize: 12, lineHeight: 16, fontWeight: '600' },
  title: { fontSize: 18, lineHeight: 24, fontWeight: '600', letterSpacing: -0.1 },
  text: { fontSize: 15, lineHeight: 21 },
  updates: { alignSelf: 'stretch', gap: 12, marginTop: 4 },
  update: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  icon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  updateWords: { flex: 1 },
  heading: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
  line: { fontSize: 14, lineHeight: 19 },
  gotIt: { alignSelf: 'stretch', marginTop: 4 },
  failed: { fontSize: 13, fontWeight: '600' },
});
