/**
 * Where the app finds Alfred's API: the same Next.js routes the web app calls.
 * Set EXPO_PUBLIC_API_URL to staging (or a local `next dev`) while building.
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://app.alfred.designtechie.com').replace(/\/+$/, '');
