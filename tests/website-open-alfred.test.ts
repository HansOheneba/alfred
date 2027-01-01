import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BetaSite } from "@/app/beta/site";
import { APP_URL } from "@/lib/config";

describe("the website for someone who already has Alfred", () => {
  it("offers Open Alfred first, and another email only when asked", () => {
    const html = renderToStaticMarkup(createElement(BetaSite, { member: true }));
    expect(html).toContain(`href="${APP_URL}/"`);
    expect(html.match(/Open Alfred/g)?.length).toBe(3);
    expect(html).not.toContain('type="email"');
    expect(html).not.toContain("Join the waitlist");
    expect(html).not.toContain("Get your invite");
    expect(html.match(/Add another email/g)?.length).toBe(2);
    expect(html.indexOf("Open Alfred", html.indexOf('id="join"'))).toBeLessThan(html.indexOf("Add another email"));
  });

  it("still asks everyone else for an email", () => {
    const html = renderToStaticMarkup(createElement(BetaSite, { member: false }));
    expect(html).toContain('type="email"');
    expect(html).toContain("Join the waitlist");
    expect(html).not.toContain("Open Alfred");
  });
});
