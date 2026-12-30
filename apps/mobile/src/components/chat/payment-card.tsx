import type { SFSymbol } from 'expo-symbols';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, FadeIn, FadeInDown, FadeOut, useAnimatedStyle, useSharedValue, withSpring, withTiming, ZoomIn, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { AlfredRow, Bubble, Words } from '@/components/chat/bubble';
import { Answers } from '@/components/chat/chips';
import { Card } from '@/components/money/parts';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import { motionReduced } from '@/lib/accessibility';
import { categoryLook, type CategoryTone } from '@/lib/category-look';
import type { Chat } from '@/lib/chat-store';
import type { MessageView, PaymentView } from '@/lib/message-view';
import { cardChoices, choiceLook, pile, stackWords, type PaymentCard } from '@/lib/payment-card';
import { usePalette, useTones } from '@/lib/use-palette';

export type PaymentTarget = { mode: 'answer' | 'change'; id: string };

type Look = { tone: CategoryTone; icon: SFSymbol };

function lookOf(card: PaymentCard): Look {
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

/** What each card last showed, so one that leaves the deck as it's answered still plays its change. */
const looks = new Map<string, string>();

/** Whether this has been anything else since it came on screen. */
function useChanged(id: string, now: string): boolean {
  const [last, setLast] = useState(() => looks.get(id) ?? now);
  const [changed, setChanged] = useState(false);
  if (now !== last) {
    setLast(now);
    setChanged(true);
  }
  useEffect(() => {
    looks.set(id, now);
  }, [id, now]);
  return changed;
}

type Handlers = { chat: Chat; locked: boolean; onOpen: (target: PaymentTarget) => void };

export function PaymentRow({ view, ...handlers }: { view: Extract<MessageView, { kind: 'payment' }> } & Handlers) {
  const palette = usePalette();
  const count = view.waiting.length;
  return (
    <View style={styles.row}>
      {count ? (
        <>
          <AlfredRow>
            <Bubble said={stackWords(count)}>
              <Words text={stackWords(count)} />
            </Bubble>
          </AlfredRow>
          <Deck payments={view.waiting} {...handlers} />
        </>
      ) : (
        <PaymentCardView payment={view} {...handlers} />
      )}
      {view.question ? (
        <View style={styles.question}>
          <Text style={[styles.questionText, { color: palette.muted }]}>{view.question.text}</Text>
          <Answers choices={view.question.choices} chat={handlers.chat} locked={handlers.locked} />
        </View>
      ) : null}
    </View>
  );
}

/** How far each card under the top one shows below it. */
const PEEK = 13;
const SHOWN_UNDER = 2;
const FLICK = 600;

/** A pile of cards. Swiping the top one either way puts it at the back. */
function Deck({ payments, ...handlers }: { payments: PaymentView[] } & Handlers) {
  const { width } = useWindowDimensions();
  const [turned, setTurned] = useState<readonly string[]>([]);
  const pull = useSharedValue(0);
  const tall = useSharedValue(-1);
  const heights = useRef(new Map<string, number>());
  const count = payments.length;
  const order = pile(payments.map(({ card }) => card.id), turned);
  const top = order[0];
  const size = useAnimatedStyle(() => (tall.get() < 0 ? {} : { height: tall.get() }));

  useEffect(() => {
    const next = heights.current.get(top);
    if (next !== undefined) tall.set(motionReduced() ? next : withTiming(next, { duration: SETTLE, easing: Easing.out(Easing.cubic) }));
  }, [top, tall]);

  const measured = (id: string, height: number) => {
    heights.current.set(id, height);
    if (id === top) tall.set(height);
  };
  const turn = (id: string) => setTurned((ids) => [...ids.filter((other) => other !== id), id]);

  return (
    <GestureHandlerRootView style={{ paddingBottom: PEEK * Math.min(count - 1, SHOWN_UNDER) }}>
      <Animated.View style={size}>
        {payments.map((payment) => {
          const { id } = payment.card;
          const index = order.indexOf(id);
          // The last two may still be on their way to the back.
          if (index > SHOWN_UNDER && index < count - 2) return null;
          return (
            <Piled key={id} index={index} count={count} width={width} pull={pull} onTurn={() => turn(id)} onHeight={(height) => measured(id, height)}>
              <PaymentCardView payment={payment} place={`${payments.indexOf(payment) + 1} of ${count}`} onNext={() => turn(id)} {...handlers} />
            </Piled>
          );
        })}
      </Animated.View>
    </GestureHandlerRootView>
  );
}

const SETTLE = 260;

/** One card in the pile, `index` cards from the top. */
function Piled({ index, count, width, pull, onTurn, onHeight, children }: { index: number; count: number; width: number; /** How far the top card has been pulled away, from 0 to 1. */ pull: SharedValue<number>; onTurn: () => void; onHeight: (height: number) => void; children: ReactNode }) {
  const palette = usePalette();
  const [leaving, setLeaving] = useState(false);
  const x = useSharedValue(0);
  const depth = useSharedValue(index);
  const shown = useSharedValue(1);

  useEffect(() => {
    if (leaving) return;
    if (Math.abs(x.get()) > width / 2) {
      // It has flown off. Slip it in at the back.
      x.set(0);
      depth.set(index);
      shown.set(0);
      shown.set(withTiming(1, { duration: SETTLE }));
    } else depth.set(motionReduced() ? index : withTiming(index, { duration: SETTLE, easing: Easing.out(Easing.cubic) }));
  }, [index, leaving, width, x, depth, shown]);

  const leave = () => {
    setLeaving(true);
    onTurn();
  };
  const land = () => setLeaving(false);

  const pan = usePanGesture({
    enabled: index === 0 && !leaving,
    activeOffsetX: [-12, 12],
    failOffsetY: [-14, 14],
    onUpdate: ({ translationX }) => {
      'worklet';
      x.set(translationX);
      pull.set(Math.min(Math.abs(translationX) / (width * 0.6), 1));
    },
    onDeactivate: ({ translationX, velocityX, canceled }) => {
      'worklet';
      pull.set(withTiming(0, { duration: SETTLE, easing: Easing.out(Easing.cubic) }));
      const flicked = Math.abs(velocityX) > FLICK && velocityX * translationX > 0;
      if (canceled || (!flicked && Math.abs(translationX) < width * 0.28)) {
        x.set(withSpring(0, { damping: 26, stiffness: 240 }));
        return;
      }
      scheduleOnRN(leave);
      x.set(
        withTiming(Math.sign(translationX) * width * 1.15, { duration: 220, easing: Easing.out(Easing.quad) }, () => {
          scheduleOnRN(land);
        }),
      );
    },
  });

  const placed = useAnimatedStyle(() => {
    const from = x.get() === 0 ? Math.max(depth.get() - pull.get(), 0) : depth.get();
    const under = Math.min(from, SHOWN_UNDER);
    return {
      opacity: shown.get() * Math.max(0, Math.min(1, SHOWN_UNDER + 1 - from)),
      transform: [{ translateX: x.get() }, { translateY: under * PEEK }, { rotate: `${(x.get() / width) * 7}deg` }, { scale: 1 - under * 0.05 }],
    };
  });

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        accessibilityElementsHidden={index !== 0}
        importantForAccessibility={index === 0 ? 'auto' : 'no-hide-descendants'}
        pointerEvents={index === 0 ? 'auto' : 'none'}
        style={[styles.piled, { zIndex: leaving ? count + 1 : count - index }, leaving ? [styles.off, styles.lifted] : index === 0 ? styles.lifted : [styles.under, { backgroundColor: palette.surface, borderColor: palette.lineStrong }], placed]}>
        <View onLayout={({ nativeEvent }) => onHeight(nativeEvent.layout.height)}>{children}</View>
      </Animated.View>
    </GestureDetector>
  );
}

