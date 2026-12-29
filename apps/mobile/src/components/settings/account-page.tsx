import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Problem } from '@/components/money/form';
import { ConfirmSheet, Sheet, useSheet } from '@/components/money/sheet';
import { useEmailPage } from '@/components/settings/email-page';
import { leave, shareExport } from '@/components/settings/leaving';
import { usePasswordPage } from '@/components/settings/password-page';
import { Disc, PlainGroup, PlainRow } from '@/components/settings/rows';
import type { SheetPage } from '@/components/settings/sheet-page';
import { SymbolView } from '@/components/symbol';
import { LEAVING, type AccountPage as Page, type Leaving } from '@/lib/account-view';
import type { AppSettings } from '@/lib/settings-view';
import { usePalette } from '@/lib/use-palette';
import { useEdit } from '@/lib/write';

type Props = {
  open: boolean;
  /** null when settings couldn't load. Signing out still works then. */
  settings: AppSettings | null;
  email: string;
  problem: string | null;
  onName: (name: string) => void;
  onChanged: () => void;
  onClose: () => void;
};

export function AccountPage({ open, settings, email, problem, onName, onChanged, onClose }: Props) {
  const [page, setPage] = useState<Page>('account');
  const back = () => setPage('account');
  const emailPage = useEmailPage({ current: email, onBack: back, onChanged });
  const passwordPage = usePasswordPage({
    adding: !settings?.hasPassword,
    email,
    onBack: back,
    onSaved: () => {
      onChanged();
      back();
    },
  });
  const show = (next: Page) => {
    if (next === 'email') emailPage.restart();
    if (next === 'password') passwordPage.restart();
    setPage(next);
  };
  const home: SheetPage = { title: 'Account', content: <Home settings={settings} email={email} problem={problem} onName={onName} onShow={show} /> };
  const { title, leading, footer, content } = { account: home, email: emailPage, password: passwordPage }[page];
  return (
    <Sheet open={open} title={title} leading={leading} footer={footer} onClose={onClose} onDismissed={back}>
      {page === 'account' ? content : <View style={styles.form}>{content}</View>}
    </Sheet>
  );
}

function Home({ settings, email, problem, onName, onShow }: Pick<Props, 'settings' | 'email' | 'problem' | 'onName'> & { onShow: (page: Page) => void }) {
  const palette = usePalette();
  const sheet = useSheet<Leaving>();
  const leaving = useEdit();
  const download = useEdit();
  const said = sheet.item && LEAVING[sheet.item];
  const name = settings?.name ?? '';

  const editName = () =>
    Alert.prompt(
      'Your name',
      'What Alfred calls you.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Save',
          onPress: (typed?: string) => {
            const next = (typed ?? '').trim();
            if (next && next !== name) onName(next);
          },
        },
      ],
      'plain-text',
      name,
    );
  const ask = (item: Leaving) => {
    leaving.reset();
    sheet.show(item);
  };
  const go = async () => {
    if (sheet.item && (await leaving.run(() => leave(sheet.item!)))) sheet.close();
  };
  const trouble = download.edit.status === 'failed' ? download.edit.text : problem;

  return (
    <>
      <View style={styles.who}>
        <Disc icon="person" size={84} accent />
        {settings ? (
          <Pressable accessibilityRole="button" accessibilityLabel={name ? `Your name, ${name}` : 'Add your name'} accessibilityHint="Changes your name" onPress={editName} style={({ pressed }) => [styles.name, { opacity: pressed ? 0.6 : 1 }]}>
            <Text numberOfLines={2} style={[styles.nameText, { color: name ? palette.ink : palette.accent }]}>
              {name || 'Add your name'}
            </Text>
            <SymbolView name="pencil" size={16} tintColor={palette.muted} />
          </Pressable>
        ) : null}
      </View>
      {trouble ? <Problem text={trouble} /> : null}
      {settings ? (
        <PlainGroup title="Sign-in">
          <PlainRow icon="envelope" label="Email" value={email} onPress={() => onShow('email')} />
          <PlainRow icon="lock" label="Password" value={settings.hasPassword ? 'Change' : 'Add'} onPress={() => onShow('password')} />
        </PlainGroup>
      ) : null}
      <PlainGroup title="Your data">
        <PlainRow icon="square.and.arrow.down" label="Download my data" busy={download.edit.status === 'saving'} onPress={() => void download.run(shareExport)} />
        <PlainRow icon="trash" label="Delete my data" onPress={() => ask('delete-data')} />
      </PlainGroup>
      <PlainGroup title="Your account">
        <PlainRow icon="rectangle.portrait.and.arrow.right" label="Sign out" onPress={() => ask('sign-out')} />
        <PlainRow icon="person.badge.minus" label="Close my account" onPress={() => ask('close-account')} />
      </PlainGroup>
      <ConfirmSheet
        open={sheet.open}
        title={said?.title ?? ''}
        text={said?.text ?? ''}
        confirm={said?.confirm ?? ''}
        busy={leaving.edit.status === 'saving'}
        problem={leaving.edit.status === 'failed' ? leaving.edit.text : null}
        onConfirm={() => void go()}
        onClose={() => leaving.edit.status !== 'saving' && sheet.close()}
      />
    </>
  );
}

const styles = StyleSheet.create({
  form: { gap: 20, paddingTop: 6 },
  who: { alignItems: 'center' },
  name: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingLeft: 24, marginTop: 4 },
  nameText: { flexShrink: 1, fontSize: 26, lineHeight: 32, fontWeight: '700', textAlign: 'center' },
});
