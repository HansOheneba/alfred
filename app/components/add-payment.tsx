"use client";

import { announceLedgerChange } from "@/app/components/ledger-events";
import { TELL_ALFRED } from "@/lib/web/tell-alfred";
import Link from "next/link";
import { useMemo, useState, type CSSProperties } from "react";

import { useCategoryLook, useCustomCategories } from "@/app/components/category-catalog";
import { categoryLook as baseLook, toneStyle, type CategoryLook } from "@/app/components/category-look";
import { Page, Sheet } from "@/app/components/form-kit";
import { LinkPendingIcon } from "@/app/components/link-pending";
import { BusyLabel } from "@/app/components/status";
import { Icon } from "@/app/onboarding/parts";
import { UNKNOWN_ACCOUNT } from "@/lib/bank/source-name";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "@/lib/finance/categories";
import { CATEGORY_ICONS, CATEGORY_TONES, isCategoryIcon, isCategoryTone, type CategoryIcon, type CategoryStyleTone } from "@/lib/finance/category-style";
import "./add-payment.css";

type Type = "expense" | "income";
/** A category made in this form; it's saved with the payment. */
export type NewCategory = { name: string; icon: CategoryIcon; tone: CategoryStyleTone };

/** Chips shown before "More"; the rest are a tap away. */
const SHOWN = 6;
const WAYS = ["MoMo", "Cash", "Bank", "Card"];

// These live in a plain module so pages drawn on the server can use them too.
export { ADD_FROM_ACTIVITY, TELL_ALFRED, backFrom, tellAlfred, type TellAlfredFrom } from "@/lib/web/tell-alfred";

/**
 * The floating "Tell Alfred" button. Its label and chat icon say where it goes: chat, where a payment is
 * typed in a few words. Filling one in by hand is "Fill it in myself", under the message box there.
 */
export function AddPayment({ href = TELL_ALFRED }: { href?: string }) {
  return (
    <div className="alfred-add">
      <Link href={href} className="fab"><LinkPendingIcon className="size-5"><Icon name="chat-circle-dots" /></LinkPendingIcon>Tell Alfred</Link>
    </div>
  );
}

/** Under chat's message box: the quiet way to fill a payment in by hand, with the same form as editing one. */
export function FillItInMyself({ currency, today, onSaved, startOpen = false }: { currency: string; today: string; onSaved: (saved?: SavedPayment) => void; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <>
      <button type="button" className="alfred-production-chat-myself" aria-haspopup="dialog" onClick={() => setOpen(true)}>Fill it in myself</button>
      {open ? <div className="alfred-add"><PaymentForm currency={currency} today={today} used={[]} methods={[]} onClose={() => setOpen(false)} onSaved={(_changes, saved) => { setOpen(false); onSaved(saved); }} /></div> : null}
    </>
  );
}

const requestId = () => crypto.randomUUID();

/** A payment as it is before an edit. */
export type PaymentStart = { transactionId: string; type: Type; amount: string; description: string; category: string; date: string; paid: string };
/** A payment the form added, as the server saved it. */
export type SavedPayment = { transactionId: string; description: string; amount: string; currency: string; category: string; transactionDate: string };

/** What an edit changed, by field name, as /api/transactions PATCH takes it. */
export type PaymentChanges = Partial<Record<"transactionType" | "amount" | "description" | "category" | "date" | "paymentMethod", string>>;

/** How a payment was paid, in one order for adding and editing: the usual ways, then their own, then the one it has. */
export function paymentWays(methods: string[], current?: string): string[] {
  return [...new Set([...WAYS, ...methods.filter((item) => item !== "Manual / cash" && item !== UNKNOWN_ACCOUNT), ...(current ? [current] : [])])];
}

