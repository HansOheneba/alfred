/** Raise this when the AI starts getting something new, so everyone is asked again. */
export const AI_PERMISSION = '2026-12-30';

export const AI_TITLE = 'Alfred uses AI to reply';
export const AI_TEXT = 'Alfred shares your chats, photos, payment texts and money records with Anthropic, our provider.';

export const agreed = (kept: string | null) => kept === AI_PERMISSION;
