import { describe, expect, it } from "vitest";

import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "../apps/mobile/src/lib/categories";
import { categoryLook } from "../apps/mobile/src/lib/category-look";

const icon = (name: string, type?: "income") => categoryLook(name, type).icon;

describe("category icons", () => {
  it("gives every built-in category one of its own", () => {
    for (const icons of [EXPENSE_CATEGORIES.map((name) => icon(name)), INCOME_CATEGORIES.map((name) => icon(name, "income"))]) {
      expect(new Set(icons).size).toBe(icons.length);
      expect(icons).not.toContain("tag.fill");
    }
  });

  it("fits one to a category they add, and falls back to a tag", () => {
    expect(["School fees", "Church", "Pets", "Hospital", "Petrol"].map((name) => icon(name))).toEqual(["graduationcap.fill", "building.columns.fill", "pawprint.fill", "cross.case.fill", "car.fill"]);
    expect(icon("Side work", "income")).toBe("briefcase.fill");
    expect(icon("Something new")).toBe("tag.fill");
  });

  it("isn't fooled by a word inside another", () => {
    expect(["Childcare", "Parents", "Education", "Coffee"].map((name) => icon(name))).toEqual(["tag.fill", "person.2.fill", "tag.fill", "tag.fill"]);
  });
});
