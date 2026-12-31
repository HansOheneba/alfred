import * as WebBrowser from 'expo-web-browser';

import { API_URL } from '@/lib/config';

export type WebPage = 'terms' | 'privacy' | 'support';

export const openWebPage = (page: WebPage) => void WebBrowser.openBrowserAsync(`${API_URL}/${page}`).catch(() => undefined);
