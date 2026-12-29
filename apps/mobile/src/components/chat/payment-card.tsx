import type { SFSymbol } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, FadeOut, useAnimatedStyle, useSharedValue, withTiming, ZoomIn } from 'react-native-reanimated';

import { AlfredRow, Bubble, Words } from '@/components/chat/bubble';
import { Answers } from '@/components/chat/chips';
import { Card } from '@/components/money/parts';
import { SymbolView } from '@/components/symbol';
import { motionReduced } from '@/lib/accessibility';
import { categoryLook, type CategoryTone } from '@/lib/category-look';
import type { Chat } from '@/lib/chat-store';
import type { MessageView } from '@/lib/message-view';
import { cardChoices, choiceLook, stackWords, type PaymentCard } from '@/lib/payment-card';
import { usePalette, useTones } from '@/lib/use-palette';

export type PaymentTarget = { mode: 'answer' | 'change'; id: string } | { mode: 'all'; ids: string[]; id: string | null };

type Look = { tone: CategoryTone; icon: SFSymbol };

export function lookOf(card: PaymentCard): Look {
  if (card.kind === 'between') return { tone: 'invest', icon: 'arrow.left.arrow.right' };
  if (card.kind === 'in') return { tone: 'income', icon: 'arrow.down.to.line' };
  return card.category ? (choiceLook(card.category) ?? categoryLook(card.category)) : { tone: 'other', icon: 'creditcard' };
}

export function Disc({ look, size, faded = false }: { look: Look; size: number; faded?: boolean }) {
  const tone = useTones()[look.tone];
  const palette = usePalette();
  return (
    <View style={[styles.disc, { width: size, height: size, borderRadius: size / 2, backgroundColor: faded ? palette.surface2 : tone.bg }]}>
      <SymbolView name={look.icon} size={size * 0.46} tintColor={faded ? palette.faint : tone.fg} />
    </View>
  );
}

const STATUS = { logged: 'Logged', pending: 'Pending', removed: 'Removed' } as const;

/** Cards that have already come in once, so scrolling back to one doesn't play it again. */
const seen = new Set<string>();

function useArrival(id: string, justArrived: boolean): boolean {
  const [arrives] = useState(() => {
    const first = justArrived && !seen.has(id) && !motionReduced();
    seen.add(id);
    return first;
  });
  return arrives;
}

/** Whether this has been anything else since it came on screen. */
function useChanged(now: string): boolean {
  const [last, setLast] = useState(now);
  const [changed, setChanged] = useState(false);
  if (now !== last) {
    setLast(now);
    setChanged(true);
  }
  return changed;
}

export function PaymentRow({ view, chat, locked, onOpen }: { view: Extract<MessageView, { kind: 'payment' }>; chat: Chat; locked: boolean; onOpen: (target: PaymentTarget) => void }) {
  const palette = usePalette();
  const { card, waiting } = view;
  const arrives = useArrival(card.id, view.justArrived);
  const count = waiting.length;
  return (
    <View style={styles.row}>
      {count > 1 ? (
        <AlfredRow>
          <Bubble said={stackWords(count)}>
            <Words text={stackWords(count)} />
          </Bubble>
        </AlfredRow>
      ) : null}
      <Animated.View entering={arrives ? FadeInDown.duration(320).easing(Easing.out(Easing.cubic)).withInitialValues({ opacity: 0, transform: [{ translateY: 14 }] }) : undefined}>
        <PaymentCardView view={view} arrives={arrives} chat={chat} locked={locked} onOpen={onOpen} />
        {count > 1 ? <Behind inset={16} /> : null}
        {count > 2 ? <Behind inset={31} /> : null}
      </Animated.View>
      {count > 1 ? (
        <View style={styles.links}>
          <TextLink title={`See all ${count}`} onPress={() => onOpen({ mode: 'all', ids: waiting.map((item) => item.id), id: null })} />
          <TextLink title="Skip this one" onPress={() => chat.skip(card.id)} />
        </View>
      ) : null}
      {view.question ? (
        <View style={styles.question}>
          <Text style={[styles.questionText, { color: palette.muted }]}>{view.question.text}</Text>
          <Answers choices={view.question.choices} chat={chat} locked={locked} />
        </View>
      ) : null}
    </View>
  );
}

