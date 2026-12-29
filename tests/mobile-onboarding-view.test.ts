import { describe, expect, it, vi } from "vitest";

import { checkInText as webCheckInText, clock as webClock } from "@/app/onboarding/screens";
import { simpleLog } from "@/lib/finance/simple-log";
import { nearbyCurrencies, NEARBY_COUNTRIES } from "@/lib/finance/nearby-currencies";
import { onboardingAnswersSchema } from "@/lib/onboarding/answers";
import { flagsFor } from "@/lib/reminders/frequency";
import { setupExamples } from "@/lib/web/home-setup";

import { currencyName } from "../apps/mobile/src/lib/currency";
import { ALL_CURRENCIES, currencyIn, findCurrencies } from "../apps/mobile/src/lib/onboarding-currencies";
import {
  answersBody, checkInText, clock, currencyRows, firstProgress, firstSpend, moved, needsOnboarding, placeIn, readKept, readStatus, regionOf,
  saidBefore, setTime, SLOTS, stepsFor, timesSaid, type Progress, type StepId,
} from "../apps/mobile/src/lib/onboarding-view";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const ALL = { notifications: true, balanceTexts: true };
const ready = { ok: true, onboarded: false, currency: "GHS", nearbyCurrencies: ["KES", "UGX", "TZS"], suggestedName: "Ama" };
const start = firstProgress(readStatus(ready), "en-GH");
const at = (id: StepId, saved = false): Progress => ({ ...start, at: id, saved });
const ids = (offers = ALL) => stepsFor(offers).map((step) => step.id);

describe("the steps", () => {
  it("run from the name to the first spend, and back again", () => {
    const steps = stepsFor(ALL);
    const walked: StepId[] = [];
    for (let now: Progress | null = start; now; now = moved(now, steps, 1)) walked.push(now.at);
    expect(walked).toEqual(["name", "currency", "times", "frequency", "notifications", "texts", "spend"]);
    expect(moved(at("currency"), steps, -1)?.at).toBe("name");
    expect(moved(at("name"), steps, -1)).toBeNull();
  });

  it("leave out what this phone or server can't do, both ways", () => {
    const steps = stepsFor({ notifications: false, balanceTexts: false });
    expect(steps.map((step) => step.id)).toEqual(["name", "currency", "times", "frequency", "spend"]);
    expect(moved(at("frequency"), steps, 1)?.at).toBe("spend");
    expect(moved(at("spend"), steps, -1)?.at).toBe("frequency");
  });

  it("carry on after a step that has since gone", () => {
    const steps = stepsFor({ notifications: false, balanceTexts: true });
    expect(steps[placeIn(steps, "notifications")].id).toBe("texts");
  });

  it("repeat the last answer as the person's own words", () => {
    const steps = stepsFor(ALL);
    expect(saidBefore(steps, at("name"))).toBeNull();
    expect(saidBefore(steps, at("currency"))).toBe("Ama");
    expect(saidBefore(steps, at("times"))).toBe("Ghana cedi");
    expect(saidBefore(steps, at("notifications"))).toBe("Three times a day");
  });

  it("save every answer before anything that needs the account", () => {
    const saving = stepsFor(ALL).findIndex((step) => step.saves);
    expect(ids().slice(0, saving)).toEqual(["name", "currency", "times"]);
  });
});

describe("who sees it", () => {
  const fresh = readStatus(ready);
  const done = readStatus({ ...ready, onboarded: true });

  it("is someone new, or someone who stopped halfway here", () => {
    expect(needsOnboarding(fresh, null)).toBe(true);
    expect(needsOnboarding(fresh, at("times"))).toBe(true);
    expect(needsOnboarding(done, at("texts", true))).toBe(true);
  });

  it("is not someone who finished, here or on the web", () => {
    expect(needsOnboarding(done, null)).toBe(false);
    expect(needsOnboarding(done, at("times"))).toBe(false);
    expect(needsOnboarding(fresh, "finished")).toBe(false);
  });

  it("is nobody while the server can't take the answers or can't be reached", () => {
    expect(needsOnboarding(readStatus({ ok: true, onboarded: false }), null)).toBe(false);
    expect(needsOnboarding(null, null)).toBe(false);
    expect(readStatus({ ok: false })).toBeNull();
  });

  it("gets back what they had answered, and starts again from anything unreadable", () => {
    const kept = { ...at("frequency"), answers: { ...start.answers, name: "Kofi" } };
    expect(readKept(JSON.stringify(kept))).toEqual(kept);
    expect(readKept(JSON.stringify("finished"))).toBe("finished");
    for (const bad of [null, "", "{", "{}", "7", JSON.stringify({ ...kept, at: "gone" }), JSON.stringify({ ...kept, answers: { ...kept.answers, times: {} } })]) expect(readKept(bad)).toBeNull();
  });
});

