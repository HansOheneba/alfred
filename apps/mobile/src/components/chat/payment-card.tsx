import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, FadeOut, useAnimatedStyle, useSharedValue, withTiming, ZoomIn, type SharedValue } from 'react-native-reanimated';

import { AlfredRow, Bubble, Words } from '@/components/chat/bubble';
import { Answers } from '@/components/chat/chips';
import { Card } from '@/components/money/parts';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import { motionReduced } from '@/lib/accessibility';
import { ADD_CATEGORY } from '@/lib/activity-view';
import type { CategoryLook } from '@/lib/category-look';
import type { Chat } from '@/lib/chat-store';
import type { MessageView, PaymentView } from '@/lib/message-view';
import { cardChoices, cardLook, choiceLook, listed, stackWords, type PaymentCard } from '@/lib/payment-card';
import { usePalette, useTones } from '@/lib/use-palette';

export type PaymentTarget = { mode: 'answer' | 'change'; id: string };

export function Disc({ look, size, faded = false }: { look: CategoryLook; size: number; faded?: boolean }) {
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

/** What each card last showed, so one that leaves the list as it's answered still plays its change. */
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
          <WaitingList payments={view.waiting} {...handlers} />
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

/** Every payment waiting for a category, on one card. One is open at a time, and answering it opens the next. */
function WaitingList({ payments, ...handlers }: { payments: PaymentView[] } & Handlers) {
  const palette = usePalette();
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const { shown, more } = listed(payments, all);
  const open = shown.some(({ card }) => card.id === picked) ? picked : shown[0].card.id;
  return (
    <Card>
      {shown.map((payment, index) => {
        const { id } = payment.card;
        return (
          <View key={id} style={index > 0 && [styles.divided, { borderColor: palette.line }]}>
            <Payment payment={payment} onPick={id === open ? undefined : () => setPicked(id)} {...handlers} />
          </View>
        );
      })}
      {more ? (
        <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={({ pressed }) => [styles.more, styles.divided, { borderColor: palette.line }, pressed && { backgroundColor: palette.surface2 }]}>
          <Text style={[styles.small, styles.medium, { color: palette.muted }]}>{`${more} more`}</Text>
          <SymbolView name="chevron.down" size={11} weight="semibold" tintColor={palette.muted} />
        </Pressable>
      ) : null}
    </Card>
  );
}

function PaymentCardView(props: { payment: PaymentView } & Handlers) {
  return (
    <Card>
      <Payment {...props} />
    </Card>
  );
}

/** `onPick` is for one that is closed in a list: it says what's missing, and tapping it opens it. */
function Payment({ payment: { card, trouble, justArrived, day }, onPick, chat, locked, onOpen }: { payment: PaymentView; onPick?: () => void } & Handlers) {
  const palette = usePalette();
  const removed = card.status === 'removed';
  const ink = removed ? palette.muted : palette.ink;
  const press = onPick ?? (card.canChange && !card.asks ? () => onOpen({ mode: 'change', id: card.id }) : undefined);
  const arrives = useArrival(card.id, justArrived);
  const detail = day ? `${day} · ${card.detail}` : card.detail;
  const pops = useChanged(card.id, `${card.kind}:${card.category}`) && !motionReduced();
  return (
    <Animated.View entering={arrives ? FadeInDown.duration(320).easing(Easing.out(Easing.cubic)).withInitialValues({ opacity: 0, transform: [{ translateY: 14 }] }) : undefined}>
      <Pressable
        accessible
        accessibilityRole={press ? 'button' : undefined}
        accessibilityLabel={[card.name, card.amount, STATUS[card.status], detail, onPick && 'no category yet'].filter(Boolean).join(', ')}
        accessibilityHint={onPick ? 'Shows the categories' : press ? 'Changes what it was for' : undefined}
        disabled={!press || (locked && !onPick)}
        onPress={press}
        style={({ pressed }) => [styles.payment, pressed && { backgroundColor: palette.surface2 }]}>
        <View style={styles.category}>
          <Animated.View key={`${card.kind}:${card.category}`} entering={pops ? ZoomIn.springify().damping(14).stiffness(220) : undefined}>
            <Disc look={cardLook(card)} size={44} faded={removed} />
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
            {onPick ? (
              <View style={[styles.tag, { backgroundColor: palette.accentSoft }]}>
                <Text style={[styles.tagText, { color: palette.accent }]}>{ADD_CATEGORY}</Text>
              </View>
            ) : (
              <Text style={[styles.small, styles.medium, { color: card.status === 'logged' ? palette.income : palette.muted }]}>{STATUS[card.status]}</Text>
            )}
          </View>
        </View>
      </Pressable>
      <Fold open={!onPick || trouble !== null} color={palette.surface2}>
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
          <ChoiceChip key={choice} label={choice} look={choiceLook(choice, card.direction)} disabled={locked} onPress={() => void chat.file(card.id, choice)} />
        ))}
        {more ? <ChoiceChip label="More" look={{ tone: 'other', icon: 'ellipsis' }} disabled={locked} onPress={onMore} /> : null}
      </View>
    </Animated.View>
  );
}

function ChoiceChip({ label, look, disabled, onPress }: { label: string; look: CategoryLook; disabled: boolean; onPress: () => void }) {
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
      <SymbolView name={look.icon} size={13} weight="medium" tintColor={tones[look.tone].fg} style={styles.chipIcon} />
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

const glide = (height: SharedValue<number>, to: number) => height.set(height.get() < 0 || motionReduced() ? to : withTiming(to, { duration: 260, easing: Easing.out(Easing.cubic) }));

/** Takes the height of what's inside, or none while it's closed, and glides there when that changes. */
function Fold({ open, color, children }: { open: boolean; color: string; children: ReactNode }) {
  const inside = useSharedValue(-1);
  const height = useSharedValue(open ? -1 : 0);
  // iOS squeezes what's inside to the height it's given, so out of the flow is where it can be measured.
  const [floats, setFloats] = useState(!open);
  const fold = useAnimatedStyle(() => (height.get() < 0 ? {} : { height: height.get() }));

  useEffect(() => {
    if (inside.get() >= 0) glide(height, open ? inside.get() : 0);
  }, [open, inside, height]);

  return (
    <Animated.View accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'} pointerEvents={open ? 'auto' : 'none'} style={[styles.fold, { backgroundColor: color }, fold]}>
      <View
        style={floats && styles.floating}
        onLayout={({ nativeEvent }) => {
          setFloats(true);
          inside.set(nativeEvent.layout.height);
          if (open) glide(height, nativeEvent.layout.height);
        }}>
        {children}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { gap: 14 },
  divided: { borderTopWidth: StyleSheet.hairlineWidth },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44 },
  tag: { borderRadius: Corners.pill, paddingHorizontal: 8, paddingVertical: 1 },
  tagText: { fontSize: 12, lineHeight: 18, fontWeight: '500' },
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
  floating: { position: 'absolute', top: 0, left: 0, right: 0 },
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
