import { Redirect } from 'expo-router';

import { OnboardingFlow } from '@/components/onboarding/flow';
import { useAuth } from '@/lib/auth';
import { useOnboarding } from '@/lib/onboarding';

export default function OnboardingScreen() {
  const ownerId = useAuth().session?.user.id ?? null;
  const onboarding = useOnboarding(ownerId);
  if (ownerId && onboarding.status === 'done') return <Redirect href="/" />;
  return ownerId && onboarding.status === 'needed' ? <OnboardingFlow ownerId={ownerId} start={onboarding.start} offers={onboarding.offers} /> : null;
}