describe("the money step", () => {
  it("starts from the phone's region, then the server's guess, then dollars", () => {
    expect(start.answers).toMatchObject({ name: "Ama", currency: "GHS" });
    expect(firstProgress(readStatus(ready), "en").answers.currency).toBe("KES");
    expect(firstProgress(null, "en").answers.currency).toBe("USD");
  });

  it("reads the region however iOS writes it", () => {
    expect(["en-GH", "en_GH", "zh-Hans-CN", "en-US-u-rg-ghzzzz", "en_US@rg=ghzzzz", "en", "en-Latn"].map(regionOf)).toEqual(["GH", "GH", "CN", "GH", "GH", null, null]);
  });

  it("knows the same currency for every country as the web, by the same name", () => {
    for (const country of NEARBY_COUNTRIES) expect(currencyIn(country), country).toBe(nearbyCurrencies(country)[0]);
    for (const { code, name } of ALL_CURRENCIES) expect(name.replace("ʻ", "’").toLowerCase()).toBe(currencyName(code).replace("ʻ", "’").toLowerCase());
  });

  it("shows three, with their own first and one from the full list on top", () => {
    expect(currencyRows("GHS", "GHS")).toEqual(["GHS", "NGN", "USD"]);
    expect(currencyRows("KES", "KES")).toEqual(["KES", "GHS", "NGN"]);
    expect(currencyRows("GHS", "XOF")).toEqual(["XOF", "GHS", "NGN"]);
  });

  it("finds one by its code or name", () => {
    expect(findCurrencies("rand").map((item) => item.code)).toEqual(["ZAR"]);
    expect(findCurrencies(" xof ").map((item) => item.name)).toEqual(["West African CFA franc"]);
    expect(findCurrencies("")).toHaveLength(ALL_CURRENCIES.length);
    expect(findCurrencies("zzz")).toEqual([]);
  });
});

describe("the check-in steps", () => {
  it("say the times as the web does", () => {
    for (const time of ["00:05", "08:00", "12:00", "13:30", "23:59"]) expect(clock(time)).toBe(webClock(time));
    for (const slot of SLOTS) expect(checkInText(slot, "Ama")).toBe(webCheckInText(slot, "Ama"));
    expect(timesSaid(start.answers.times, "three")).toBe("8:00 AM, 1:00 PM and 7:00 PM");
    expect(timesSaid(start.answers.times, "once")).toBe("7:00 PM");
  });

  it("keep each time in its own part of the day", () => {
    expect(setTime(start.answers.times, "afternoon", 14 * 60 + 5).afternoon).toBe("14:05");
    expect(setTime(start.answers.times, "afternoon", 9 * 60).afternoon).toBe("12:00");
  });

  it.each(["once", "three"] as const)("save %s in the shape the server takes", (frequency) => {
    const body = answersBody({ ...start.answers, frequency });
    expect(onboardingAnswersSchema.parse(body)).toEqual(body);
    const on = flagsFor(frequency);
    expect([body.checkIns.morning.enabled, body.checkIns.afternoon.enabled, body.checkIns.evening.enabled]).toEqual([on.morning, on.commute, on.evening]);
  });
});

describe("the first spend", () => {
  it("is one the server reads without the model, the same as the web's, in every currency", () => {
    for (const { code } of ALL_CURRENCIES) {
      expect(firstSpend(code)).toBe(setupExamples(code)[0]);
      expect(simpleLog(firstSpend(code), code), code).toMatchObject({ item: "Lunch", currency: code, category: "Food" });
    }
  });
});
