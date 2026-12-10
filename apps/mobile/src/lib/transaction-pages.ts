import { useEffect, useState } from 'react';

import { apiFetch } from '@/lib/api';
import {
  activityPath, budgetPage, budgetPaymentsPath, isPlainQuery, type ActivityQuery, type ActivityRow, type LedgerRow, type TransactionPage,
} from '@/lib/overview-view';

type Page = { rows: ActivityRow[]; total: number; nextCursor: string | null };

/** Activity's list for one search: its first page on the way, the pages read so far, or why it couldn't be read. */
export type Listing =
  | { status: 'loading' }
  | { status: 'ready'; page: Page; more: 'idle' | 'loading' | 'failed' }
  | { status: 'error'; text: string };

type PageResult = { ok: true; page: Page } | { ok: false; stale: boolean; text: string };

/** One page from GET /api/overview/transactions. A 409 means the records changed and paging starts again. */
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

/**
 * The payments for a search, newest first. The plain list starts from the overview's own first page;
 * a search or a filter reads its own. Pages read for one search are dropped when the search, or the
 * overview under it, changes.
 */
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
      // Records changed under the list: start again from the top, with a fresh overview for the plain list.
      if (!result.ok && result.stale && plain) onRecordsChanged();
      setRead((current) => {
        if (current?.key !== key) return current;
        if (result.ok) return { key, listing: { status: 'ready', page: { rows: [...page.rows, ...result.page.rows], total: result.page.total, nextCursor: result.page.nextCursor }, more: 'idle' } };
        if (result.stale) return null;
        return { key, listing: { status: 'ready', page, more: 'failed' } };
      });
    });
  };

  /** Try again after the first page failed. */
  const retry = () => setRead(null);

  return { listing, more, retry };
}

/** A budget's detail reads back at most this many pages of the category's spending. */
const BUDGET_PAGES = 6;

/** What went on a budget's category in its month, newest first, paging until the pages reach back before it. */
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
