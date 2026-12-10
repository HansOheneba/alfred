import { fetch } from 'expo/fetch';

import { API_URL } from '@/lib/config';
import { supabase } from '@/lib/supabase';

export async function apiFetch(path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  const { data } = await supabase.auth.getSession();
  const headers = new Headers(init.headers);
  if (data.session) headers.set('authorization', `Bearer ${data.session.access_token}`);
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  return fetch(`${API_URL}${path}`, { ...init, headers });
}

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
