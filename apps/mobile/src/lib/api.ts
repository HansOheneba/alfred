import { fetch } from 'expo/fetch';

import { API_URL } from '@/lib/config';
import { supabase } from '@/lib/supabase';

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
  // A form's content type carries the boundary between its parts, so fetch writes that one itself.
  if (typeof init.body === 'string' && !headers.has('content-type')) headers.set('content-type', 'application/json');
  return fetch(`${API_URL}${path}`, { ...init, headers });
}

/** Asks Alfred to email a sign-in code. Alfred's own route sends it, as on the web. */
export async function requestSignInCode(email: string): Promise<{ ok: true } | { ok: false; text: string }> {
  try {
    const response = await fetch(`${API_URL}/api/auth/otp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, mode: 'sign-in' }),
    });
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; text?: string };
    if (response.ok && body.ok) return { ok: true };
    return { ok: false, text: body.text || 'Alfred could not send that code.' };
  } catch {
    return { ok: false, text: 'Alfred could not reach the sign-in service.' };
  }
}
