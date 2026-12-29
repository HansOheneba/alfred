import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

import { CURRENCY_CHANGE_NOTE as chatCurrencyNote } from "@/lib/accounts/preference-management";
import { budgetCategory } from "@/lib/finance/budget-save";
import { offerText as webOfferText } from "@/lib/finance/budget-offer";
import { EXPENSE_CATEGORIES as WEB_EXPENSE, INCOME_CATEGORIES as WEB_INCOME } from "@/lib/finance/categories";
import { fallbackCategory as webFallback, mergeTargets as webMergeTargets } from "@/lib/finance/category-remove";
import { currencyName as webCurrencyName, flagFor as webFlagFor } from "@/lib/finance/currency-names";
import { REMOVE_NOTE as WEB_REMOVE_NOTE, removeQuestion as webRemoveQuestion } from "@/lib/finance/remove-copy";
import type { CategoryRecord } from "@/lib/finance/types";
import { flagsFor as webFlagsFor, pickCheckinTime as webPickCheckinTime, SETTINGS_FREQUENCIES as WEB_FREQUENCIES } from "@/lib/reminders/frequency";
import { SLOT_RANGE as WEB_SLOT_RANGE } from "@/lib/reminders/slot-range";
import { appSettings } from "@/lib/web/app-settings";

import { budgetCategories, EXPENSE_CATEGORIES, fallbackCategory, INCOME_CATEGORIES, matchingName, mergeTargets, paymentCategories, type CustomCategory } from "../apps/mobile/src/lib/categories";
import { offerAmount, offerText, quickAmounts, startAmount } from "../apps/mobile/src/lib/budget-edit";
import { CURRENCIES, CURRENCY_CHANGE_NOTE, currencyChoices, currencyName, flagFor } from "../apps/mobile/src/lib/currency";
import type { LedgerRow } from "../apps/mobile/src/lib/overview-view";
import { draftReady, editedRow, isEditable, paymentChanges, paymentStart, paymentWays, REMOVE_NOTE, removeQuestion, type PaymentDraft } from "../apps/mobile/src/lib/payment-edit";
import { applyPatch, checkinFields, flagsFor, pickCheckinTime, SETTINGS_FREQUENCIES, SLOT_RANGE, type SlotKey } from "../apps/mobile/src/lib/settings-view";

const { editedRow: webEditedRow } = await import("@/app/activity/activity");
const { paymentWays: webPaymentWays } = await import("@/app/components/add-payment");
const { quickAmounts: webQuickAmounts } = await import("@/app/budgets/budgets");

const ID = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const row = (over: Partial<LedgerRow> = {}): LedgerRow =>
  ({ id: ID, date: "2026-12-08", type: "expense", minor: 3_000, amount: "30.00", currency: "GHS", category: "Food", description: "Lunch", paymentMethod: "MoMo", ...over });
const own = (name: string, type: "expense" | "income"): CategoryRecord & CustomCategory =>
  ({ categoryId: `own-${name}`, userId: "fictional-owner", name, type, createdAt: "2026-11-01T00:00:00Z", rowNumber: 1 });
const CUSTOM = [own("Gym", "expense"), own("Side hustle", "income"), own("Kids", "expense")];

