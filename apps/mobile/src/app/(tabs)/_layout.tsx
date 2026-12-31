import { Tabs } from 'expo-router/js-tabs';

import { LoggingTroubleProvider, useBadge } from '@/components/automation/trouble';
import { NavBar } from '@/components/nav-bar';
import { useAuth } from '@/lib/auth';
import { LiveProvider } from '@/lib/live';
import { usePush } from '@/lib/push';

export default function TabsLayout() {
  const ownerId = useAuth().session?.user.id;
  if (!ownerId) return null;
  return (
    <LiveProvider key={ownerId} ownerId={ownerId}>
      <LoggingTroubleProvider ownerId={ownerId}>
        <Phone ownerId={ownerId} />
        <Tabs tabBar={(props) => <NavBar {...props} />} screenOptions={{ headerShown: false }}>
          <Tabs.Screen name="index" options={{ title: 'Alfred' }} />
          <Tabs.Screen name="dashboard" options={{ title: 'Dashboard' }} />
          <Tabs.Screen name="activity" options={{ title: 'Activity' }} />
          <Tabs.Screen name="budgets" options={{ title: 'Budgets' }} />
          <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
        </Tabs>
      </LoggingTroubleProvider>
    </LiveProvider>
  );
}

function Phone({ ownerId }: { ownerId: string }) {
  usePush(ownerId, useBadge());
  return null;
}
