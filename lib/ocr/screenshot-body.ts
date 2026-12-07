/** How a picture sent in Chat is written down. Safe in the browser. */
export const SCREENSHOT_LABEL = "📷 Screenshot";

/** A picture's message: its label, then the words read from it, so later turns still know what it showed. */
export const screenshotBody = (text: string) => (text.trim() ? `${SCREENSHOT_LABEL}\n${text.trim()}` : SCREENSHOT_LABEL);

/** Their bubble shows the label alone: the words read from the picture are for Alfred. */
export const shownUserText = (text: string) => (text.startsWith(`${SCREENSHOT_LABEL}\n`) ? SCREENSHOT_LABEL : text);