describe("the app's categories match the web's", () => {
  it("has the same built-in lists", () => {
    expect(EXPENSE_CATEGORIES).toEqual(WEB_EXPENSE);
    expect(INCOME_CATEGORIES).toEqual(WEB_INCOME);
  });

  it("orders the payment form's chips: typed, the payment's own, used, their own, then built-in", () => {
    const used = ["Transport", "Salary", "Gym", "Old name"];
    expect(paymentCategories({ type: "expense", start: { type: "expense", category: "Social" }, used, custom: CUSTOM, made: ["Pets"] }))
      .toEqual(["Pets", "Social", "Transport", "Gym", "Old name", "Kids", ...WEB_EXPENSE.filter((name) => name !== "Social" && name !== "Transport")]);
    expect(paymentCategories({ type: "income", start: { type: "expense", category: "Social" }, used, custom: CUSTOM, made: [] }))
      .toEqual(["Salary", "Old name", "Side hustle", "Business", "Gift", "Refund", "Other"]);
  });

  it("offers a new budget only spending categories without one, the web's way", () => {
    const web = (used: string[], taken: string[]) =>
      [...new Set([...used, ...CUSTOM.filter((item) => item.type === "expense").map((item) => item.name), ...WEB_EXPENSE])]
        .filter((item) => budgetCategory(item, CUSTOM).ok && !taken.includes(item) && item !== "Savings").slice(0, 12);
    for (const [used, taken] of [[[], []], [["Transport", "Salary", "Side hustle", "Savings", "Investment", "Gym", "Unknown"], ["Food"]], [["Business", "Gift", "Refund", "Kids"], ["Gym", "Misc"]]] as const) {
      expect(budgetCategories({ used, custom: CUSTOM, taken })).toEqual(web([...used], [...taken]));
    }
  });

  it("leaves out Other, money in that a budget would quietly save as Misc", () => {
    expect(budgetCategory("Other", CUSTOM)).toEqual({ ok: true, name: "Misc" });
    expect(budgetCategories({ used: ["Other"], custom: CUSTOM, taken: [] })).not.toContain("Other");
  });

  it("moves a removed category's payments where the web would", () => {
    for (const category of CUSTOM) {
      expect(fallbackCategory(category.type)).toBe(webFallback(category.type));
      expect(mergeTargets(category, CUSTOM)).toEqual(webMergeTargets(category, CUSTOM));
    }
  });

  it("picks an existing category when a typed name matches one, whatever its case", () => {
    expect(matchingName("  rent   &  HOME ", WEB_EXPENSE)).toBe("Rent & home");
    expect(matchingName("  Dog   food ", WEB_EXPENSE)).toBe("Dog food");
  });
});

describe("editing a payment in the app", () => {
  it("edits only payments logged in Alfred", () => {
    expect(isEditable(row())).toBe(true);
    expect(isEditable(row({ id: "bank-message-42" }))).toBe(false);
    expect(isEditable({ ...row(), type: "transfer", from: "MoMo", to: "Absa" })).toBe(false);
  });

  it("sends nothing when nothing changed, and only what changed otherwise", () => {
    const start = paymentStart(row({ paymentMethod: "" }));
    expect(start).toEqual({ type: "expense", amount: "30.00", description: "Lunch", category: "Food", date: "2026-12-08", paid: "Manual / cash" });
    expect(paymentChanges(start, { ...start, amount: "30" })).toBeNull();
    expect(paymentChanges(start, { ...start, amount: " 1,250.5 ", description: " Team lunch " })).toEqual({ amount: "1250.5", description: "Team lunch" });
    expect(paymentChanges(start, { ...start, date: "2026-12-01", paid: "Cash" })).toEqual({ date: "2026-12-01", paymentMethod: "Cash" });
  });

  it("sends the category with a new kind, even when its name is the same", () => {
    const start = paymentStart(row());
    expect(paymentChanges(start, { ...start, type: "income" })).toEqual({ transactionType: "income", category: "Food" });
    expect(paymentChanges(start, { ...start, type: "income", category: "Salary" })).toEqual({ transactionType: "income", category: "Salary" });
  });

  it("is ready to save with a positive amount, a name and a category", () => {
    const draft: PaymentDraft = paymentStart(row());
    expect(draftReady(draft)).toBe(true);
    for (const bad of [{ amount: "0" }, { amount: "abc" }, { amount: "-5" }, { description: "  " }, { category: "" }]) expect(draftReady({ ...draft, ...bad })).toBe(false);
  });

  it("shows a saved edit as the web's Activity does", () => {
    const before = row();
    for (const changes of [{ amount: "1,250.5", description: "Team lunch", category: "Social" }, { transactionType: "income", category: "Salary", date: "2026-11-29" }, { paymentMethod: "Card" }]) {
      expect(editedRow(before, changes)).toEqual(webEditedRow(before, { ...changes, amount: "amount" in changes ? changes.amount : before.amount }));
    }
  });

  it("lists the web's Paid with choices", () => {
    for (const [methods, current] of [[[], undefined], [["Revolut", "Manual / cash", "Account not known yet", "MoMo"], "Manual / cash"], [["Absa"], "Absa"]] as const) {
      expect(paymentWays(methods, current)).toEqual(webPaymentWays([...methods], current));
    }
  });

  it("asks before removing in the web's words", () => {
    expect(REMOVE_NOTE).toBe(WEB_REMOVE_NOTE);
    expect(removeQuestion("Lunch")).toBe(webRemoveQuestion("Lunch"));
  });
});

