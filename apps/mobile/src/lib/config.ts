/**
 * Where the app finds Alfred: the same Next.js API and Supabase project the web
 * app uses. Production by default; the EAS development and preview builds (and a
 * local `.env`) point these at staging. The Supabase key is the publishable one,
 * meant to ship in apps.
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://app.alfred.designtechie.com').replace(/\/+$/, '');
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://jcenaxceqynywmottkxu.supabase.co';
export const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || 'sb_publishable_jvSJ04qY9dhsUwP5ePpztA_xbpj-VW1';
