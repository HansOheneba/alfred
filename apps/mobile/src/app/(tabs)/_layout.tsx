import { NativeTabs } from 'expo-router/native-tabs';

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
        <NativeTabs.Trigger.Icon sf={{ default: 'bubble.left.and.text.bubble.right', selected: 'bubble.left.and.text.bubble.right.fill' }} />
        <NativeTabs.Trigger.Badge hidden={count === 0}>{badgeText(count)}</NativeTabs.Trigger.Badge>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="dashboard">
        <NativeTabs.Trigger.Label>Dashboard</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'square.grid.2x2', selected: 'square.grid.2x2.fill' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="activity">
        <NativeTabs.Trigger.Label>Activity</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'list.bullet.rectangle', selected: 'list.bullet.rectangle.fill' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="budgets">
        <NativeTabs.Trigger.Label>Budgets</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'chart.pie', selected: 'chart.pie.fill' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'gearshape', selected: 'gearshape.fill' }} />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
