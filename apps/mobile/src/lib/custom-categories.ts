import { useCallback, useEffect, useState } from 'react';

import { apiFetch } from '@/lib/api';
import type { CustomCategory } from '@/lib/categories';

export type CategoriesLoad = { status: 'loading' } | { status: 'ready'; custom: CustomCategory[] } | { status: 'error'; text: string };

async function readCategories(): Promise<Exclude<CategoriesLoad, { status: 'loading' }>> {
  try {
    const response = await apiFetch('/api/categories');
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; text?: string; categories?: CustomCategory[] };
    if (!response.ok || !body.ok || !body.categories) return { status: 'error', text: body.text || 'Your categories could not be loaded.' };
    return { status: 'ready', custom: body.categories.map(({ categoryId, name, type }) => ({ categoryId, name, type })) };
  } catch {
    return { status: 'error', text: 'Alfred could not reach the server.' };
  }
}

/** The person's own categories, read when the screen or form that needs them opens, or, `later`, at the first reload. */
export function useCustomCategories({ later = false } = {}) {
  const [load, setLoad] = useState<CategoriesLoad>({ status: 'loading' });
  const reload = useCallback(() => {
    void readCategories().then(setLoad);
  }, []);
  useEffect(() => {
    if (!later) reload();
  }, [later, reload]);
  return { load, custom: load.status === 'ready' ? load.custom : [], reload };
}
