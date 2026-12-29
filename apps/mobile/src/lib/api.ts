import { fetch } from 'expo/fetch';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { codeProblem, saveProblem, sessionIn, signInProblem, type Problem, type Provider } from '@/lib/auth-view';
import { API_URL } from '@/lib/config';
import { supabase } from '@/lib/supabase';

/** Alfred offers automated logging only to iPhones, and tells by this, as it does for a browser. */
const PHONE = Platform.OS === 'ios' ? `Alfred/1.0 (iPhone; CPU iPhone OS ${String(Platform.Version).replaceAll('.', '_')} like Mac OS X)` : null;

/**
 * Calls Alfred's API as the signed-in person: their access token goes in the
 * Authorization header (the web app uses a cookie instead). getSession refreshes
 * an expired token first. Expo's fetch, unlike React Native's, can read a
 * response as it streams, which chat needs for its live steps.
 */
export async function apiFetch(path: string, init: { method?: string; headers?: Record<string, string>; body?: string | FormData; signal?: AbortSignal } = {}) {
  const { data } = await supabase.auth.getSession();
  const headers = new Headers(init.headers);
  if (data.session) headers.set('authorization', `Bearer ${data.session.access_token}`);
  if (PHONE) headers.set('user-agent', PHONE);
  // fetch sets a form's content type itself, with the boundary between its parts.
  if (typeof init.body === 'string' && !headers.has('content-type')) headers.set('content-type', 'application/json');
  return fetch(`${API_URL}${path}`, { ...init, headers });
}

type JsonBody = { ok?: unknown; step?: unknown };
const bodyOf = async (response: { json(): Promise<unknown> }) => ((await response.json().catch(() => null)) ?? {}) as JsonBody;

/** Asks Alfred to email a code. Alfred's own route sends it, as on the web. Each call here gives back what went wrong, or null. */
export async function requestCode(email: string, mode: 'sign-in' | 'sign-up'): Promise<Problem | null> {
  try {
    const response = await fetch(`${API_URL}/api/auth/otp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, mode }),
    });
    return codeProblem(mode, response.status, await bodyOf(response));
  } catch {
    return 'offline';
  }
}

export async function signInWithCode(email: string, code: string): Promise<Problem | null> {
  try {
    const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' });
    return signInProblem(error, 'wrong-code');
  } catch {
    return 'not-signed-in';
  }
}

export async function signInWithPassword(email: string, password: string): Promise<Problem | null> {
  try {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return signInProblem(error, 'wrong-password');
  } catch {
    return 'not-signed-in';
  }
}

export async function saveNewPassword(password: string): Promise<Problem | null> {
  try {
    const response = await apiFetch('/api/account/password', { method: 'POST', body: JSON.stringify({ password }) });
    const problem = saveProblem(response.status, await bodyOf(response));
    if (problem === 'too-slow') await supabase.auth.signOut({ scope: 'local' });
    if (!problem) await supabase.auth.refreshSession();
    return problem;
  } catch {
    return 'offline';
  }
}

export async function signInWithProvider(provider: Provider, onReturn: () => void): Promise<Problem | 'cancelled' | null> {
  try {
    const redirectTo = Linking.createURL('sign-in');
    const { data, error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo, skipBrowserRedirect: true } });
    if (error || !data.url) return 'provider';
    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type !== 'success') return 'cancelled';
    onReturn();
    const session = sessionIn(result.url);
    if (!session) return 'provider';
    return signInProblem((await supabase.auth.setSession(session)).error, 'wrong-code') ? 'provider' : null;
  } catch {
    return 'provider';
  }
}