function PaymentCardView({ view: { card, trouble }, arrives, chat, locked, onOpen }: { view: Extract<MessageView, { kind: 'payment' }>; arrives: boolean; chat: Chat; locked: boolean; onOpen: (target: PaymentTarget) => void }) {
  const palette = usePalette();
  const removed = card.status === 'removed';
  const ink = removed ? palette.muted : palette.ink;
  const changes = card.canChange && !card.asks;
  const pops = useChanged(`${card.kind}:${card.category}`) && !motionReduced();
  return (
    <Card>
      <Pressable
        accessible
        accessibilityRole={changes ? 'button' : undefined}
        accessibilityLabel={[card.name, card.amount, STATUS[card.status], card.detail].join(', ')}
        accessibilityHint={changes ? 'Changes what it was for' : undefined}
        disabled={!changes || locked}
        onPress={() => onOpen({ mode: 'change', id: card.id })}
        style={({ pressed }) => [styles.payment, pressed && { backgroundColor: palette.surface2 }]}>
        <View style={styles.category}>
          <Animated.View key={`${card.kind}:${card.category}`} entering={pops ? ZoomIn.springify().damping(14).stiffness(220) : undefined}>
            <Disc look={lookOf(card)} size={44} faded={removed} />
          </Animated.View>
          {card.status === 'logged' ? (
            <Animated.View
              key={`tick:${card.category}`}
              entering={pops || arrives ? ZoomIn.springify().damping(12).stiffness(240).delay(pops ? 90 : 240) : undefined}
              style={[styles.tick, { backgroundColor: palette.income, borderColor: palette.surface }]}>
              <SymbolView name="checkmark" size={8} weight="bold" tintColor={palette.surface} />
            </Animated.View>
          ) : null}
        </View>
        <View style={styles.lines}>
          <View style={styles.line}>
            <Text numberOfLines={card.kind === 'between' ? 2 : 1} style={[styles.name, styles.stretch, { color: ink }]}>
              {card.name}
            </Text>
            <Text style={[styles.name, styles.figure, { color: removed ? palette.muted : card.kind === 'in' ? palette.income : palette.ink }, removed && styles.struck]}>{card.amount}</Text>
          </View>
          <View style={styles.line}>
            <Animated.Text key={card.detail} numberOfLines={1} entering={pops ? FadeIn.duration(220) : undefined} style={[styles.small, styles.stretch, { color: palette.muted }]}>
              {card.detail}
            </Animated.Text>
            <Text style={[styles.small, styles.medium, { color: card.status === 'logged' ? palette.income : palette.muted }]}>{STATUS[card.status]}</Text>
          </View>
        </View>
      </Pressable>
      <Fold color={palette.surface2}>
        {card.asks ? <Ask card={card} chat={chat} locked={locked} onMore={() => onOpen({ mode: 'answer', id: card.id })} /> : null}
        {card.fee ? (
          <Note words="Fee, counted as spending">
            <Text style={[styles.small, styles.medium, styles.figure, { color: palette.ink }]}>{card.fee}</Text>
          </Note>
        ) : null}
        {removed ? <Note words="Not in your totals">{card.canPutBack ? <PutBack disabled={locked} onPress={() => chat.putBack(card.id)} /> : null}</Note> : null}
        {card.always ? <AlwaysRow small always={card.always} disabled={locked} onChange={(on) => void chat.setAlways(card.id, on)} /> : null}
        {trouble ? (
          <Text accessibilityRole="alert" style={[styles.small, styles.medium, styles.trouble, { color: palette.danger }]}>
            {trouble}
          </Text>
        ) : null}
      </Fold>
    </Card>
  );
}

function Ask({ card, chat, locked, onMore }: { card: PaymentCard; chat: Chat; locked: boolean; onMore: () => void }) {
  const palette = usePalette();
  const { shown, more } = cardChoices(card.direction);
  return (
    <Animated.View exiting={motionReduced() ? undefined : FadeOut.duration(120)} style={styles.ask}>
      <Text style={[styles.small, styles.medium, { color: palette.muted }]}>What was it for?</Text>
      <View style={styles.choices}>
        {shown.map((choice) => (
          <ChoiceChip key={choice} label={choice} look={chipLook(choice, card)} disabled={locked} onPress={() => void chat.file(card.id, choice)} />
        ))}
        {more ? <ChoiceChip label="More" look={{ tone: 'other', icon: 'ellipsis' }} disabled={locked} onPress={onMore} /> : null}
      </View>
    </Animated.View>
  );
}

/** Kinds of money in are told apart by their icons, not by colour. */
function chipLook(choice: string, { direction }: PaymentCard): Look | null {
  const look = choiceLook(choice);
  return look && direction === 'in' ? { ...look, tone: 'other' } : look;
}

function ChoiceChip({ label, look, disabled, onPress }: { label: string; look: Look | null; disabled: boolean; onPress: () => void }) {
  const palette = usePalette();
  const tones = useTones();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={{ top: 7, bottom: 7, left: 3, right: 3 }}
      style={({ pressed }) => [styles.chip, { backgroundColor: pressed ? palette.accentSoft : palette.surface, borderColor: pressed ? palette.accentLine : palette.line, opacity: disabled ? 0.45 : 1 }]}>
      {look ? <SymbolView name={look.icon} size={13} weight="medium" tintColor={tones[look.tone].fg} style={styles.chipIcon} /> : null}
      <Text style={[styles.small, styles.medium, { color: palette.ink }]}>{label}</Text>
    </Pressable>
  );
}

