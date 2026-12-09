"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore, type FormEvent } from "react";

import { Spinner } from "@/app/components/status";
import { Button, EmptyState, inputClass } from "@/app/components/ui";
import { formatAmount } from "@/lib/finance/money";
import type { ReviewItem } from "@/lib/web/review";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "@/lib/finance/categories";
import "./preview-review.css";

// Mirrors OUT_CHOICES and IN_CHOICES in lib/bank/ingest.ts. That module uses
// node:crypto, so it can't be imported into browser code.
const OUT_CHOICES: readonly string[] = EXPENSE_CATEGORIES;
const IN_CHOICES: readonly string[] = INCOME_CATEGORIES;

type Action = "category" | "chip_in" | "refund" | "pass_through" | "transfer" | "skip" | "lent" | "repaid" | "borrowed" | "paid_back";
type Group = { key: string; who: string; items: ReviewItem[] };

const cents = (value: string) => Math.round(Number(value) * 100);

/** Payments to the same person sit together, so one tick covers all of them. */
function groupByPayee(items: ReviewItem[]): Group[] {
  const groups = new Map<string, Group>();
  for (const item of items) {
    const key = item.payeeKey ? `${item.direction}:${item.payeeKey}` : `one:${item.id}`;
    const group = groups.get(key) ?? { key, who: item.who, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}

type LocalCategoryStore = { out: string[]; in: string[] };
type AppliedReview = { item: ReviewItem; action: Action; category?: string; note: string };
const CATEGORY_KEY = "alfred-ui-preview-custom-categories-v1";
const CATEGORY_EVENT = "alfred-ui-preview-categories-changed";
let fallbackCategories = "";
function subscribeCategories(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(CATEGORY_EVENT, callback);
  return () => { window.removeEventListener("storage", callback); window.removeEventListener(CATEGORY_EVENT, callback); };
}
function categorySnapshot() {
  try { return localStorage.getItem(CATEGORY_KEY) ?? fallbackCategories; } catch { return fallbackCategories; }
}
function readCategories(value: string): LocalCategoryStore {
  try {
    const parsed = JSON.parse(value) as Partial<LocalCategoryStore>;
    const clean = (items: unknown) => Array.isArray(items) ? items.filter((name): name is string => typeof name === "string" && name.trim().length > 0 && name.length <= 40).slice(0, 50) : [];
    return { out: clean(parsed.out), in: clean(parsed.in) };
  } catch { return { out: [], in: [] }; }
}
function writeCategories(value: LocalCategoryStore) {
  const encoded = JSON.stringify(value);
  fallbackCategories = encoded;
  try { localStorage.setItem(CATEGORY_KEY, encoded); } catch { /* The demo still works for this browser session. */ }
  window.dispatchEvent(new Event(CATEGORY_EVENT));
}
const ACTION_LABELS: Record<Action, string> = { category: "Category", chip_in: "Their share of a bill", refund: "Refund", pass_through: "For someone else", transfer: "Between my accounts", skip: "Skipped", lent: "I lent it", repaid: "Paying me back", borrowed: "Lent to me", paid_back: "Paying them back" };

export function PreviewReviewClient({ items: initialItems, timeZone }: { items: ReviewItem[]; timeZone: string }) {
  const categoryData = useSyncExternalStore(subscribeCategories, categorySnapshot, () => "");
  const customCategories = useMemo(() => readCategories(categoryData), [categoryData]);
  const [applied, setApplied] = useState<AppliedReview[]>([]);
  const [lastApplied, setLastApplied] = useState<string[]>([]);
  const [addingCategory, setAddingCategory] = useState(false);
  const [categoryName, setCategoryName] = useState("");
  const [categoryError, setCategoryError] = useState("");
  const items = initialItems.filter((item) => !applied.some((entry) => entry.item.id === item.id));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [person, setPerson] = useState("");
  const [includedFee, setIncludedFee] = useState("");
  const [remember, setRemember] = useState(true);
  // Money in that's someone's share of a bill or a refund is filed against the original spending category.
  const [share, setShare] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const [busy] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string; undo: boolean } | null>(null);

  const groups = useMemo(() => groupByPayee(items), [items]);
  const chosen = items.filter((item) => selected.has(item.id));
  const directions = new Set(chosen.map((item) => item.direction));
  const direction = directions.size === 1 ? [...directions][0] : null;
  const currency = items[0]?.currency ?? "GHS";
  const total = chosen.reduce((sum, item) => sum + cents(item.amount), 0);
  const lendable = direction === "out" && chosen.every((item) => item.payee !== "card");
  const needsPerson = direction === "out" && chosen.some((item) => item.payee === "channel");
  const repayable = direction === "in" && chosen.some((item) => item.owed);
  const borrowable = direction === "in" && chosen.every((item) => item.payee === "person");
  const payable = direction === "out" && chosen.some((item) => item.owe);
  const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone });

  function toggle(ids: string[], on: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  function run(key: string, body: Record<string, unknown>) {
    if (key === "undo") {
      setApplied((current) => current.filter((entry) => !lastApplied.includes(entry.item.id)));
      setLastApplied([]);
      setResult({ ok: true, text: "Restored the last demo selection. No live records changed.", undo: false });
      return;
    }
    const action = body.action as Action;
    const ids = body.messageIds as string[];
    const category = typeof body.category === "string" ? body.category : undefined;
    const chosenItems = initialItems.filter((item) => ids.includes(item.id));
    setApplied((current) => [...current, ...chosenItems.map((item) => ({ item, action, category, note: typeof body.description === "string" ? body.description : "" }))]);
    setLastApplied(ids);
    setResult({ ok: true, text: `${ids.length} demo payment${ids.length === 1 ? "" : "s"} ${category ? `categorised as ${category}` : `marked ${ACTION_LABELS[action].toLowerCase()}`}. Preview only; no live records changed.`, undo: true });
    setSelected(new Set()); setShare(false); setRefunding(false); setNote(""); setPerson(""); setIncludedFee("");
    setAddingCategory(false); setCategoryName(""); setCategoryError("");
  }

  function label(key: string, action: Action, category?: string) {
    void run(key, {
      action,
      messageIds: chosen.map((item) => item.id),
      remember,
      ...(category ? { category } : {}),
      ...(note.trim() ? { description: note.trim() } : {}),
      ...(person.trim() ? { person: person.trim() } : {}),
      ...(includedFee.trim() ? { includedFee: includedFee.trim() } : {}),
    });
  }

  const outChoices = [...OUT_CHOICES, ...customCategories.out];
  const inChoices = [...IN_CHOICES, ...customCategories.in];
  const categoryDirection = share || refunding ? "out" : direction ?? "out";
  const currentChoices = categoryDirection === "out" ? outChoices : inChoices;
  function createAndApply(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!addingCategory || chosen.length === 0 || !direction) return;
    const clean = categoryName.trim().replace(/\s+/g, " ");
    if (!clean) { setCategoryError("Enter a category name."); return; }
    if (clean.length > 40) { setCategoryError("Use 40 characters or fewer."); return; }
    if (currentChoices.some((name) => name.toLocaleLowerCase() === clean.toLocaleLowerCase())) { setCategoryError("That category already exists. Choose it from the list above."); return; }
    writeCategories({ ...customCategories, [categoryDirection]: [...customCategories[categoryDirection], clean] });
    label(`custom:${clean}`, refunding ? "refund" : share ? "chip_in" : "category", clean);
  }

  const chip =
    "inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong px-3.5 text-sm text-ink transition hover:border-accent/50 hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

  return (
    <form data-preview-local-form="true" onSubmit={createAndApply} className="alfred-preview-review mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6">
      <div>
        <p className="text-xs uppercase tracking-wide text-muted">
          <Link href="/ui-preview" className="hover:text-ink">
            Dashboard
          </Link>{" "}
          / Review
        </p>
        <p className="alfred-preview-review-demo">Synthetic incoming bills & payments · Changes stay in this preview</p>
        <h1 className="mt-1 font-display text-2xl font-medium leading-tight tracking-tight text-ink">Needs a label</h1>
        <p className="mt-1 text-sm text-muted">
          {items.length === 0
            ? "Everything from your bank texts is sorted."
            : `${items.length} payment${items.length === 1 ? "" : "s"} from your bank texts. Tick the ones that belong together and say what they were once.`}
        </p>
      </div>

      {result ? (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${result.ok ? "border-success/30 text-success" : "border-danger/30 text-danger"}`}
          role={result.ok ? "status" : "alert"}
        >
          <span>{result.ok ? `✓ ${result.text}` : result.text}</span>
          {result.undo ? (
            <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void run("undo", { action: "undo" })}>
              {busy === "undo" ? <Spinner className="size-3" /> : null}
              Undo
            </Button>
          ) : null}
        </div>
      ) : null}

      {items.length === 0 ? (
        <EmptyState>
          Nothing is waiting. New payments Alfred can&rsquo;t place on its own will show up here.{" "}
          <Link href="/ui-preview" className="text-accent underline-offset-2 hover:underline">
            Back to the dashboard
          </Link>
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {groups.map((group) => {
            const ids = group.items.map((item) => item.id);
            const all = ids.every((id) => selected.has(id));
            const some = !all && ids.some((id) => selected.has(id));
            const sum = group.items.reduce((value, item) => value + cents(item.amount), 0);
            const first = group.items[0];
            return (
              <li key={group.key} className={`rounded-2xl border bg-surface transition ${all ? "border-accent/60" : "border-line"}`}>
                <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--color-accent)]"
                    checked={all}
                    ref={(element) => {
                      if (element) element.indeterminate = some;
                    }}
                    onChange={(event) => toggle(ids, event.target.checked)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] text-ink">
                      {first.direction === "in" ? "From " : "To "}
                      {group.who}
                    </span>
                    <span className="block text-xs text-muted">
                      {group.items.length > 1 ? `${group.items.length} payments` : day.format(new Date(first.occurredAt))}
                      {first.payee === "channel" ? " · the text doesn't say who received it" : ""}
                      {first.owed ? (
                        <>
                          {" · owes you "}
                          <span className="amount">{formatAmount(first.owed, first.currency)}</span>
                        </>
                      ) : null}
                      {first.owe ? (
                        <>
                          {" · you owe them "}
                          <span className="amount">{formatAmount(first.owe, first.currency)}</span>
                        </>
                      ) : null}
                      {group.items.length === 1 && first.purpose ? ` · “${first.purpose}”` : ""}
                    </span>
                  </span>
                  <span className={`shrink-0 tabular-nums text-[15px] font-medium ${first.direction === "in" ? "text-income" : "text-ink"}`}>
                    {first.direction === "in" ? "+" : ""}
                    {formatAmount((sum / 100).toFixed(2), first.currency)}
                  </span>
                </label>
                {group.items.length > 1 ? (
                  <ul className="border-t border-line px-4 py-1">
                    {group.items.map((item) => (
                      <li key={item.id}>
                        <label className="flex cursor-pointer items-center gap-3 py-2 pl-7 text-sm">
                          <input
                            type="checkbox"
                            className="size-3.5 accent-[var(--color-accent)]"
                            checked={selected.has(item.id)}
                            onChange={(event) => toggle([item.id], event.target.checked)}
                          />
                          <span className="flex-1 text-muted">
                            {day.format(new Date(item.occurredAt))}
                            {item.purpose ? ` · “${item.purpose}”` : ""}
                          </span>
                          <span className="tabular-nums text-ink">{formatAmount(item.amount, item.currency)}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {chosen.length > 0 ? (
        <div className="alfred-preview-review-actions rounded-2xl border border-line bg-surface p-4">
          <div className="mx-auto flex max-w-3xl flex-col gap-3">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-ink">
                {chosen.length} selected
                {direction ? <span className="tabular-nums text-muted"> · {formatAmount((total / 100).toFixed(2), currency)}</span> : null}
              </span>
              <button type="button" className="text-xs text-muted underline-offset-4 hover:text-ink hover:underline" onClick={() => setSelected(new Set())}>
                Clear
              </button>
            </div>
            {direction ? (
              <>
                {share || refunding ? (
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={refunding ? "Which category was the refund for?" : "Which bill was it a share of?"}>
                    <span className="mr-1 text-xs text-muted">{refunding ? "Refund for which category?" : "Their share of which bill?"}</span>
                    {outChoices.map((category) => (
                      <button
                        key={category}
                        type="button"
                        className={chip}
                        disabled={busy !== null}
                        onClick={() => label(`${refunding ? "refund" : "share"}:${category}`, refunding ? "refund" : "chip_in", category)}
                      >
                        {busy === `${refunding ? "refund" : "share"}:${category}` ? <Spinner className="size-3" /> : null}
                        {category}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="text-xs text-muted underline-offset-4 hover:text-ink hover:underline"
                      onClick={() => {
                        setShare(false);
                        setRefunding(false);
                      }}
                    >
                      Back
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="What were they?">
                    {(direction === "out" ? outChoices : inChoices).map((category) => (
                      <button
                        key={category}
                        type="button"
                        className={chip}
                        disabled={busy !== null}
                        onClick={() => {
                          if (direction === "in" && category === "Refund") {
                            setRefunding(true);
                            return;
                          }
                          label(category, "category", category);
                        }}
                      >
                        {busy === category ? <Spinner className="size-3" /> : null}
                        {category}
                      </button>
                    ))}
                    {direction === "in" ? (
                      <button type="button" className={chip} disabled={busy !== null} onClick={() => setShare(true)}>
                        Their share of a bill
                      </button>
                    ) : null}
                    {lendable ? (
                      <button type="button" className={chip} disabled={busy !== null || (needsPerson && !person.trim())} onClick={() => label("lent", "lent")}>
                        {busy === "lent" ? <Spinner className="size-3" /> : null}I lent it
                      </button>
                    ) : null}
                    {repayable ? (
                      <button type="button" className={chip} disabled={busy !== null} onClick={() => label("repaid", "repaid")}>
                        {busy === "repaid" ? <Spinner className="size-3" /> : null}Paying me back
                      </button>
                    ) : null}
                    {borrowable ? (
                      <button type="button" className={chip} disabled={busy !== null} onClick={() => label("borrowed", "borrowed")}>
                        {busy === "borrowed" ? <Spinner className="size-3" /> : null}Lent to me
                      </button>
                    ) : null}
                    {payable ? (
                      <button type="button" className={chip} disabled={busy !== null} onClick={() => label("paid_back", "paid_back")}>
                        {busy === "paid_back" ? <Spinner className="size-3" /> : null}Paying them back
                      </button>
                    ) : null}
                    <button type="button" className={chip} disabled={busy !== null} onClick={() => label("pass_through", "pass_through")}>
                      {busy === "pass_through" ? <Spinner className="size-3" /> : null}For someone else
                    </button>
                    <button type="button" className={chip} disabled={busy !== null} onClick={() => label("transfer", "transfer")}>
                      {busy === "transfer" ? <Spinner className="size-3" /> : null}Between my accounts
                    </button>
                    <button type="button" className={chip} disabled={busy !== null} onClick={() => label("skip", "skip")}>
                      {busy === "skip" ? <Spinner className="size-3" /> : null}Skip
                    </button>
                  </div>
                )}
                <div className="alfred-preview-review-categoryCreate">
                  {addingCategory ? <div className="alfred-preview-review-categoryFields">
                    <label htmlFor="preview-category-name">New category name<input id="preview-category-name" className={inputClass} autoFocus value={categoryName} maxLength={80} placeholder="e.g. School fees" onChange={(event) => { setCategoryName(event.target.value); setCategoryError(""); }} aria-invalid={Boolean(categoryError)} aria-describedby="preview-category-help" /></label>
                    <div><Button type="submit" variant="primary">Create & apply</Button><Button variant="ghost" onClick={() => { setAddingCategory(false); setCategoryError(""); setCategoryName(""); }}>Cancel</Button></div>
                    {categoryError ? <p className="text-danger" role="alert">{categoryError}</p> : null}
                    <p id="preview-category-help">Saved as a demo category in this browser, ready for the next incoming payment.</p>
                  </div> : <button type="button" className="alfred-preview-review-addCategory" onClick={() => { setAddingCategory(true); setCategoryError(""); }}>+ Add category</button>}
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <label className="flex-1">
                    <span className="sr-only">Note</span>
                    <input
                      className={`${inputClass} h-9`}
                      value={note}
                      maxLength={200}
                      placeholder={share ? "Which bill, e.g. Fibre (optional)" : refunding ? "What was refunded (optional)" : "Note, e.g. Office snacks (optional)"}
                      onChange={(event) => setNote(event.target.value)}
                    />
                  </label>
                  {direction === "out" && chosen.length === 1 ? (
                    <label className="sm:w-44">
                      <span className="sr-only">Included fee</span>
                      <input
                        className={`${inputClass} h-9`}
                        inputMode="decimal"
                        value={includedFee}
                        placeholder="Included fee (optional)"
                        onChange={(event) => setIncludedFee(event.target.value)}
                      />
                    </label>
                  ) : null}
                  {needsPerson || share ? (
                    <label className="sm:w-48">
                      <span className="sr-only">{share ? "Whose share it is" : "Who received it"}</span>
                      <input
                        className={`${inputClass} h-9`}
                        value={person}
                        maxLength={120}
                        placeholder={share ? "Whose share, if sent for someone" : "Who, if you lent it"}
                        onChange={(event) => setPerson(event.target.value)}
                      />
                    </label>
                  ) : null}
                  <label className="flex items-center gap-2 text-xs text-muted">
                    <input type="checkbox" className="size-3.5 accent-[var(--color-accent)]" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
                    Remember these people
                  </label>
                </div>
              </>
            ) : (
              <p className="text-xs text-muted">You&rsquo;ve picked money in and money out. Pick one kind at a time to label them together.</p>
            )}
          </div>
        </div>
      ) : null}
      {applied.length > 0 ? <section className="alfred-preview-review-applied rounded-2xl border border-line bg-surface p-4" aria-label="Categorised demo payments"><h2>Updated in this preview</h2><ul>{applied.map((entry) => <li key={entry.item.id}><div><strong>{entry.item.who}</strong><span>{day.format(new Date(entry.item.occurredAt))}{entry.note ? ` · ${entry.note}` : ""}</span></div><span className="alfred-preview-review-categoryTag">{entry.category ?? ACTION_LABELS[entry.action]}</span><span className="tabular-nums">{formatAmount(entry.item.amount, entry.item.currency)}</span></li>)}</ul><p>These labels do not update your real transactions or budgets.</p></section> : null}
    </form>
  );
}
