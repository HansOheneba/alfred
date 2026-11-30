"use client";

import Link from "next/link";
import { useCallback, useMemo, useState, type CSSProperties } from "react";

import { AlfredAvatar } from "@/app/components/alfred-avatar";
import { useCategoryLook, useCustomCategories } from "@/app/components/category-catalog";
import { categoryLook as baseLook, toneStyle, type CategoryLook } from "@/app/components/category-look";
import { Page, Sheet } from "@/app/components/form-kit";
import { Icon } from "@/app/onboarding/parts";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "@/lib/finance/categories";
import { CATEGORY_ICONS, CATEGORY_TONES, isCategoryIcon, isCategoryTone, type CategoryIcon, type CategoryStyleTone } from "@/lib/finance/category-style";
import "./add-payment.css";

type Type = "expense" | "income";
/** A category made in this form; it's saved with the payment. */
export type NewCategory = { name: string; icon: CategoryIcon; tone: CategoryStyleTone };

/** Chips shown before "More"; the rest are a tap away. */
const SHOWN = 6;
const WAYS = ["MoMo", "Cash", "Bank", "Card"];

/**
 * The floating "Add transaction" button and everything behind it: the choice
 * between telling Alfred and filling it in, the form, and making a category.
 */
export function AddPayment({ currency, today, used = [], methods = [], onSaved }: {
  currency: string;
  today: string;
  /** Categories they already use, most used first. */
  used?: string[];
  methods?: string[];
  onSaved: () => void;
}) {
  const [step, setStep] = useState<"closed" | "choose" | "form">("closed");
  const close = useCallback(() => setStep("closed"), []);
  return (
    <div className="alfred-add">
      <button type="button" className="fab" aria-haspopup="dialog" onClick={() => setStep("choose")}><Icon name="plus" />Add transaction</button>
      {step === "choose" ? <ChooseSheet onClose={close} onMyself={() => setStep("form")} /> : null}
      {step === "form" ? <PaymentForm currency={currency} today={today} used={used} methods={methods} onClose={close} onSaved={() => { close(); onSaved(); }} /> : null}
    </div>
  );
}

export function ChooseSheet({ onClose, onMyself }: { onClose: () => void; onMyself: () => void }) {
  return (
    <Sheet label="Add a transaction" onClose={onClose}>
      <div className="dialog-head">
        <h2 className="choose-title">Add a transaction</h2>
        <button type="button" className="close" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
      </div>
      <div className="choose">
        <Link href="/chat" className="option alfred" onClick={onClose}>
          <AlfredAvatar sizeClass="size-12" sizes="48px" loading="eager" />
          <span>Tell Alfred</span>
        </Link>
        <button type="button" className="option myself" onClick={onMyself}>
          <span className="icon-tile"><Icon name="pencil-simple" /></span>
          <span>Fill it in myself</span>
        </button>
      </div>
    </Sheet>
  );
}

const requestId = () => crypto.randomUUID();

export function PaymentForm({ currency, today, used, methods, onClose, onSaved, initialError = "" }: {
  currency: string;
  today: string;
  used: string[];
  methods: string[];
  onClose: () => void;
  onSaved: () => void;
  /** For the design preview: show the "Couldn't save" state straight away. */
  initialError?: string;
}) {
  const custom = useCustomCategories();
  const look = useCategoryLook();
  const [type, setType] = useState<Type>("expense");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [made, setMade] = useState<NewCategory[]>([]);
  const [making, setMaking] = useState(false);
  const [more, setMore] = useState(false);
  const [date, setDate] = useState(today);
  const ways = useMemo(() => [...new Set([...WAYS, ...methods.filter((item) => item !== "Manual / cash")])], [methods]);
  const [paid, setPaid] = useState(ways[0]);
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
    return [...new Set([...fresh, ...used.filter((item) => !other.has(item) || own.includes(item)), ...own, ...builtIn])];
  }, [custom, made, type, used]);
  const shown = more ? choices : choices.slice(0, Math.max(SHOWN, choices.indexOf(category) + 1));

  const lookOf = (name: string): CategoryLook => {
    const fresh = made.find((item) => item.name === name);
    return fresh ? { icon: fresh.icon, tone: fresh.tone } : look(name, type);
  };

  const minor = Math.round(Number(amount.replace(/,/g, "")) * 100);
  const ready = Number.isFinite(minor) && minor > 0 && description.trim() && category;

  const save = async () => {
    if (!ready) return;
    setBusy(true);
    setError("");
    const fresh = made.find((item) => item.name === category);
    const body = {
      requestId: id,
      transactionType: type,
      amount: amount.replace(/,/g, "").trim(),
      description: description.trim(),
      category,
      ...(fresh ? { categoryStyle: { icon: fresh.icon, tone: fresh.tone } } : {}),
      date,
      paymentMethod: paid,
    };
    const response = await fetch("/api/transactions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const reply = await response?.json().catch(() => null) as { ok?: boolean; text?: string } | null;
    setBusy(false);
    if (response?.ok && reply?.ok) onSaved();
    // A problem with what they typed gets its own words; anything else can simply be tried again.
    else setError(response?.status === 400 && reply?.text ? reply.text : "Couldn’t save");
  };

  return (
    <Page label="New transaction">
      <div className="top start">
        <button type="button" className="round big" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
        <h2>New transaction</h2>
      </div>
      <div className="segment" role="group" aria-label="Spent or received">
        <button type="button" aria-pressed={type === "expense"} onClick={() => { setType("expense"); setCategory(""); }}>Spent</button>
        <button type="button" aria-pressed={type === "income"} onClick={() => { setType("income"); setCategory(""); }}>Received</button>
      </div>
      <div className="amount-field">
        <span className="amount-label" aria-hidden="true">Amount</span>
        <label className="amount-input">
          <span>{currency}</span>
          <input inputMode="decimal" aria-label="Amount" placeholder="0.00" autoFocus style={{ width: `${Math.max(amount.length, 4)}ch` }} value={amount} onChange={(event) => setAmount(event.target.value)} />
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
        <button type="button" className="btn" disabled={busy || !ready} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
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
