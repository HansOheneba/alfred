/**
 * "Help and feedback" in Settings: a beta tester says what happened, picks what
 * it's about if they like, and adds up to three screenshots. The app shrinks
 * every screenshot to a JPEG before sending, so the server only takes JPEGs.
 */

export const FEEDBACK_KINDS = ["broke", "confusing", "idea"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const MAX_SCREENSHOTS = 3;
export const MAX_SCREENSHOT_BYTES = 1_400_000;
export const MAX_FEEDBACK_CHARS = 4000;
/** Three screenshots plus the text, with room for the form's own bytes. Under Vercel's 4.5 MB body limit. */
export const MAX_FEEDBACK_REQUEST_BYTES = 4_400_000;
export const FEEDBACK_BUCKET = "feedback";

export const FEEDBACK_EMPTY = "Say what happened first.";
export const FEEDBACK_TOO_LONG = "That’s a lot to read. Keep it under 4,000 characters.";
export const FEEDBACK_TOO_MANY = "Add up to 3 screenshots.";
export const FEEDBACK_BAD_IMAGE = "One of those screenshots couldn’t be read. Try another.";

export type FeedbackInput = { kind: FeedbackKind | null; body: string; screenshots: Uint8Array[] };
export type FeedbackRow = { id: string; ownerId: string; kind: FeedbackKind | null; body: string; screenshots: string[]; userAgent: string | null };

export type FeedbackDeps = {
  newId: () => string;
  upload: (path: string, bytes: Uint8Array) => Promise<void>;
  remove: (paths: string[]) => Promise<void>;
  save: (row: FeedbackRow) => Promise<void>;
};

export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/** The feedback from the form, or the line to show when something's off. */
export async function readFeedbackForm(form: FormData): Promise<FeedbackInput | { error: string }> {
  const rawKind = form.get("kind");
  const kind = typeof rawKind === "string" && (FEEDBACK_KINDS as readonly string[]).includes(rawKind) ? (rawKind as FeedbackKind) : null;
  const rawBody = form.get("body");
  const body = typeof rawBody === "string" ? rawBody.replace(/\r\n/g, "\n").trim() : "";
  if (!body) return { error: FEEDBACK_EMPTY };
  if (body.length > MAX_FEEDBACK_CHARS) return { error: FEEDBACK_TOO_LONG };
  const files = form.getAll("screenshot");
  if (files.length > MAX_SCREENSHOTS) return { error: FEEDBACK_TOO_MANY };
  const screenshots: Uint8Array[] = [];
  for (const file of files) {
    if (!(file instanceof Blob) || file.size === 0 || file.size > MAX_SCREENSHOT_BYTES) return { error: FEEDBACK_BAD_IMAGE };
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isJpeg(bytes)) return { error: FEEDBACK_BAD_IMAGE };
    screenshots.push(bytes);
  }
  return { kind, body, screenshots };
}

/** Stores the screenshots, then the row. If the row can't be saved, the screenshots go too. */
export async function sendFeedback(ownerId: string, input: FeedbackInput, userAgent: string | null, deps: FeedbackDeps): Promise<{ id: string }> {
  const id = deps.newId();
  const paths = input.screenshots.map((_, index) => `${ownerId}/${id}/${index + 1}.jpg`);
  const stored: string[] = [];
  try {
    for (const [index, bytes] of input.screenshots.entries()) {
      await deps.upload(paths[index], bytes);
      stored.push(paths[index]);
    }
    await deps.save({ id, ownerId, kind: input.kind, body: input.body, screenshots: paths, userAgent: userAgent ? userAgent.slice(0, 300) : null });
  } catch (error) {
    if (stored.length) await deps.remove(stored).catch(() => undefined);
    throw error;
  }
  return { id };
}

export const INSERT_FEEDBACK = `insert into public.feedback (id, owner_id, kind, body, screenshots, user_agent)
  values ($1, $2, $3, $4, $5, $6)`;

export function feedbackParams(row: FeedbackRow): unknown[] {
  return [row.id, row.ownerId, row.kind, row.body, row.screenshots, row.userAgent];
}
