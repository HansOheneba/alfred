import * as Haptics from 'expo-haptics';
import { useNavigation } from 'expo-router';
import { useEffect, useReducer, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import { SigningIn } from '@/components/auth/signing-in';
import { CodeStep, EntryStep, ForgotStep, NewPasswordStep } from '@/components/auth/steps';
import { Welcome } from '@/components/onboarding/welcome';
import { requestCode, saveNewPassword, signInWithCode, signInWithPassword, signInWithProvider } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cleanEmail, emailOk, nextFlow, passwordProblem, RESEND_WAIT_MS, START, wordsFor, type Problem, type Provider } from '@/lib/auth-view';

const CALM = new Set<Problem>(['closed', 'cannot-save']);

export default function SignInScreen() {
  const { hold } = useAuth();
  const [flow, dispatch] = useReducer(nextFlow, START);
  const [welcomed, setWelcomed] = useState(false);
  const navigation = useNavigation();

  useEffect(() => navigation.setOptions({ statusBarStyle: welcomed ? 'auto' : 'light' }), [navigation, welcomed]);

  const { step, sending, problem } = flow;
  const email = cleanEmail(flow.email);
  const resent = step.at === 'code' && step.resend === 'waiting' ? step.round : 0;

  useEffect(() => {
    if (!problem) return;
    const words = wordsFor(problem);
    AccessibilityInfo.announceForAccessibility(words.kind === 'card' ? `${words.title}. ${words.text}` : words.text);
    if (!CALM.has(problem)) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  }, [problem]);

  useEffect(() => {
    if (!resent) return;
    AccessibilityInfo.announceForAccessibility('A new code is on its way.');
    const timer = setTimeout(() => dispatch({ type: 'resend-ready' }), RESEND_WAIT_MS);
    return () => clearTimeout(timer);
  }, [resent]);

  const stop = (reason: Problem | null) => dispatch({ type: 'stopped', problem: reason });
  const celebrate = () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

  async function sendCode() {
    if (sending) return;
    if (!emailOk(email)) return stop('bad-email');
    dispatch({ type: 'send', sending: step.at === 'code' ? 'resend' : 'code' });
    const making = step.at === 'create' || (step.at === 'code' && step.for === 'create');
    const failed = await requestCode(email, making ? 'sign-up' : 'sign-in');
    if (failed) stop(failed);
    else dispatch({ type: 'code-sent' });
  }

  async function checkCode(code: string) {
    if (sending || step.at !== 'code') return;
    const resetting = step.for === 'forgot';
    hold(resetting);
    dispatch({ type: 'send', sending: 'sign-in' });
    const failed = await signInWithCode(email, code);
    if (failed) {
      hold(false);
      return stop(failed);
    }
    celebrate();
    if (resetting) dispatch({ type: 'code-accepted' });
  }

  async function checkPassword(password: string) {
    if (sending) return;
    if (!emailOk(email)) return stop('bad-email');
    if (!password) return stop('no-password');
    dispatch({ type: 'send', sending: 'sign-in' });
    const failed = await signInWithPassword(email, password);
    if (failed) stop(failed);
    else celebrate();
  }

  async function savePassword(password: string) {
    if (sending) return;
    const unfit = passwordProblem(password);
    if (unfit) return stop(unfit);
    dispatch({ type: 'send', sending: 'save' });
    const failed = await saveNewPassword(password);
    if (failed === 'too-slow') hold(false);
    if (failed) return stop(failed);
    celebrate();
    hold(false);
  }

  async function continueWith(provider: Provider) {
    if (sending) return;
    dispatch({ type: 'send', sending: provider });
    const failed = await signInWithProvider(provider, () => dispatch({ type: 'send', sending: 'finish' }));
    if (failed) stop(failed === 'cancelled' ? null : failed);
  }

  const begin = (to: 'create' | 'return') => {
    dispatch({ type: 'go', to });
    setWelcomed(true);
  };

  if (!welcomed) return <Welcome onStart={() => begin('create')} onSignIn={() => begin('return')} />;
  if (sending === 'finish') return <SigningIn />;
  if (step.at === 'new-password') return <NewPasswordStep flow={flow} onEdited={() => dispatch({ type: 'edited' })} onSave={savePassword} onClose={() => hold(false)} />;

  const shared = {
    flow,
    onEmail: (typed: string) => dispatch({ type: 'email', email: typed }),
    onEdited: () => dispatch({ type: 'edited' }),
    onGo: (to: 'create' | 'return' | 'password' | 'forgot') => dispatch({ type: 'go', to }),
    onBack: () => dispatch({ type: 'back' }),
    onSendCode: sendCode,
  };
  if (step.at === 'code') return <CodeStep {...shared} step={step} onCode={checkCode} />;
  if (step.at === 'forgot') return <ForgotStep {...shared} />;
  return <EntryStep key={step.at} {...shared} at={step.at} onPassword={checkPassword} onProvider={continueWith} />;
}