/** The one payment form, for adding and for editing: the same fields, chips, "Paid with" choices, order and labels. */
export function PaymentForm({ currency, today, used, methods, onClose, onSaved, initialError = "", editing }: {
  currency: string;
  today: string;
  used: string[];
  methods: string[];
  onClose: () => void;
  onSaved: (changes?: PaymentChanges, saved?: SavedPayment) => void;
  /** For the design preview: show the "Couldn't save" state straight away. */
  initialError?: string;
  /** The payment being edited; without it the form adds a new one. */
  editing?: PaymentStart;
}) {
  const custom = useCustomCategories();
  const look = useCategoryLook();
  const [type, setType] = useState<Type>(editing?.type ?? "expense");
  const [amount, setAmount] = useState(editing?.amount ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [category, setCategory] = useState(editing?.category ?? "");
  const [made, setMade] = useState<NewCategory[]>([]);
  const [making, setMaking] = useState(false);
  const [more, setMore] = useState(false);
  const [date, setDate] = useState(editing?.date ?? today);
  const ways = useMemo(() => paymentWays(methods, editing?.paid), [methods, editing?.paid]);
  const [paid, setPaid] = useState(editing?.paid ?? ways[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);
  // One id per form, so pressing Save again after a lost reply can't log the payment twice.
  const [id] = useState(requestId);

  const choices = useMemo(() => {
    const own = custom.filter((item) => item.type === type).map((item) => item.name);
    const builtIn: readonly string[] = type === "expense" ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
    const fresh = made.map((item) => item.name);
    // Activity's list mixes spending and income names; keep the ones known to be the other kind out.
    const other = new Set<string>([...(type === "expense" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES), ...custom.filter((item) => item.type !== type).map((item) => item.name)]);
    const current = editing && editing.type === type ? [editing.category] : [];
    return [...new Set([...fresh, ...current, ...used.filter((item) => !other.has(item) || own.includes(item)), ...own, ...builtIn])];
  }, [custom, made, type, used, editing]);
  const shown = more ? choices : choices.slice(0, Math.max(SHOWN, choices.indexOf(category) + 1));

  const lookOf = (name: string): CategoryLook => {
    const fresh = made.find((item) => item.name === name);
    return fresh ? { icon: fresh.icon, tone: fresh.tone } : look(name, type);
  };

  const minor = Math.round(Number(amount.replace(/,/g, "")) * 100);
  const ready = Number.isFinite(minor) && minor > 0 && description.trim() && category;

  const save = async () => {
    if (!ready) return;
    const fresh = made.find((item) => item.name === category);
    const style = fresh ? { categoryStyle: { icon: fresh.icon, tone: fresh.tone } } : {};
    const cleanAmount = amount.replace(/,/g, "").trim();
    let request: RequestInit;
    let changes: PaymentChanges | undefined;
    if (editing) {
      changes = {};
      if (type !== editing.type) changes.transactionType = type;
      if (Math.round(Number(cleanAmount) * 100) !== Math.round(Number(editing.amount) * 100)) changes.amount = cleanAmount;
      if (description.trim() !== editing.description) changes.description = description.trim();
      if (category !== editing.category || changes.transactionType) changes.category = category;
      if (date !== editing.date) changes.date = date;
      if (paid !== editing.paid) changes.paymentMethod = paid;
      if (!Object.keys(changes).length) { onClose(); return; }
      request = { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ transactionId: editing.transactionId, changes: { ...changes, ...(fresh && changes.category === fresh.name ? style : {}) } }) };
    } else {
      request = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ requestId: id, transactionType: type, amount: cleanAmount, description: description.trim(), category, ...style, date, paymentMethod: paid }) };
    }
    setBusy(true);
    setError("");
    const response = await fetch("/api/transactions", request).catch(() => null);
    const reply = await response?.json().catch(() => null) as { ok?: boolean; text?: string; transaction?: SavedPayment } | null;
    setBusy(false);
    if (response?.ok && reply?.ok) { announceLedgerChange(); onSaved(changes, reply.transaction); }
    // A problem with what they typed gets its own words; anything else can simply be tried again.
    else setError(response?.status === 400 && reply?.text ? reply.text : "Couldn’t save");
  };

  const title = editing ? "Edit payment" : "New transaction";
  return (
    <Page label={title} onEscape={onClose}>
      <div className="top start">
        <button type="button" className="round big" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
        <h2>{title}</h2>
      </div>
      <div className="segment" role="group" aria-label="Spent or received">
        <button type="button" aria-pressed={type === "expense"} onClick={() => { setType("expense"); setCategory(""); }}>Spent</button>
        <button type="button" aria-pressed={type === "income"} onClick={() => { setType("income"); setCategory(""); }}>Received</button>
      </div>
      <div className="amount-field">
        <span className="amount-label" aria-hidden="true">Amount</span>
        <label className="amount-input">
          <span>{currency}</span>
          <input inputMode="decimal" aria-label="Amount" placeholder="0.00" autoFocus={!editing} style={{ width: `${Math.max(amount.length, 4)}ch` }} value={amount} onChange={(event) => setAmount(event.target.value)} />
        </label>
      </div>
      <label className="field-block">
        <span>What was it?</span>
        <input value={description} maxLength={200} onChange={(event) => setDescription(event.target.value)} />
      </label>
      <fieldset className="field-block">
        <legend>Category</legend>
        <div className="pick">
          {shown.map((item) => {
            const itemLook = lookOf(item);
            return <button key={item} type="button" className="with-tile" aria-pressed={category === item} onClick={() => setCategory(item)}><span className="tile" style={toneStyle(itemLook.tone) as CSSProperties}><Icon name={itemLook.icon} /></span>{item}</button>;
          })}
          {!more && choices.length > shown.length ? <button type="button" className="new" onClick={() => setMore(true)}><Icon name="dots-three" />More</button> : null}
          <button type="button" className="new" onClick={() => setMaking(true)}><Icon name="plus" />New</button>
        </div>
      </fieldset>
      <div className="pair">
        <label className="field-block">
          <span>When</span>
          <input type="date" value={date} max={today} onChange={(event) => setDate(event.target.value)} />
        </label>
        <label className="field-block">
          <span>Paid with</span>
          <select value={paid} onChange={(event) => setPaid(event.target.value)}>
            {ways.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
      </div>
      <div className="grow" />
      {error ? (
        <div className="not-saved" role="alert">
          <Icon name="info" />
          <span>{error}</span>
          {error === "Couldn’t save" ? <button type="button" disabled={busy} onClick={() => void save()}>Try again</button> : null}
        </div>
      ) : null}
      <div className="actions">
        <button type="button" className="btn cancel" onClick={onClose}>Cancel</button>
        <button type="button" className="btn" disabled={busy || !ready} aria-busy={busy} onClick={() => void save()}><BusyLabel busy={busy}>{editing ? "Save changes" : "Save"}</BusyLabel></button>
      </div>
      {making ? (
        <NewCategorySheet
          type={type}
          taken={choices}
          onClose={() => setMaking(false)}
          onAdd={(item) => {
            // A name they already have just picks that category; only a new one carries an icon and colour.
            if (!choices.includes(item.name) || made.some((other) => other.name === item.name)) setMade([item, ...made.filter((other) => other.name !== item.name)]);
            setCategory(item.name);
            setMaking(false);
          }}
        />
      ) : null}
    </Page>
  );
}

