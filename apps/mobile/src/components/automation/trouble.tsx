import { File, Paths } from 'expo-file-system';
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';

import { openSetup } from '@/components/automation/progress';
import { readCurrency, readFailedAt, readLogging } from '@/components/automation/server';
import { giveAiPermission, useAiState } from '@/lib/ai-permission';
import { automationStatus } from '@/lib/automation';
import { leaveLastPerson } from '@/lib/last-person';
import { useLive } from '@/lib/live';
import { badgeCount, createLoggingTrouble, type LoggingTrouble } from '@/lib/logging-trouble';
import { deleteQuietly } from '@/lib/thread-cache';

const file = (ownerId: string) => new File(Paths.document, `alfred-logging-trouble-${ownerId}.json`);

export const forgetTrouble = (ownerId: string) => deleteQuietly(file(ownerId));

function troubleFor(ownerId: string): LoggingTrouble {
  return createLoggingTrouble({
    ownerId,
    server: readLogging,
    leaveLastPerson: () => leaveLastPerson(ownerId),
    phone: automationStatus,
    setup: () => openSetup(ownerId),
    currency: readCurrency,
    failedAt: readFailedAt,
    allowTexts: giveAiPermission,
    remember: {
      read: () => {
        try {
          return file(ownerId).exists ? file(ownerId).textSync() : null;
        } catch {
          return null;
        }
      },
      write: (kept) => {
        try {
          file(ownerId).writeSync(kept);
        } catch {
          // Alfred may then bring up the same trouble again after a restart.
        }
      },
    },
    now: Date.now,
  });
}

const TroubleContext = createContext<LoggingTrouble | null>(null);

/** Inside LiveProvider, and like it, one for each person. */
export function LoggingTroubleProvider({ ownerId, children }: { ownerId: string; children: ReactNode }) {
  const { onScreen } = useLive();
  const { permission } = useAiState();
  const [trouble] = useState(() => troubleFor(ownerId));
  const { said } = useSyncExternalStore(trouble.subscribe, trouble.getState);
  const mayRead = permission === 'given' && said?.state === 'open' && said.failure.fix === 'needs_ai';

  useEffect(() => {
    if (onScreen) void trouble.arrive();
  }, [onScreen, trouble]);
  // The yes may come from sending a message, with the row still asking for it.
  useEffect(() => {
    if (mayRead) void trouble.letRead();
  }, [mayRead, trouble]);

  return <TroubleContext.Provider value={trouble}>{children}</TroubleContext.Provider>;
}

export function useLoggingTrouble(): LoggingTrouble {
  const trouble = useContext(TroubleContext);
  if (!trouble) throw new Error('useLoggingTrouble needs a LoggingTroubleProvider above it.');
  return trouble;
}

export function useLoggingState() {
  const trouble = useLoggingTrouble();
  return useSyncExternalStore(trouble.subscribe, trouble.getState);
}

export const useBadge = () => badgeCount(useLive().count, useLoggingState());
