"use client";

import type { ReactNode } from "react";

import { SearchApiContext, type SearchApi } from "@/app/activity/search-api";
import type { LedgerRow } from "@/lib/finance/analytics";
import { searchPayment } from "@/lib/finance/search-payment";

/** The design preview's search: matches the made-up payments, and pretends to save and undo. */
export function StudySearch({ rows, currency, children }: { rows: LedgerRow[]; currency: string; children: ReactNode }) {
  const api: SearchApi = {
    page: async (params) => {
      const term = (new URLSearchParams(params).get("tx_q") ?? "").toLowerCase();
      const found = rows.filter((row) => !term || `${row.description} ${row.category}`.toLowerCase().includes(term));
      return { rows: found, total: found.length, nextCursor: null, version: "study", queryKey: term, categories: [], methods: [] };
    },
    read: async (text) => searchPayment(text, currency),
    log: async (text) => {
      const payment = searchPayment(text, currency);
      if (!payment) throw new Error("That payment could not be saved.");
      return { transactionId: "00000000-0000-4000-8000-000000000099", type: payment.type, item: payment.item, amount: payment.amount, currency: payment.currency, category: payment.category };
    },
    undo: async () => {},
  };
  return <SearchApiContext value={api}>{children}</SearchApiContext>;
}
