export type RunResult = 'sent' | 'skipped' | 'waiting' | 'empty' | 'needs_ai' | 'key_rejected';
export type LastRun = { at: number; result: RunResult };
/** `needsAi` counts the waiting texts that only go once AI may read them. */
export type AutomationStatus = { hasKey: boolean; hasRun: boolean; lastRun: LastRun | null; pending: number; needsAi: number };

export type AutomationState =
  | { state: 'not-set-up' }
  | { state: 'on'; lastRun: LastRun | null; pending: number }
  | { state: 'problem'; problem: 'old-key' | 'no-message'; lastRun: LastRun; pending: number };

export const NOT_SET_UP: AutomationStatus = { hasKey: false, hasRun: false, lastRun: null, pending: 0, needsAi: 0 };

export function automationState({ hasKey, hasRun, lastRun, pending }: AutomationStatus): AutomationState {
  if (!hasKey || !hasRun) return { state: 'not-set-up' };
  if (lastRun?.result === 'key_rejected') return { state: 'problem', problem: 'old-key', lastRun, pending };
  if (lastRun?.result === 'empty') return { state: 'problem', problem: 'no-message', lastRun, pending };
  return { state: 'on', lastRun, pending };
}

export const ONE_TAP_IOS = 27;

export type SetupRoute = { kind: 'link'; url: string } | { kind: 'steps' };

/** The shared link when this iPhone may take one and a link is configured, otherwise the steps by hand. */
export function setupRoute({ iosVersion, link }: { iosVersion: number; link: string | null | undefined }): SetupRoute {
  const url = link?.trim() ?? '';
  return iosVersion >= ONE_TAP_IOS && /^https:\/\/www\.icloud\.com\/shortcuts\/[0-9a-f]{32}$/.test(url) ? { kind: 'link', url } : { kind: 'steps' };
}
