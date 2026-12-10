import { useEffect, useState } from 'react';

import { apiFetch } from '@/lib/api';
import {
  activityPath, budgetPage, budgetPaymentsPath, isPlainQuery, type ActivityQuery, type ActivityRow, type LedgerRow, type TransactionPage,
} from '@/lib/overview-view';

type Page = { rows: ActivityRow[]; total: number; nextCursor: string | null };

export type Listing =
  | { status: 'loading' }
  | { status: 'ready'; page: Page; more: 'idle' | 'loading' | 'failed' }
  | { status: 'error'; text: string };

type PageResult = { ok: true; page: Page } | { ok: false; stale: boolean; text: string };

export async function readPage(path: string): Promise<PageResult> {
  try {
    const response = await apiFetch(path);
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; text?: string; stale?: boolean; page?: TransactionPage };
    if (response.ok && body.ok && body.page) return { ok: true, page: body.page };
    return { ok: false, stale: response.status === 409 || body.stale === true, text: body.text || 'Your payments could not be loaded.' };
  } catch {
    return { ok: false, stale: false, text: 'Alfred could not reach the server.' };
  }
}

export function useActivityPages(firstPage: TransactionPage, query: ActivityQuery, onRecordsChanged: () => void) {
  const { show } = query;
  const search = query.search.trim();
  const plain = isPlainQuery(query);
  const key = `${show}\n${search}\n${firstPage.version}`;
  const [read, setRead] = useState<{ key: string; listing: Listing } | null>(null);
  const listing: Listing = read?.key === key ? read.listing : plain ? { status: 'ready', page: firstPage, more: 'idle' } : { status: 'loading' };
  const needsFirst = !plain && read?.key !== key;

  useEffect(() => {
    if (!needsFirst) return;
    let live = true;
    void readPage(activityPath({ show, search }, null)).then((result) => {
      if (live) setRead({ key, listing: result.ok ? { status: 'ready', page: result.page, more: 'idle' } : { status: 'error', text: result.text } });
    });
    return () => {
      live = false;
    };
  }, [needsFirst, key, show, search]);

  const more = () => {
    if (listing.status !== 'ready' || listing.more === 'loading' || !listing.page.nextCursor) return;
    const page = listing.page;
    setRead({ key, listing: { status: 'ready', page, more: 'loading' } });
    void readPage(activityPath({ show, search }, page.nextCursor)).then((result) => {
      if (!result.ok && result.stale && plain) onRecordsChanged();
      setRead((current) => {
        if (current?.key !== key) return current;
        if (result.ok) return { key, listing: { status: 'ready', page: { rows: [...page.rows, ...result.page.rows], total: result.page.total, nextCursor: result.page.nextCursor }, more: 'idle' } };
        if (result.stale) return null;
        return { key, listing: { status: 'ready', page, more: 'failed' } };
      });
    });
  };

  const retry = () => setRead(null);

  return { listing, more, retry };
}

const BUDGET_PAGES = 6;

export async function readBudgetPayments(category: string, month: string): Promise<{ ok: true; rows: LedgerRow[] } | { ok: false; text: string }> {
  const rows: LedgerRow[] = [];
  let cursor: string | null = null;
  for (let index = 0; index < BUDGET_PAGES; index++) {
    const result = await readPage(budgetPaymentsPath(category, cursor));
    if (!result.ok) return { ok: false, text: 'Payments couldn’t be loaded.' };
    const { found, done } = budgetPage(result.page.rows, month);
    rows.push(...found);
    cursor = result.page.nextCursor;
    if (!cursor || done) break;
  }
  return { ok: true, rows };
}
