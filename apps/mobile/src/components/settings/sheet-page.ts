import type { ReactNode } from 'react';

import type { SheetAction } from '@/components/money/sheet';

/** What one of Account's pages puts in the sheet they share. */
export type SheetPage = { title: string; leading?: SheetAction; footer?: ReactNode; content: ReactNode };
