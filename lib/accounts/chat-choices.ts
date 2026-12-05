import type { InlineButton } from "@/lib/telegram/client";

/** An answer button under Alfred's question in the web chat: a choice to send back, or a link. */
export type ChatChoice = { label: string; choice: string; href?: undefined; remember?: string } | { label: string; href: string; choice?: undefined; remember?: undefined };

/** Telegram's answer buttons as web chat choices; links stay on the site. */
export function chatChoices(buttons: InlineButton[][] | undefined): ChatChoice[][] {
  return (buttons ?? [])
    .map((row) =>
      row.flatMap((button): ChatChoice[] => {
        if (button.url) return [{ label: button.text, href: new URL(button.url).pathname }];
        // Bank label answers ("b:"), which category a merchant goes under ("m:"), and whether a text repeats an earlier one ("d:").
        return button.callbackData && /^[bdm]:/.test(button.callbackData) ? [{ label: button.text, choice: button.callbackData, ...(button.remember ? { remember: button.remember } : {}) }] : [];
      }),
    )
    .filter((row) => row.length > 0);
}
