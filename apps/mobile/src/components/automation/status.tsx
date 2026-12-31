import type { SFSymbol } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from 'react-native';

import { AiPermissionSheet } from '@/components/ai/permission-sheet';
import { TextsToAlfred } from '@/components/art/texts-to-alfred';
import { FixSteps, OpenShortcuts, ShortcutsFix } from '@/components/automation/fix';
import { LastPayment } from '@/components/automation/logged-cards';
import { forgetSetup, openSetup } from '@/components/automation/progress';
import { connect, readCurrency, turnOff } from '@/components/automation/server';
import { AutomationSetup } from '@/components/automation/setup';
import { useLoggingTrouble } from '@/components/automation/trouble';
import { Button } from '@/components/button';
import { Problem } from '@/components/money/form';
import { ConfirmSheet, Sheet } from '@/components/money/sheet';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import { giveAiPermission } from '@/lib/ai-permission';
import { useAuth } from '@/lib/auth';
import { hasPictures } from '@/lib/automation';
import { automationStatus, letAiRead, statusWords, type Status } from '@/lib/automation-view';
import type { LoggingTrouble } from '@/lib/logging-trouble';
import { usePalette } from '@/lib/use-palette';
import { useEdit } from '@/lib/write';

type Load = { status: 'loading' } | { status: 'ready'; shows: Status } | { status: 'error'; text: string };

async function readStatus(ownerId: string, { read }: LoggingTrouble): Promise<Load> {
  const [{ server, phone }, currency] = await Promise.all([read(), readCurrency()]);
  if (!server.ok) return { status: 'error', text: server.text };
  if (!currency) return { status: 'error', text: 'Automated logging could not be loaded.' };
  return { status: 'ready', shows: automationStatus(server.body, phone, openSetup(ownerId), currency) };
}

