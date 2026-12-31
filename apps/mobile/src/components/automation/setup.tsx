import { openBrowserAsync } from 'expo-web-browser';
import { useEffect, useEffectEvent, useState } from 'react';
import { AccessibilityInfo, AppState, StyleSheet, Text, View } from 'react-native';

import { AiPermissionSheet } from '@/components/ai/permission-sheet';
import { Alfred } from '@/components/art/alfred';
import { TextsToAlfred } from '@/components/art/texts-to-alfred';
import { LoggedPaymentText, LoggedText } from '@/components/automation/logged-cards';
import { forgetSetup, keepSetup, openSetup } from '@/components/automation/progress';
import { connect, readCurrency, readLogging, readPhone } from '@/components/automation/server';
import { FullPage, Stage, StageTitle } from '@/components/automation/stage';
import { StepCards, TwoTaps } from '@/components/automation/step-cards';
import { Walkthrough } from '@/components/automation/walkthrough';
import { Button } from '@/components/button';
import { Problem } from '@/components/money/form';
import { SymbolView } from '@/components/symbol';
import { Corners, Spacing } from '@/constants/theme';
import { giveAiPermission } from '@/lib/ai-permission';
import { useAuth } from '@/lib/auth';
import { hasPictures, howToSetUp, linkKey, openShortcuts } from '@/lib/automation';
import { automationFits, exampleText, FIX_TAPS, fixCards, lastTry, letAiRead, NEW_SHORTCUT, nextSetup, oneUnit, SETUP_TAPS, setupCards, UNFIT, videoLink, whatArrived, YOUR_SHORTCUT, type LoggedPayment, type Setup, type SetupEvent } from '@/lib/automation-view';
import { usePalette } from '@/lib/use-palette';
import { failed, succeeded } from '@/lib/write';

const CHECK_MS = 3000;
const EXAMPLE_CURRENCY = 'GHS';
const VIDEO = videoLink(process.env.EXPO_PUBLIC_LOGGING_VIDEO_URL);
const NOT_OPENED = 'Shortcuts didn’t open. Open it from your Home Screen, then come back here.';

/** `again` starts over instead of picking up where the person left off. `offered` skips the first page for someone who just said yes to it. */
export function AutomationSetup({ open, onClose, again = false, offered = false }: { open: boolean; onClose: () => void; again?: boolean; offered?: boolean }) {
  const ownerId = useAuth().session?.user.id;
  return (
    <FullPage open={open && !!ownerId} onClose={onClose}>
      {ownerId ? <SetupSteps key={ownerId} ownerId={ownerId} again={again} offered={offered} onClose={onClose} /> : null}
    </FullPage>
  );
}

