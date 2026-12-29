import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { AutomationStatus } from '@/components/automation/status';
import { Button } from '@/components/button';
import { Problem } from '@/components/money/form';
import { PageScroll } from '@/components/money/screen';
import { useSheet } from '@/components/money/sheet';
import { AccountPage } from '@/components/settings/account-page';
import { AlertsSheet } from '@/components/settings/alerts-sheet';
import { AppearanceSheet } from '@/components/settings/appearance-sheet';
import { CategoriesPage } from '@/components/settings/categories-page';
import { CheckInsCard } from '@/components/settings/check-ins';
import { CurrencyPage } from '@/components/settings/currency-page';
import { FeedbackPage } from '@/components/settings/feedback-page';
import { Chevron, Disc, SettingsRow } from '@/components/settings/rows';
import { StartSheet } from '@/components/settings/start-sheet';
import { TimeSheet } from '@/components/settings/time-sheet';
import { usePhoneAlerts } from '@/components/settings/use-phone-alerts';
import { useLoggingValue, useSettings } from '@/components/settings/use-settings';
import { WhatsNewPage } from '@/components/settings/whats-new-page';
import { useAppearanceChoice } from '@/lib/appearance';
import { useAuth } from '@/lib/auth';
import { capitalised, currencyName, flagFor } from '@/lib/currency';
import { alertsValue, APPEARANCES, checkinFields, labelOf, pickCheckinTime, START_SCREENS, type SettingsPatch, type SlotKey } from '@/lib/settings-view';
import { useStartScreen } from '@/lib/start-screen';
import { usePalette } from '@/lib/use-palette';

type Page = 'account' | 'currency' | 'categories' | 'logging' | 'alerts' | 'appearance' | 'start' | 'news' | 'help';

export default function SettingsScreen() {
  const palette = usePalette();
  const user = useAuth().session?.user;
  const { load, settings, saving, refreshing, refresh, problem, clearProblem, save, reread } = useSettings();
  const logging = useLoggingValue(user?.id ?? '', settings?.currency);
  const phone = usePhoneAlerts(user?.id ?? '');
  const appearance = useAppearanceChoice();
  const start = useStartScreen();
  const timeSheet = useSheet<SlotKey>();
  const [page, setPage] = useState<Page | null>(null);

  const show = (next: Page) => () => {
    clearProblem();
    setPage(next);
  };
  const close = () => setPage(null);
  const patch = (change: SettingsPatch) => save({ kind: 'patch', patch: change });
  const covered = page !== null || timeSheet.open;
  const email = settings?.email || user?.email || '';
  const flag = settings && flagFor(settings.currency);
  const money = settings && capitalised(currencyName(settings.currency));

  return (
    <PageScroll
      title="Settings"
      refreshing={refreshing}
      onRefresh={() => {
        void refresh();
        logging.reread();
      }}>
      <View style={styles.page}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Account, ${settings?.name || email}`}
          onPress={show('account')}
          style={({ pressed }) => [styles.profile, pressed && { backgroundColor: palette.surface2 }]}>
          <Disc icon="person" size={44} accent />
          <View style={styles.who}>
            {settings ? <Text style={[styles.name, { color: settings.name ? palette.ink : palette.accent }]}>{settings.name || 'Add your name'}</Text> : null}
            <Text numberOfLines={1} style={[styles.email, { color: palette.muted }]}>
              {email}
            </Text>
          </View>
          <Chevron />
        </Pressable>
        {settings ? (
          <CheckInsCard
            settings={settings}
            onSave={(change) => void patch(change)}
            onTime={(slot) => {
              clearProblem();
              timeSheet.show(slot);
            }}
          />
        ) : load.status === 'error' ? (
          <View style={styles.failed}>
            <Problem text={load.text} />
            <Button title="Try again" kind="plain" busy={refreshing} onPress={() => void refresh()} />
          </View>
        ) : (
          <ActivityIndicator style={styles.waiting} color={palette.accent} accessibilityLabel="Loading" />
        )}
        {settings && problem && !covered ? <Problem text={problem} /> : null}
        <View>
          {settings ? (
            <>
              <SettingsRow icon="banknote" label="Currency" value={flag ? `${flag} ${money}` : money} spoken={money ?? undefined} onPress={show('currency')} />
              <SettingsRow icon="tag" label="Categories" onPress={show('categories')} />
            </>
          ) : null}
          {logging.value !== null ? <SettingsRow icon="text.bubble" label="Automated logging" value={logging.value} onPress={show('logging')} /> : null}
          {settings ? <SettingsRow icon="bell" label="Alerts" value={alertsValue(settings, phone?.state ?? null)} onPress={show('alerts')} /> : null}
          <SettingsRow icon="moon" label="Appearance" value={labelOf(APPEARANCES, appearance)} onPress={show('appearance')} />
          <SettingsRow icon="house" label="Start screen" value={labelOf(START_SCREENS, start)} onPress={show('start')} />
          <SettingsRow icon="bolt" label="What’s new" onPress={show('news')} />
          <SettingsRow icon="info.circle" label="Help and feedback" onPress={show('help')} />
        </View>
      </View>
      {settings ? (
        <>
          <TimeSheet
            open={timeSheet.open}
            slot={timeSheet.item ?? 'morning'}
            checkins={settings.checkins}
            saving={saving}
            problem={problem}
            onSave={(time) => patch(pickCheckinTime(checkinFields(settings.checkins), timeSheet.item ?? 'morning', time))}
            onClose={timeSheet.close}
            onDismissed={timeSheet.dismissed}
          />
          <CurrencyPage open={page === 'currency'} current={settings.currency} saving={saving} problem={problem} onSave={(currency) => patch({ currency })} onClose={close} />
          <AlertsSheet open={page === 'alerts'} settings={settings} phone={phone} problem={problem} onSwitch={(key, on) => void save({ kind: 'switch', key, on })} onClose={close} />
        </>
      ) : null}
      <CategoriesPage open={page === 'categories'} onClose={close} />
      <AutomationStatus
        open={page === 'logging'}
        onClose={() => {
          close();
          logging.reread();
        }}
      />
      <AppearanceSheet open={page === 'appearance'} onClose={close} />
      <StartSheet open={page === 'start'} onClose={close} />
      <WhatsNewPage open={page === 'news'} onClose={close} />
      <FeedbackPage open={page === 'help'} onClose={close} />
      <AccountPage open={page === 'account'} settings={settings} email={email} problem={problem} onName={(preferredName) => void patch({ preferredName })} onChanged={() => void reread()} onClose={close} />
    </PageScroll>
  );
}

const styles = StyleSheet.create({
  page: { gap: 14 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 4, borderRadius: 12 },
  who: { flex: 1 },
  name: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  email: { fontSize: 14, lineHeight: 19 },
  waiting: { paddingVertical: 80 },
  failed: { gap: 8, paddingVertical: 32 },
});
