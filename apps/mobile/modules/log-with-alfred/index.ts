import { requireOptionalNativeModule } from 'expo';

import type { LastRun } from './state';

type LogWithAlfredModule = {
  saveKey(key: string, account: string, pass: string | null, host: string, ai: boolean): Promise<void>;
  /** Missing in builds made before the app asked about AI. */
  allowAi?(allowed: boolean): Promise<void>;
  clearKey(): Promise<void>;
  linkKey(): Promise<void>;
  status(): Promise<{ hasKey: boolean; hasRun: boolean; pending: number; needsAi: number; lastRun?: LastRun }>;
  sendWaiting(): Promise<void>;
};

export default requireOptionalNativeModule<LogWithAlfredModule>('LogWithAlfred');
export * from './state';
