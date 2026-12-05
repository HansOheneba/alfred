import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BusyLabel } from "@/app/components/status";

const button = (busy: boolean) => {
  const label: Parameters<typeof BusyLabel>[0] = { busy, children: "Save changes" };
  return renderToStaticMarkup(createElement("button", { type: "button" }, createElement(BusyLabel, label)));
};

describe("a button's busy label", () => {
  it("shows only the label while idle", () => {
    const markup = button(false);
    expect(markup).toContain("Save changes");
    expect(markup).not.toContain("alfred-spin");
    expect(markup).not.toContain("data-busy");
  });

  it("keeps the label, as the button's name and its size, and puts a spinner over it while busy", () => {
    const markup = button(true);
    expect(markup).toContain("Save changes");
    expect(markup).not.toMatch(/Saving|…/);
    expect(markup).toContain('data-busy="true"');
    expect(markup).toMatch(/<span class="alfred-spin[^"]*" aria-hidden="true"><\/span>/);
  });
});