/** Name a category and pick its icon and colour. It's saved with the payment, so nothing is stored here. */
export function NewCategorySheet({ type, taken, onClose, onAdd, initialName = "" }: {
  type: Type;
  taken: string[];
  onClose: () => void;
  onAdd: (category: NewCategory) => void;
  initialName?: string;
}) {
  const [name, setName] = useState(initialName);
  const [picked, setPicked] = useState<{ icon?: CategoryIcon; tone?: CategoryStyleTone }>({});
  // Until they choose, the icon and colour follow the name, the way Alfred would pick them.
  const guess = baseLook(name, type);
  const icon: CategoryIcon = picked.icon ?? (isCategoryIcon(guess.icon) ? guess.icon : "tag");
  const tone: CategoryStyleTone = picked.tone ?? (isCategoryTone(guess.tone) && guess.tone !== "other" ? guess.tone : "rent");
  const setIcon = (value: CategoryIcon) => setPicked({ ...picked, icon: value });
  const setTone = (value: CategoryStyleTone) => setPicked({ ...picked, tone: value });
  const clean = name.trim().replace(/\s+/g, " ");
  const existing = taken.find((item) => item.toLowerCase() === clean.toLowerCase());
  return (
    <Sheet label="New category" onClose={onClose}>
      <div className="sheet-title">
        <h2>New category</h2>
        <button type="button" className="close" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
      </div>
      <label className="field-block">
        <span>Name</span>
        <span className="name-input">
          <span className="tile" style={toneStyle(tone) as CSSProperties}><Icon name={icon} /></span>
          <input autoFocus maxLength={40} value={name} onChange={(event) => setName(event.target.value)} />
        </span>
      </label>
      <fieldset className="field-block">
        <legend>Icon</legend>
        <div className="icon-grid">
          {CATEGORY_ICONS.map((item) => <button key={item} type="button" aria-label={item.replace(/-/g, " ")} aria-pressed={icon === item} onClick={() => setIcon(item)}><Icon name={item} /></button>)}
        </div>
      </fieldset>
      <fieldset className="field-block">
        <legend>Colour</legend>
        <div className="swatches">
          {CATEGORY_TONES.map((item) => <button key={item} type="button" aria-label={item} aria-pressed={tone === item} style={toneStyle(item) as CSSProperties} onClick={() => setTone(item)} />)}
        </div>
      </fieldset>
      <div className="actions">
        <button type="button" className="btn cancel" onClick={onClose}>Cancel</button>
        <button
          type="button"
          className="btn"
          disabled={!clean}
          onClick={() => existing ? onAdd({ name: existing, icon, tone }) : onAdd({ name: clean, icon, tone })}
        >
          Add category
        </button>
      </div>
    </Sheet>
  );
}
