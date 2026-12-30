import { StyleSheet, Switch, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Problem } from '@/components/money/form';
import { RowLine } from '@/components/money/parts';
import { BottomSheet } from '@/components/money/sheet';
import { SymbolView } from '@/components/symbol';
import { Corners } from '@/constants/theme';
import { alertRows, type AppSettings, type PhoneAlerts, type Switch as SwitchKey } from '@/lib/settings-view';
import { usePalette } from '@/lib/use-palette';

/** What this phone allows, from lib/push.ts. `state` is null until it's known. */
export type Phone = { state: PhoneAlerts | null; busy: boolean; change: (on: boolean) => Promise<unknown>; openSettings: () => void };

export function AlertsSheet({ open, settings, phone, problem, onSwitch, onClose }: {
  open: boolean;
  settings: AppSettings;
  phone: Phone | null;
  problem: string | null;
  onSwitch: (key: SwitchKey, on: boolean) => void;
  onClose: () => void;
}) {
  const palette = usePalette();
  return (
    <BottomSheet open={open} title="Alerts" onClose={onClose}>
      {phone?.state ? <ThisPhone phone={phone} state={phone.state} /> : null}
      <View>
        {alertRows(settings, phone?.state ?? null).map((row, index) => (
          <View key={row.key}>
            {index ? <RowLine inset={0} /> : null}
            <View style={styles.row}>
              <View style={styles.words}>
                <Text style={[styles.label, { color: row.disabled ? palette.muted : palette.ink }]}>{row.label}</Text>
                <Text style={[styles.detail, { color: palette.muted }]}>{row.detail}</Text>
              </View>
              <Switch
                value={row.on}
                disabled={row.disabled}
                trackColor={{ true: palette.accent }}
                accessibilityLabel={row.label}
                accessibilityHint={row.detail}
                onValueChange={(on) => onSwitch(row.key, on)}
              />
            </View>
          </View>
        ))}
      </View>
      {problem ? <Problem text={problem} /> : null}
    </BottomSheet>
  );
}

function ThisPhone({ phone, state }: { phone: Phone; state: PhoneAlerts }) {
  const palette = usePalette();
  if (state === 'blocked') {
    return (
      <View style={[styles.phone, styles.blocked, { backgroundColor: palette.surface2 }]}>
        <View style={styles.told}>
          <SymbolView name="bell.slash" size={20} tintColor={palette.muted} style={styles.bell} />
          <View style={styles.words}>
            <Text style={[styles.strong, { color: palette.ink }]}>Your iPhone is blocking Alfred</Text>
            <Text style={[styles.detail, styles.gap, { color: palette.muted }]}>Allow notifications in iPhone Settings, then come back here.</Text>
          </View>
        </View>
        <Button title="Open iPhone Settings" onPress={phone.openSettings} />
      </View>
    );
  }
  const on = state === 'allowed';
  return (
    <View style={[styles.phone, styles.told, styles.middle, { backgroundColor: palette.surface2 }]}>
      <SymbolView name={on ? 'bell' : 'bell.slash'} size={20} tintColor={on ? palette.accent : palette.muted} style={styles.bell} />
      <View style={styles.words}>
        <Text style={[styles.strong, styles.tight, { color: palette.ink }]}>Notifications on this iPhone</Text>
        <Text style={[styles.detail, { color: palette.muted }]}>{on ? 'Check-ins and payments' : 'Check-ins wait in the app'}</Text>
      </View>
      <Switch value={on} disabled={phone.busy} trackColor={{ true: palette.accent }} accessibilityLabel="Notifications on this iPhone" onValueChange={(next) => void phone.change(next).catch(() => undefined)} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 65, paddingVertical: 10 },
  words: { flex: 1 },
  label: { fontSize: 17, lineHeight: 22 },
  strong: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  tight: { fontSize: 16 },
  detail: { fontSize: 14, lineHeight: 19 },
  gap: { marginTop: 2 },
  phone: { marginHorizontal: -6, borderRadius: Corners.card, borderCurve: 'continuous', padding: 14 },
  told: { flexDirection: 'row', gap: 10 },
  middle: { alignItems: 'center' },
  blocked: { gap: 14 },
  bell: { width: 22, height: 22 },
});