export function AutomationStatus({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ownerId = useAuth().session?.user.id;
  const [fixing, setFixing] = useState(false);
  const cards = fixing && !hasPictures;
  const stop = () => setFixing(false);
  return (
    <Sheet
      open={open && !!ownerId}
      title="Automated logging"
      onClose={onClose}
      onDismissed={stop}
      leading={cards ? { title: 'Back', onPress: stop } : undefined}
      footer={cards ? <OpenShortcuts /> : undefined}>
      {cards ? (
        <View style={styles.fix}>
          <FixSteps />
        </View>
      ) : ownerId ? (
        <Overview key={ownerId} ownerId={ownerId} onFix={() => setFixing(true)} />
      ) : null}
      <ShortcutsFix open={fixing && hasPictures} onClose={stop} />
    </Sheet>
  );
}

function Overview({ ownerId, onFix }: { ownerId: string; onFix: () => void }) {
  const palette = usePalette();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [setup, setSetup] = useState<'closed' | 'open' | 'again'>('closed');
  const [turningOff, setTurningOff] = useState(false);
  const [asking, setAsking] = useState(false);
  const { edit, run, reset } = useEdit();
  const trouble = useLoggingTrouble();

  useEffect(() => {
    let live = true;
    const read = () => void readStatus(ownerId, trouble).then((next) => live && setLoad((shown) => (next.status === 'error' && shown.status === 'ready' ? shown : next)));
    read();
    const back = AppState.addEventListener('change', (state) => state === 'active' && read());
    return () => {
      live = false;
      back.remove();
    };
  }, [ownerId, trouble]);

  const refresh = () => readStatus(ownerId, trouble).then(setLoad);

  if (load.status === 'loading') return <ActivityIndicator style={styles.loading} color={palette.accent} accessibilityLabel="Loading" />;
  if (load.status === 'error') {
    return (
      <View style={styles.loading}>
        <Text style={[styles.line, { color: palette.muted }]}>{load.text}</Text>
        <Button title="Try again" kind="plain" onPress={() => void refresh()} />
      </View>
    );
  }

  const { shows } = load;
  const unfit = shows.kind === 'unfit';
  const isSetUp = unfit ? shows.on : shows.kind !== 'off';
  const { picture, title, line } = statusWords(shows, new Date());

  function closeSetup() {
    setSetup('closed');
    void refresh();
  }

  function fix() {
    if (shows.kind !== 'problem') return;
    if (shows.fix === 'shortcuts') onFix();
    else if (shows.fix === 'again') setSetup('again');
    else void run(connect).then((done) => done && refresh());
  }

  function agree() {
    setAsking(false);
    void giveAiPermission().then(refresh);
  }

  async function off() {
    const done = await run(turnOff);
    if (!done) return;
    forgetSetup();
    setTurningOff(false);
    setLoad({ status: 'ready', shows: unfit ? { kind: 'unfit', on: false } : { kind: 'off' } });
  }

  return (
    <View style={styles.page}>
      <TextsToAlfred state={picture} />
      <View accessible style={styles.words}>
        <Text style={[styles.title, { color: palette.ink }]}>{title}</Text>
        <Text style={[styles.line, { color: palette.muted }]}>{line}</Text>
      </View>
      {shows.kind === 'on' && shows.payment ? <LastPayment payment={shows.payment} /> : null}
      {edit.status === 'failed' && !turningOff ? <Problem text={edit.text} /> : null}
      {shows.kind === 'problem' ? <Button title="Fix it" busy={edit.status === 'saving' && !turningOff} onPress={fix} /> : null}
      {shows.kind === 'needs_ai' ? <Button title={letAiRead(shows.texts)} onPress={() => setAsking(true)} /> : null}
      {shows.kind === 'off' ? <Button title="Set it up" onPress={() => setSetup('open')} /> : null}
      {isSetUp ? (
        <View style={[styles.rows, { backgroundColor: palette.surface2 }]}>
          {unfit ? null : (
            <>
              <Row icon="arrow.clockwise" label="Set up again" onPress={() => setSetup('again')} />
              <View style={[styles.rule, { backgroundColor: palette.sheetLine }]} />
            </>
          )}
          <Row
            icon="power"
            label="Turn off"
            onPress={() => {
              reset();
              setTurningOff(true);
            }}
          />
        </View>
      ) : null}
      <AutomationSetup open={setup !== 'closed'} again={setup === 'again'} onClose={closeSetup} />
      <AiPermissionSheet open={asking} onAgree={agree} onClose={() => setAsking(false)} />
      <ConfirmSheet
        open={turningOff}
        title="Turn off automated logging?"
        text="Alfred stops taking payment texts. Delete the automation in the Shortcuts app on your iPhone too."
        confirm="Turn off"
        busy={edit.status === 'saving'}
        problem={edit.status === 'failed' ? edit.text : null}
        onConfirm={() => void off()}
        onClose={() => {
          reset();
          setTurningOff(false);
        }}
      />
    </View>
  );
}

function Row({ icon, label, onPress }: { icon: SFSymbol; label: string; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.5 : 1 }]}>
      <View style={styles.icon}>
        <SymbolView name={icon} size={18} weight="medium" tintColor={palette.ink} />
      </View>
      <Text style={[styles.label, { color: palette.ink }]}>{label}</Text>
      <SymbolView name="chevron.right" size={12} weight="semibold" tintColor={palette.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { gap: 18, paddingTop: 4 },
  loading: { paddingVertical: 80, gap: 12 },
  fix: { gap: 28, paddingTop: 6 },
  words: { gap: 4 },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '700', textAlign: 'center' },
  line: { fontSize: 15, lineHeight: 20, textAlign: 'center' },
  rows: { borderRadius: Corners.card, borderCurve: 'continuous', overflow: 'hidden' },
  rule: { height: StyleSheet.hairlineWidth, marginLeft: 51 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 54, paddingLeft: 16, paddingRight: 14 },
  icon: { width: 21, alignItems: 'center' },
  label: { flex: 1, fontSize: 17, lineHeight: 22 },
});
