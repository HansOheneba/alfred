import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { AutomationStatus } from '@/components/automation/status';
import { Button } from '@/components/button';
import { Problem } from '@/components/money/form';
import { PageScroll } from '@/components/money/screen';
import { AccountPage } from '@/components/settings/account-page';
import { AiPage } from '@/components/settings/ai-page';
import { AlertsSheet } from '@/components/settings/alerts-sheet';
import { AppearanceSheet } from '@/components/settings/appearance-sheet';
import { CategoriesPage } from '@/components/settings/categories-page';
import { CheckInsSheet } from '@/components/settings/check-ins';
import { CurrencyPage } from '@/components/settings/currency-page';
import { FeedbackPage } from '@/components/settings/feedback-page';
import { Chevron, Disc, PlainGroup, PlainRow } from '@/components/settings/rows';
import { StartSheet } from '@/components/settings/start-sheet';
import { usePhoneAlerts } from '@/components/settings/use-phone-alerts';
import { useLoggingValue, useSettings } from '@/components/settings/use-settings';
import { WhatsNewPage } from '@/components/settings/whats-new-page';
import { Corners } from '@/constants/theme';
import { useAppearanceChoice } from '@/lib/appearance';
import { useAuth } from '@/lib/auth';
import { capitalised, currencyName, flagFor } from '@/lib/currency';
import { alertsValue, APPEARANCES, checkinsValue, labelOf, START_SCREENS, type SettingsPatch } from '@/lib/settings-view';
import { useStartScreen } from '@/lib/start-screen';
import { usePalette } from '@/lib/use-palette';
import { openWebPage } from '@/lib/web-pages';

type Page = 'account' | 'currency' | 'categories' | 'logging' | 'checkins' | 'alerts' | 'appearance' | 'start' | 'news' | 'help' | 'ai';

export default function SettingsScreen() {
  const palette = usePalette();
  const user = useAuth().session?.user;
  const { load, settings, saving, refreshing, refresh, problem, clearProblem, save, reread } = useSettings();
  const logging = useLoggingValue(user?.id ?? '', settings?.currency);
  const phone = usePhoneAlerts(user?.id ?? '');
  const appearance = useAppearanceChoice();
  const start = useStartScreen();
  const [page, setPage] = useState<Page | null>(null);

  const show = (next: Page) => () => {
    clearProblem();
    setPage(next);
  };
  const close = () => setPage(null);
  const patch = (change: SettingsPatch) => save({ kind: 'patch', patch: change });
  const email = settings?.email || user?.email || '';
  const initial = Array.from(settings?.name.trim() ?? '')[0]?.toUpperCase();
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
          style={({ pressed }) => [styles.profile, { backgroundColor: palette.surface2 }, pressed && { opacity: 0.6 }]}>
          {initial ? (
            <View style={[styles.face, { backgroundImage: `linear-gradient(160deg, ${palette.heroTop} 10%, ${palette.heroBottom} 80%)` }]}>
              <Text allowFontScaling={false} style={[styles.initial, { color: palette.heroInk }]}>
                {initial}
              </Text>
            </View>
          ) : (
            <Disc icon="person" size={52} accent />
          )}
          <View style={styles.who}>
            {settings ? <Text style={[styles.name, { color: settings.name ? palette.ink : palette.accent }]}>{settings.name || 'Add your name'}</Text> : null}
            <Text numberOfLines={1} style={[styles.email, { color: palette.muted }]}>
              {email}
            </Text>
          </View>
          <Chevron />
        </Pressable>
        {settings ? null : load.status === 'error' ? (
          <View style={styles.failed}>
            <Problem text={load.text} />
            <Button title="Try again" kind="plain" busy={refreshing} onPress={() => void refresh()} />
          </View>
        ) : (
          <ActivityIndicator style={styles.waiting} color={palette.accent} accessibilityLabel="Loading" />
        )}
        {settings && problem && page === null ? <Problem text={problem} /> : null}
        {settings ? (
          <PlainGroup title="Money" inset={62}>
            <PlainRow icon="banknote" tone="income" label="Currency" value={flag ? `${flag} ${money}` : (money ?? '')} spoken={money ?? undefined} onPress={show('currency')} />
            <PlainRow icon="tag" tone="groceries" label="Categories" onPress={show('categories')} />
          </PlainGroup>
        ) : null}
        {settings || logging.value !== null ? (
          <PlainGroup title="Alfred" inset={62}>
            {logging.value !== null ? <PlainRow icon="text.bubble" tone="data" label="Automated logging" value={logging.value} onPress={show('logging')} /> : null}
            {settings ? <PlainRow icon="clock" tone="invest" label="Check-ins" value={checkinsValue(settings.checkins)} onPress={show('checkins')} /> : null}
            {settings ? <PlainRow icon="bell" tone="eating" label="Alerts" value={alertsValue(settings, phone?.state ?? null)} onPress={show('alerts')} /> : null}
          </PlainGroup>
        ) : null}
        <PlainGroup title="App" inset={62}>
          <PlainRow icon="moon" tone="rent" label="Appearance" value={labelOf(APPEARANCES, appearance)} onPress={show('appearance')} />
          <PlainRow icon="house" tone="transport" label="Start screen" value={labelOf(START_SCREENS, start)} onPress={show('start')} />
        </PlainGroup>
        <PlainGroup title="About" inset={62}>
          <PlainRow icon="bolt" tone="utilities" label="What’s new" onPress={show('news')} />
          <PlainRow icon="info.circle" tone="other" label="Help and feedback" onPress={show('help')} />
          <PlainRow icon="questionmark.circle" tone="transport" label="Support" onPress={() => openWebPage('support')} />
        </PlainGroup>
        <PlainGroup title="Privacy" inset={62}>
          <PlainRow icon="hand.raised" tone="data" label="AI and your data" onPress={show('ai')} />
          <PlainRow icon="lock" tone="rent" label="Privacy" onPress={() => openWebPage('privacy')} />
          <PlainRow icon="doc.text" tone="other" label="Terms" onPress={() => openWebPage('terms')} />
        </PlainGroup>
      </View>
      {settings ? (
        <>
          <CheckInsSheet open={page === 'checkins'} settings={settings} saving={saving} problem={problem} onSave={patch} onTimeOpen={clearProblem} onClose={close} />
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
      <AiPage open={page === 'ai'} ownerId={user?.id ?? ''} onClose={close} />
      <FeedbackPage open={page === 'help'} onClose={close} />
      <AccountPage open={page === 'account'} settings={settings} email={email} problem={problem} onName={(preferredName) => void patch({ preferredName })} onChanged={() => void reread()} onClose={close} />
    </PageScroll>
  );
}

const styles = StyleSheet.create({
  page: { gap: 22 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, paddingRight: 16, borderRadius: Corners.card, borderCurve: 'continuous' },
  face: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  initial: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  who: { flex: 1 },
  name: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  email: { fontSize: 14, lineHeight: 19 },
  waiting: { paddingVertical: 80 },
  failed: { gap: 8, paddingVertical: 32 },
});