function SetupSteps({ ownerId, again, offered, onClose }: { ownerId: string; again: boolean; offered: boolean; onClose: () => void }) {
  const [setup, setSetup] = useState<Setup>(() => (again ? { step: 'intro' } : openSetup(ownerId)));
  const [currency, setCurrency] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    void readCurrency().then(setCurrency);
  }, []);

  function send(event: SetupEvent) {
    const next = nextSetup(setup, event);
    setSetup(next);
    setProblem(null);
    if (next.step === 'done' || event.type === 'turned_off') forgetSetup();
    else if (next.step !== 'intro') keepSetup(ownerId, next);
  }

  async function begin() {
    setStarting(true);
    setProblem(null);
    const [own, logging] = await Promise.all([currency ?? readCurrency(), readLogging()]);
    if (own && !automationFits(own)) {
      setStarting(false);
      setCurrency(own);
      return;
    }
    const connected = own && logging.ok ? await connect() : null;
    setStarting(false);
    if (own && logging.ok && connected?.ok) {
      const link = howToSetUp().kind === 'link';
      send({ type: 'begun', currency: own, path: link ? 'one_tap' : 'steps', before: logging.body.lastPayment?.loggedAt ?? null });
      return;
    }
    failed();
    setProblem(!logging.ok ? logging.text : connected && !connected.ok ? connected.text : 'Alfred could not reach the server.');
  }

  const beginOffered = useEffectEvent(() => {
    if (offered && setup.step === 'intro') void begin();
  });
  useEffect(() => {
    const timer = setTimeout(() => beginOffered(), 0);
    return () => clearTimeout(timer);
  }, []);

  async function openAt(url?: string): Promise<boolean> {
    const opened = await openShortcuts(url);
    setProblem(opened ? null : NOT_OPENED);
    return opened;
  }

  async function leave(url?: string) {
    if (await openAt(url)) send({ type: 'left', at: Date.now() });
  }

  async function openPictured(first: boolean): Promise<boolean> {
    if (setup.step === 'fix') return openAt(first ? YOUR_SHORTCUT : undefined);
    const opened = await openAt(first ? NEW_SHORTCUT : undefined);
    if (opened && first) send({ type: 'opened' });
    return opened;
  }

  const problemNote = problem ? <Problem text={problem} /> : null;
  const shown = currency ?? ('currency' in setup ? setup.currency : EXAMPLE_CURRENCY);

  if (setup.step !== 'done' && !automationFits(shown)) {
    return (
      <Stage onClose={onClose} footer={<Button title="Done" onPress={onClose} />}>
        <StageTitle title={UNFIT.title} text={UNFIT.line} />
        <TextsToAlfred state="off" />
      </Stage>
    );
  }

  if (hasPictures && (setup.step === 'steps' || setup.step === 'fix')) {
    const fixing = setup.step === 'fix';
    return (
      <Walkthrough
        key={setup.step}
        taps={fixing ? FIX_TAPS : SETUP_TAPS}
        problem={problemNote}
        started={setup.step === 'steps' && setup.opened}
        onOpen={openPictured}
        onMatches={() => send({ type: 'left', at: Date.now() })}
        onBack={() => send({ type: 'back' })}
        onClose={onClose}
      />
    );
  }

  switch (setup.step) {
    case 'intro':
      return (
        <Stage
          onClose={onClose}
          footer={
            <>
              {problemNote}
              <Button title="Set it up" busy={starting} onPress={() => void begin()} />
              <Button title="Not now" kind="secondary" disabled={starting} onPress={onClose} />
            </>
          }>
          <Intro currency={shown} />
        </Stage>
      );
    case 'one_tap': {
      const route = howToSetUp();
      return (
        <Stage
          onClose={onClose}
          onBack={() => send({ type: 'back' })}
          footer={
            <>
              {problemNote}
              {route.kind === 'link' ? <Button title="Add to Shortcuts" onPress={() => void leave(route.url)} /> : null}
              <Button title="Do it step by step" kind="plain" onPress={() => send({ type: 'by_hand' })} />
            </>
          }>
          <StageTitle title="Connect your texts" text="Two taps and Alfred takes it from there." />
          <TextsToAlfred state="on" />
          <TwoTaps />
        </Stage>
      );
    }
    case 'steps':
      return (
        <Stage
          onClose={onClose}
          onBack={() => send({ type: 'back' })}
          footer={
            <>
              {problemNote}
              <Button title="Open Shortcuts" onPress={() => void leave()} />
              {VIDEO ? <Button title="Watch how" kind="secondary" onPress={() => void openBrowserAsync(VIDEO).catch(() => undefined)} /> : null}
            </>
          }>
          <StageTitle title="Turn it on in Shortcuts" text="You only do this once." />
          <StepCards cards={setupCards(shown)} />
        </Stage>
      );
    case 'fix':
      return (
        <Stage
          onClose={onClose}
          onBack={() => send({ type: 'back' })}
          footer={
            <>
              {problemNote}
              <Button title="Open Shortcuts" onPress={() => void leave()} />
            </>
          }>
          <StageTitle title="Fix it in Shortcuts" text="The automation ran, but sent no text." />
          <StepCards cards={fixCards} />
        </Stage>
      );
    case 'try':
      return <TryIt setup={setup} currency={shown} send={send} onClose={onClose} />;
    case 'done':
      return (
        <Stage onClose={onClose} footer={<Button title="Done" onPress={onClose} />}>
          <AllSet payment={setup.payment} />
        </Stage>
      );
  }
}

