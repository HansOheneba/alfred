import { NativeTabs } from 'expo-router/native-tabs';

import { TAB_ICONS } from '@/constants/tab-icons';
import { useAuth } from '@/lib/auth';
import { LiveProvider, useLive } from '@/lib/live';
import { badgeText } from '@/lib/unread';
import { usePalette } from '@/lib/use-palette';

export default function TabsLayout() {
  const ownerId = useAuth().session?.user.id;
  if (!ownerId) return null;
  return (
    <LiveProvider key={ownerId} ownerId={ownerId}>
      <Tabs />
    </LiveProvider>
  );
}

/** The five tabs of the live web app, on the system tab bar. */
function Tabs() {
  const palette = usePalette();
  const { count } = useLive();
  return (
    <NativeTabs tintColor={palette.accent}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Alfred</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={TAB_ICONS.chat} renderingMode="template" />
        {count ? <NativeTabs.Trigger.Badge>{badgeText(count)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="dashboard">
        <NativeTabs.Trigger.Label>Dashboard</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={TAB_ICONS.dashboard} renderingMode="template" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="activity">
        <NativeTabs.Trigger.Label>Activity</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={TAB_ICONS.activity} renderingMode="template" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="budgets">
        <NativeTabs.Trigger.Label>Budgets</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={TAB_ICONS.budgets} renderingMode="template" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={TAB_ICONS.settings} renderingMode="template" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
