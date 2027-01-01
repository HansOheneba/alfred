import { agreed } from './ai-view';

/** No React, so the root vitest suite can test it. */

export type AiPermission = 'checking' | 'given' | 'needed';
export type AiState = { ownerId: string | null; permission: AiPermission; asking: boolean };

export type AiIO = {
  read: (ownerId: string) => Promise<string | null>;
  save: (ownerId: string) => Promise<void>;
  forget: (ownerId: string) => Promise<void>;
  /** Tells the action that logs payment texts, which runs while the app is closed. */
  allowTexts: (ownerId: string, allowed: boolean) => Promise<void>;
  hideKeyboard: () => void;
};

export function createAiPermission(io: AiIO) {
  let state: AiState = { ownerId: null, permission: 'checking', asking: false };
  let question: { answer: Promise<boolean>; settle: (yes: boolean) => void } | null = null;
  const listeners = new Set<() => void>();

  function set(patch: Partial<AiState>) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }

  function settle(yes: boolean) {
    const asked = question;
    question = null;
    set({ asking: false });
    asked?.settle(yes);
  }

  async function give(): Promise<void> {
    const { ownerId } = state;
    if (!ownerId) return settle(false);
    set({ permission: 'given' });
    settle(true);
    await Promise.allSettled([io.save(ownerId), io.allowTexts(ownerId, true)]);
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** The person signed in now. Someone else's open question ends in a no. */
    async follow(ownerId: string | null): Promise<void> {
      if (state.ownerId === ownerId) return;
      set({ ownerId, permission: 'checking' });
      settle(false);
      if (!ownerId) return;
      const given = agreed(await io.read(ownerId).catch(() => null));
      if (state.ownerId !== ownerId || state.permission !== 'checking') return;
      set({ permission: given ? 'given' : 'needed' });
      // Puts right an earlier yes or no that didn't reach the action.
      await io.allowTexts(ownerId, given).catch(() => undefined);
    },
    /** True at once after a yes. Otherwise it opens the sheet, and everyone who asks meanwhile gets the same answer. */
    ask(): true | Promise<boolean> {
      if (state.permission === 'given') return true;
      if (question) return question.answer;
      if (!state.ownerId) return Promise.resolve(false);
      let done!: (yes: boolean) => void;
      const answer = new Promise<boolean>((resolve) => (done = resolve));
      question = { answer, settle: done };
      io.hideKeyboard();
      set({ asking: true });
      return answer;
    },
    give,
    notNow: () => settle(false),
    /** False when this phone couldn't record it. */
    async stop(): Promise<boolean> {
      const { ownerId } = state;
      if (!ownerId) return false;
      try {
        await io.allowTexts(ownerId, false);
        await io.forget(ownerId);
      } catch {
        return false;
      }
      if (state.ownerId === ownerId) set({ permission: 'needed' });
      return true;
    },
  };
}
