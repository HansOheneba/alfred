"use client";

import { createContext, useContext } from "react";

import type { OverviewTransactionPage } from "@/lib/web/overview-transactions";
import type { SearchPayment } from "@/lib/finance/search-payment";

/** A payment saved from search, for its confirmation and Undo. */
export type LoggedPayment = { transactionId: string; type: "income" | "expense"; item: string; amount: string; currency: string; category: string };

/** What Activity's search talks to: payments that match, a payment the text describes, and saving or undoing one. */
export type SearchApi = {
  page(params: string): Promise<OverviewTransactionPage>;
  read(text: string): Promise<SearchPayment | null>;
  log(text: string, requestId: string): Promise<LoggedPayment>;
  undo(transactionId: string): Promise<void>;
};

async function json<T>(response: Response, fallback: string): Promise<T> {
  const body = await response.json().catch(() => null) as (T & { ok?: boolean; text?: string }) | null;
  if (!response.ok || !body?.ok) throw new Error(body?.text || fallback);
  return body;
}

export const liveSearchApi: SearchApi = {
  page: async (params) => (await json<{ page: OverviewTransactionPage }>(await fetch(`/api/overview/transactions?${params}`, { cache: "no-store" }), "Your payments could not be loaded.")).page,
  read: async (text) => (await json<{ payment: SearchPayment | null }>(await fetch("/api/activity/log", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, preview: true }) }), "")).payment,
  log: async (text, requestId) => (await json<{ payment: LoggedPayment }>(await fetch("/api/activity/log", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, requestId }) }), "That payment could not be saved.")).payment,
  undo: async (transactionId) => { await json(await fetch("/api/transactions", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ transactionId }) }), "That payment could not be removed."); },
};

export const SearchApiContext = createContext<SearchApi>(liveSearchApi);
export const useSearchApi = () => useContext(SearchApiContext);