function Intro({ currency }: { currency: string }) {
  const palette = usePalette();
  return (
    <>
      <StageTitle title="Want Alfred to log your payment texts for you?" />
      <View style={[styles.example, { backgroundImage: `linear-gradient(165deg, ${palette.heroTop} 8.5%, ${palette.heroBottom} 70.8%)` }]}>
        <View accessible style={[styles.bubble, { backgroundColor: `${palette.heroInk}29` }]}>
          <Text style={[styles.sender, { color: palette.heroMuted }]}>MoMo</Text>
          <Text style={[styles.message, { color: palette.heroInk }]}>{exampleText(currency)}</Text>
        </View>
        <View style={styles.arrow}>
          <SymbolView name="arrow.down" size={18} weight="semibold" tintColor={palette.heroInk} />
        </View>
        <LoggedText from="MoMo text · 1:14 PM" title="Chop Bar" category="Food" amount={`${currency} 45.00`} type="expense" />
      </View>
      <View accessible style={styles.promise}>
        <View style={[styles.lock, { backgroundColor: palette.accentSoft }]}>
          <SymbolView name="lock" size={20} weight="medium" tintColor={palette.accent} />
        </View>
        <View style={styles.promiseWords}>
          <Text style={[styles.promiseTitle, { color: palette.ink }]}>Only payment texts reach Alfred.</Text>
          <Text style={[styles.small, { color: palette.muted }]}>Codes, chats and everything else stay on your phone.</Text>
        </View>
      </View>
    </>
  );
}

function tryWords(ran: ReturnType<typeof lastTry>) {
  if (ran === 'empty') return { title: 'No text came with it', line: 'The automation ran. One setting needs a change.' };
  if (ran === 'skipped') return { title: 'That text wasn’t a payment', line: 'It stayed on your phone. Try a real MoMo or bank text.' };
  if (ran === 'needs_ai') return { title: 'Your text came through', line: 'Alfred needs AI to read it.' };
  return { title: 'Waiting for your payment text', line: 'Keep this screen open, or come back to it after paying.' };
}

function TryIt({ setup, currency, send, onClose }: { setup: Extract<Setup, { step: 'try' | 'fix' }>; currency: string; send: (event: SetupEvent) => void; onClose: () => void }) {
  const palette = usePalette();
  const [ran, setRan] = useState<ReturnType<typeof lastTry>>(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    let live = true;
    let checking = false;
    const check = async () => {
      if (checking || AppState.currentState === 'background') return;
      checking = true;
      const [logging, phone] = await Promise.all([readLogging(), readPhone()]);
      checking = false;
      if (!live) return;
      setRan(lastTry(setup, phone));
      const found = whatArrived(setup, logging.ok ? logging.body : null, phone, Date.now());
      if (!found) return;
      live = false;
      if (found.type === 'heard') {
        void linkKey();
        succeeded();
        AccessibilityInfo.announceForAccessibility('You’re all set. Your text came through.');
      }
      send(found);
    };
    void check();
    const timer = setInterval(() => void check(), CHECK_MS);
    const back = AppState.addEventListener('change', (state) => state === 'active' && void check());
    return () => {
      live = false;
      clearInterval(timer);
      back.remove();
    };
  }, [setup, send]);

  const words = tryWords(ran);

  function later() {
    void linkKey();
    onClose();
  }

  return (
    <Stage
      onClose={onClose}
      onBack={() => send({ type: 'back' })}
      footer={
        <>
          {ran === 'empty' ? <Button title="Fix it" onPress={() => send({ type: 'fix' })} /> : null}
          {ran === 'needs_ai' ? <Button title={letAiRead(1)} onPress={() => setAsking(true)} /> : null}
          {ran === 'empty' || ran === 'needs_ai' ? null : <Button title="See the steps again" kind="secondary" onPress={() => send({ type: 'steps_again' })} />}
          <Button title="I’ll check later" kind="plain" onPress={later} />
        </>
      }>
      <StageTitle title="Now try it with a payment" text={`Send or receive any amount, even ${oneUnit(currency)}. When its text arrives, Alfred will show it here.`} />
      <View style={[styles.waiting, { backgroundColor: palette.surface2 }]}>
        <View style={[styles.outer, { borderColor: palette.lineStrong }]}>
          <View style={[styles.inner, { borderColor: palette.lineStrong }]}>
            <Alfred size={72} />
          </View>
        </View>
        <View accessible style={styles.waitingWords}>
          <Text style={[styles.waitingTitle, { color: palette.ink }]}>{words.title}</Text>
          <Text style={[styles.small, styles.waitingText, { color: palette.muted }]}>
            {words.line}
          </Text>
        </View>
      </View>
      <AiPermissionSheet
        open={asking}
        onAgree={() => {
          setAsking(false);
          setRan(null);
          void giveAiPermission();
        }}
        onClose={() => setAsking(false)}
      />
    </Stage>
  );
}

