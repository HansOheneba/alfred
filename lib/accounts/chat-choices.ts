import type { InlineButton } from "@/lib/telegram/client";

export type ChatChoice = { label: string; choice: string; href?: undefined; remember?: string } | { label: string; href: string; choice?: undefined; remember?: undefined };

export function chatChoices(buttons: InlineButton[][] | undefined): ChatChoice[][] {
  return (buttons ?? [])
    .map((row) =>
      row.flatMap((button): ChatChoice[] => {
        if (button.url) return [{ label: button.text, href: new URL(button.url).pathname }];
        return button.callbackData && /^[bdm]:/.test(button.callbackData) ? [{ label: button.text, choice: button.callbackData, ...(button.remember ? { remember: button.remember } : {}) }] : [];
      }),
    )
    .filter((row) => row.length > 0);
}
