export type RunResult = 'sent' | 'skipped' | 'waiting' | 'empty' | 'key_rejected';
export type LastRun = { at: number; result: RunResult };
export type AutomationStatus = { hasKey: boolean; hasRun: boolean; lastRun: LastRun | null; pending: number };

export type AutomationState =
  | { state: 'not-set-up' }
  | { state: 'on'; lastRun: LastRun | null; pending: number }
  | { state: 'problem'; problem: 'old-key' | 'no-message'; lastRun: LastRun; pending: number };

export const NOT_SET_UP: AutomationStatus = { hasKey: false, hasRun: false, lastRun: null, pending: 0 };

export function automationState({ hasKey, hasRun, lastRun, pending }: AutomationStatus): AutomationState {
  if (!hasKey || !hasRun) return { state: 'not-set-up' };
  if (lastRun?.result === 'key_rejected') return { state: 'problem', problem: 'old-key', lastRun, pending };
  if (lastRun?.result === 'empty') return { state: 'problem', problem: 'no-message', lastRun, pending };
  return { state: 'on', lastRun, pending };
}

export const ONE_TAP_IOS = 27;

export type SetupRoute = { kind: 'link'; url: string } | { kind: 'steps'; steps: string[] };

export function setupSteps(iosVersion: number, currency: string): string[] {
  return iosVersion >= ONE_TAP_IOS
    ? [
        `In a new shortcut, tap Automation, then Message. Change Sender to Message, and type ${currency}.`,
        'Add the action Log with Alfred. Tap its Message, Select Variable, then the blue Message.',
      ]
    : [
        'In Automation, tap +, then Message.',
        `Message contains ${currency}. Choose Run Immediately.`,
        'Tap New Blank Automation. Add Log with Alfred.',
      ];
}

/** The shared link when this iPhone may take one and a link is configured, otherwise the steps by hand. */
export function setupRoute({ iosVersion, link, currency }: { iosVersion: number; link: string | null | undefined; currency: string }): SetupRoute {
  const url = link?.trim() ?? '';
  if (iosVersion >= ONE_TAP_IOS && /^https:\/\/www\.icloud\.com\/shortcuts\/[0-9a-f]{32}$/.test(url)) return { kind: 'link', url };
  return { kind: 'steps', steps: setupSteps(iosVersion, currency) };
}
