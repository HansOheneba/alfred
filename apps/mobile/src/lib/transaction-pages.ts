import { useEffect, useState } from 'react';

import { readDownTo, swapRow, type ListPage, type PageResult } from '@/lib/activity-view';
import { apiFetch } from '@/lib/api';
import {
  activityPath, budgetPage, budgetPaymentsPath, isPlainQuery, type ActivityQuery, type ActivityRow, type LedgerRow, type TransactionPage,
} from '@/lib/overview-view';

export type Listing =
  | { status: 'loading' }
  | { status: 'ready'; page: ListPage; more: 'idle' | 'loading' | 'failed' }
  | { status: 'error'; text: string };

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

const PAGE_ROWS = 15;

type Read = { key: string; first: TransactionPage; version: string; listing: Listing };

const ready = (page: ListPage, more: 'idle' | 'loading' | 'failed' = 'idle'): Listing => ({ status: 'ready', page, more });
const longer = (listing: Listing) => listing.status === 'ready' && listing.page.rows.length > PAGE_ROWS;

export function useActivityPages(firstPage: TransactionPage, query: ActivityQuery, onRecordsChanged: () => void) {
  const search = query.search.trim();
  const plain = isPlainQuery(query);
  const key = activityPath({ ...query, search }, null);
  const [read, setRead] = useState<Read | null>(null);
  const kept = read?.key === key && (!plain || read.first === firstPage || longer(read.listing)) ? read : null;
  const listing: Listing = kept?.listing ?? (plain ? ready(firstPage) : { status: 'loading' });
  const needsFirst = !plain && !kept;
  const outdated = kept?.listing.status === 'ready' && kept.version !== firstPage.version;
  const count = outdated && kept.listing.status === 'ready' ? kept.listing.page.rows.length : 0;

  useEffect(() => {
    if (!needsFirst && !outdated) return;
    let live = true;
    void readDownTo((cursor) => readPage(cursor ? `${key}&cursor=${encodeURIComponent(cursor)}` : key), count).then((result) => {
      if (!live) return;
      setRead((current) => {
        if (result.ok) return { key, first: firstPage, version: firstPage.version, listing: ready(result.page) };
        if (outdated && current?.key === key) return { ...current, version: firstPage.version };
        return { key, first: firstPage, version: firstPage.version, listing: { status: 'error', text: result.text } };
      });
    });
    return () => {
      live = false;
    };
  }, [needsFirst, outdated, count, key, firstPage]);

  const put = (next: Listing) => setRead({ key, first: firstPage, version: kept?.version ?? firstPage.version, listing: next });

  const more = () => {
    if (listing.status !== 'ready' || listing.more === 'loading' || !listing.page.nextCursor) return;
    const page = listing.page;
    put(ready(page, 'loading'));
    void readPage(activityPath({ ...query, search }, page.nextCursor)).then((result) => {
      if (!result.ok && result.stale && plain) onRecordsChanged();
      setRead((current) => {
        if (current?.key !== key || current.listing.status !== 'ready' || current.listing.more !== 'loading') return current;
        const shown = current.listing.page;
        if (result.ok) return { ...current, listing: ready({ rows: [...shown.rows, ...result.page.rows], total: result.page.total, nextCursor: result.page.nextCursor }) };
        if (result.stale) return null;
        return { ...current, listing: ready(shown, 'failed') };
      });
    });
  };

  const replace = (id: string, next: ActivityRow | null) => {
    if (listing.status !== 'ready') return;
    const { page } = listing;
    put(ready({ ...page, rows: swapRow(page.rows, id, next), total: page.total - (next ? 0 : 1) }, listing.more));
  };

  const retry = () => setRead(null);

  return { listing, more, retry, replace };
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