describe("budgets in the app", () => {
  it.each([0, 4_999, 15_000, 25_000, 99_000, 150_000, 720_000])("suggests the web's quick amounts from %i", (minor) => {
    expect(quickAmounts(minor)).toEqual(webQuickAmounts(minor));
  });

  it("offers a limit in the web's words, and sets it in the amount the web sends", () => {
    expect(offerText("Food", 24_049, "GHS")).toBe(webOfferText("Food", 24_049, "GHS"));
    expect(offerText("Rent & home", 1_234_567_00, "NGN")).toBe(webOfferText("Rent & home", 1_234_567_00, "NGN"));
    expect(offerAmount(24_049)).toBe("240.49");
  });

  it("starts the amount at the limit to change, or the offer to change, without separators", () => {
    expect(startAmount({ budgetMinor: 1_250_000 })).toBe("12500.00");
    expect(startAmount({ offerMinor: 24_049 })).toBe("240");
    expect(startAmount(null)).toBe("");
  });
});

describe("Settings in the app", () => {
  const account = {
    preferredName: "Ama", currency: "GHS", timezone: "Africa/Accra", communicationPreference: "concise" as const, financialGoals: "",
    telegramUserId: "", telegramLocked: false, morningEnabled: false, commuteEnabled: false, eveningEnabled: true,
    morningTime: "07:30", commuteTime: "13:00", eveningTime: "19:00",
  };
  const flags = { budgetAlerts: true, newsEmails: true, milestones: true };
  const settings = appSettings(account, { email: "ama@example.invalid", hasPassword: false }, flags);

  it("offers the web's check-in choices and parts of the day", () => {
    expect(SETTINGS_FREQUENCIES.map((item) => item.value).sort()).toEqual(WEB_FREQUENCIES.map((item) => item.value).sort());
    for (const item of SETTINGS_FREQUENCIES) expect(flagsFor(item.value)).toEqual(webFlagsFor(item.value));
    expect(SLOT_RANGE).toEqual(WEB_SLOT_RANGE);
  });

  it("moves or fits a picked check-in time as the web does", () => {
    const once = checkinFields(settings.checkins);
    const three = { ...once, morningEnabled: true, commuteEnabled: true };
    for (const times of [once, three]) for (const slot of ["morning", "commute", "evening"] as SlotKey[]) for (const value of ["06:15", "12:00", "16:59", "17:00", "23:45"]) {
      expect(pickCheckinTime(times, slot, value)).toEqual(webPickCheckinTime(times, slot, value));
    }
  });

  it("shows a change while it saves as the server will answer once it has", () => {
    const patches = [{ preferredName: " Kofi " }, { currency: "USD" }, { morningEnabled: true, commuteEnabled: true, eveningEnabled: true }, pickCheckinTime(checkinFields(settings.checkins), "evening", "08:00")];
    for (const patch of patches) expect(applyPatch(settings, patch)).toEqual(appSettings({ ...account, ...patch }, { email: "ama@example.invalid", hasPassword: false }, flags));
  });

  it("names currencies and warns about a change in the web's words", () => {
    for (const code of [...CURRENCIES, "XOF", "JPY"]) {
      expect(currencyName(code)).toBe(webCurrencyName(code));
      expect(flagFor(code)).toBe(webFlagFor(code));
    }
    expect(CURRENCY_CHANGE_NOTE).toBe(chatCurrencyNote);
  });

  it("lists the current currency first, then finds others by code or name", () => {
    expect(currencyChoices("", "JPY")).toEqual(["JPY", ...CURRENCIES]);
    expect(currencyChoices(" ", "GHS")).toEqual(CURRENCIES);
    expect(currencyChoices("naira", "GHS")).toEqual(["NGN"]);
    expect(currencyChoices("usd", "GHS")).toContain("USD");
  });

  it("knows every currency without the iPhone's help, which has no list of them", () => {
    const { DisplayNames, supportedValuesOf } = Intl;
    Object.assign(Intl, { DisplayNames: undefined, supportedValuesOf: undefined });
    try {
      expect([currencyName("ZAR"), currencyName("CAD")]).toEqual(["South African rand", "Canadian dollar"]);
      expect(currencyChoices("yen", "GHS")).toEqual(["JPY"]);
    } finally {
      Object.assign(Intl, { DisplayNames, supportedValuesOf });
    }
  });
});