function Note({ words, children }: { words: string; children?: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={styles.note}>
      <Text style={[styles.small, styles.medium, styles.noteWords, { color: palette.ink }]}>{words}</Text>
      {children}
    </View>
  );
}

function PutBack({ disabled, onPress }: { disabled: boolean; onPress: () => Promise<void> }) {
  const palette = usePalette();
  const [busy, setBusy] = useState(false);
  const press = async () => {
    setBusy(true);
    await onPress();
    setBusy(false);
  };
  const off = disabled || busy;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: off, busy }} disabled={off} hitSlop={13} onPress={() => void press()} style={({ pressed }) => ({ opacity: off || pressed ? 0.5 : 1 })}>
      <Text style={[styles.small, styles.link, { color: palette.accent }]}>Put it back</Text>
    </Pressable>
  );
}

/** "Always Food for Chop Bar". The whole row turns the switch. */
export function AlwaysRow({ always, small = false, disabled = false, onChange }: { always: NonNullable<PaymentCard['always']>; small?: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  const palette = usePalette();
  return (
    <Pressable accessible accessibilityRole="switch" accessibilityLabel={always.words} accessibilityHint="Next time, no question" accessibilityState={{ checked: always.on, disabled }} disabled={disabled} onPress={() => onChange(!always.on)} style={small ? styles.note : styles.always}>
      <View style={styles.stretch}>
        <Text style={[small ? styles.small : styles.alwaysWords, styles.medium, { color: palette.ink }]}>{always.words}</Text>
        {small ? null : <Text style={[styles.alwaysNote, { color: palette.muted }]}>Next time, no question</Text>}
      </View>
      <View pointerEvents="none" style={small && styles.smallSwitch}>
        <Switch value={always.on} trackColor={{ true: palette.accent, false: palette.lineStrong }} ios_backgroundColor={palette.lineStrong} style={small && styles.shrunk} />
      </View>
    </Pressable>
  );
}

/** Takes the height of what's inside, and glides to it when that changes. */
function Fold({ color, children }: { color: string; children: ReactNode }) {
  const height = useSharedValue(-1);
  const fold = useAnimatedStyle(() => (height.get() < 0 ? {} : { height: height.get() }));
  return (
    <Animated.View style={[styles.fold, { backgroundColor: color }, fold]}>
      <View
        onLayout={({ nativeEvent }) => {
          const next = nativeEvent.layout.height;
          height.set(height.get() < 0 || motionReduced() ? next : withTiming(next, { duration: 260, easing: Easing.out(Easing.cubic) }));
        }}>
        {children}
      </View>
    </Animated.View>
  );
}

function Behind({ inset }: { inset: number }) {
  const palette = usePalette();
  return <View style={[styles.behind, { marginHorizontal: inset, backgroundColor: palette.surface, borderColor: palette.line }]} />;
}

function TextLink({ title, onPress }: { title: string; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable accessibilityRole="button" hitSlop={12} onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
      <Text style={[styles.link, styles.stackLink, { color: palette.accent }]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { gap: 14 },
  disc: { alignItems: 'center', justifyContent: 'center' },
  payment: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 14, paddingRight: 16 },
  category: { width: 44, height: 44 },
  tick: { position: 'absolute', left: 28, top: 28, width: 18, height: 18, borderRadius: 9, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  lines: { flex: 1, gap: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stretch: { flex: 1 },
  name: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  figure: { fontVariant: ['tabular-nums'] },
  struck: { textDecorationLine: 'line-through' },
  small: { fontSize: 13, lineHeight: 18 },
  medium: { fontWeight: '500' },
  fold: { overflow: 'hidden' },
  ask: { gap: 10, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 14 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 9, paddingRight: 11, borderWidth: 1, borderRadius: 15 },
  chipIcon: { width: 15, height: 14 },
  note: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  noteWords: { flexShrink: 1 },
  always: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  alwaysWords: { fontSize: 16, lineHeight: 22 },
  alwaysNote: { fontSize: 14, lineHeight: 19 },
  smallSwitch: { width: 40, height: 24, alignItems: 'center', justifyContent: 'center' },
  shrunk: { transform: [{ scale: 0.78 }] },
  trouble: { paddingHorizontal: 14, paddingVertical: 12 },
  behind: { height: 9, borderWidth: StyleSheet.hairlineWidth, borderTopWidth: 0, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  links: { minHeight: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  link: { fontWeight: '600' },
  stackLink: { fontSize: 15, lineHeight: 20 },
  question: { gap: 10 },
  questionText: { fontSize: 15, lineHeight: 21 },
});
