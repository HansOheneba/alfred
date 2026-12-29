import { requireOptionalNativeModule } from 'expo';

import type { LastRun } from './state';

type LogWithAlfredModule = {
  saveKey(key: string, account: string, pass: string | null, host: string): Promise<void>;
  clearKey(): Promise<void>;
  linkKey(): Promise<void>;
  status(): Promise<{ hasKey: boolean; hasRun: boolean; pending: number; lastRun?: LastRun }>;
  sendWaiting(): Promise<void>;
};

export default requireOptionalNativeModule<LogWithAlfredModule>('LogWithAlfred');
export * from './state';
