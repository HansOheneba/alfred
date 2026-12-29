export const SCREENSHOT_LABEL = "📷 Screenshot";

export const screenshotBody = (text: string) => (text.trim() ? `${SCREENSHOT_LABEL}\n${text.trim()}` : SCREENSHOT_LABEL);

export const shownUserText = (text: string) => (text.startsWith(`${SCREENSHOT_LABEL}\n`) ? SCREENSHOT_LABEL : text);