function AllSet({ payment }: { payment: LoggedPayment | null }) {
  const palette = usePalette();
  return (
    <View style={styles.allSet}>
      <View>
        <View style={[styles.face, { backgroundColor: palette.accentSoft }]}>
          <Alfred size={72} />
        </View>
        <View style={[styles.tick, { backgroundColor: palette.income, borderColor: palette.bg }]}>
          <SymbolView name="checkmark" size={14} weight="bold" tintColor={palette.surface} />
        </View>
      </View>
      <View style={styles.allSetWords}>
        <Text accessibilityRole="header" style={[styles.allSetTitle, { color: palette.ink }]}>
          You’re all set
        </Text>
        <Text style={[styles.message, styles.allSetText, { color: palette.muted }]}>Your text came through. Alfred will log your payments automatically as their texts arrive.</Text>
      </View>
      {payment ? (
        <View style={styles.came}>
          <LoggedPaymentText payment={payment} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  example: { borderRadius: Corners.card, borderCurve: 'continuous', padding: Spacing.three, gap: 12, marginTop: Spacing.one },
  bubble: { borderRadius: Corners.card, borderCurve: 'continuous', borderBottomLeftRadius: Corners.tail, paddingHorizontal: Spacing.three, paddingTop: 12, paddingBottom: 14, gap: 2 },
  sender: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  message: { fontSize: 16, lineHeight: 22 },
  arrow: { height: 22, alignItems: 'center', justifyContent: 'center' },
  promise: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: Spacing.one, marginTop: Spacing.one },
  lock: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  promiseWords: { flex: 1, gap: 2 },
  promiseTitle: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  small: { fontSize: 14, lineHeight: 19 },
  waiting: { minHeight: 300, borderRadius: Corners.card, borderCurve: 'continuous', padding: 20, gap: 20, alignItems: 'center', justifyContent: 'center' },
  outer: { width: 136, height: 136, borderRadius: 68, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  inner: { width: 104, height: 104, borderRadius: 52, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  waitingWords: { gap: Spacing.one, alignItems: 'center' },
  waitingTitle: { fontSize: 17, lineHeight: 22, fontWeight: '600', textAlign: 'center' },
  waitingText: { maxWidth: 250, textAlign: 'center' },
  allSet: { alignItems: 'center', paddingTop: 56, gap: Spacing.three },
  face: { width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center' },
  tick: { position: 'absolute', left: 68, top: 64, width: 32, height: 32, borderRadius: 16, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  allSetWords: { gap: 6, alignItems: 'center' },
  allSetTitle: { fontSize: 26, lineHeight: 32, fontWeight: '700' },
  allSetText: { maxWidth: 346, textAlign: 'center' },
  came: { alignSelf: 'stretch', marginTop: 12 },
});