function PaymentCardView({ payment: { card, trouble, justArrived, day }, place, onNext, chat, locked, onOpen }: { payment: PaymentView; /** Where it is in the pile. */ place?: string; onNext?: () => void } & Handlers) {
  const palette = usePalette();
  const removed = card.status === 'removed';
  const ink = removed ? palette.muted : palette.ink;
  const changes = card.canChange && !card.asks;
  const arrives = useArrival(card.id, justArrived);
  const detail = day ? `${day} · ${card.detail}` : card.detail;
  const pops = useChanged(card.id, `${card.kind}:${card.category}`) && !motionReduced();
  return (
    <Animated.View entering={arrives ? FadeInDown.duration(320).easing(Easing.out(Easing.cubic)).withInitialValues({ opacity: 0, transform: [{ translateY: 14 }] }) : undefined}>
      <Card>
        <Pressable
          accessible
          accessibilityRole={changes ? 'button' : undefined}
          accessibilityLabel={[card.name, card.amount, STATUS[card.status], detail, place].filter(Boolean).join(', ')}
          accessibilityHint={changes ? 'Changes what it was for' : undefined}
          accessibilityActions={onNext ? [{ name: 'next', label: 'Next payment' }] : undefined}
          onAccessibilityAction={onNext}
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
              <Animated.Text key={detail} numberOfLines={1} entering={pops ? FadeIn.duration(220) : undefined} style={[styles.small, styles.stretch, { color: palette.muted }]}>
                {detail}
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
    </Animated.View>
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

const styles = StyleSheet.create({
  row: { gap: 14 },
  piled: { transformOrigin: 'bottom' },
  off: { position: 'absolute', top: 0, left: 0, right: 0 },
  lifted: { borderRadius: Corners.card, borderCurve: 'continuous', boxShadow: '0 3px 10px rgba(0, 0, 0, 0.16)' },
  under: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: Corners.card, borderCurve: 'continuous', borderWidth: 1, overflow: 'hidden' },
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
  smallSwitch: { width: 50, height: 24, alignItems: 'center', justifyContent: 'center' },
  shrunk: { alignSelf: 'center', transform: [{ scale: 0.78 }] },
  trouble: { paddingHorizontal: 14, paddingVertical: 12 },
  link: { fontWeight: '600' },
  question: { gap: 10 },
  questionText: { fontSize: 15, lineHeight: 21 },
});
