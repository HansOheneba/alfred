import { isShownImageType, MAX_SHOWN_IMAGE_BYTES, saveChatImage } from "@/lib/accounts/chat-images";
import { isClientMessageId, type ChatMessageRecord } from "@/lib/accounts/messages";
import { createSupabaseMessageLog } from "@/lib/accounts/supabase-messages";
import { turnPass } from "@/lib/ai/daily-turns";
import { modelMeter } from "@/lib/backoffice/model-calls";
import { LIMITS } from "@/lib/config";
import { DailyLimitError } from "@/lib/errors";
import { logError } from "@/lib/log";
import { IMAGE_TYPES, MAX_IMAGE_BYTES, readImageText, screenshotBody } from "@/lib/ocr/read-image";
import { bankScreenshotReply } from "@/lib/ocr/screenshot-turn";
import { DbRateLimiter } from "@/lib/security/db-rate-limit";
import { createStudioDeps, handleProfileTurn } from "@/lib/studio/handle";
import { userFacingError } from "@/lib/telegram/messages";
import { fail, requireOwner } from "@/lib/web/api";

export const maxDuration = 60;

function present(message: ChatMessageRecord) {
  return {
    id: message.id,
    role: message.role,
    text: message.body,
    channel: message.channel,
    createdAt: message.createdAt,
    clientId: message.clientId,
    chart: message.chart ?? null,
    ledgerChanged: message.ledgerChanged,
    ...(message.image ? { image: true } : {}),
  };
}

export async function POST(request: Request): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("Send an image.", 400);
  }
  const image = form.get("image");
  const clientId = String(form.get("clientId") ?? "");
  if (!(image instanceof Blob) || !isClientMessageId(clientId)) return fail("Send an image.", 400);
  if (image.size === 0 || image.size > MAX_IMAGE_BYTES) return fail("That image is too large. Try a screenshot under 4 MB.", 413);
  const mime = image.type || "image/jpeg";
  if (!IMAGE_TYPES.includes(mime)) return fail("Send a screenshot or photo as PNG, JPEG or WebP.", 415);
  const preview = form.get("preview");
  const shown = preview instanceof Blob && preview.size > 0 && preview.size <= MAX_SHOWN_IMAGE_BYTES && isShownImageType(preview.type) ? preview : null;

  const { settings, profile } = owner;
  const allowed = await new DbRateLimiter(settings.supabase, LIMITS.rateLimit, LIMITS.rateWindowMs).allow(profile.profileId, Date.now());
  if (!allowed) return fail("Too many messages. Wait a minute and try again.", 429);

  const messages = createSupabaseMessageLog(settings.supabase);
  const thread = async () => (await messages.listByClientId(profile.profileId, clientId)).map(present);
  try {
    const existing = await messages.listByClientId(profile.profileId, clientId);
    if (existing.some((item) => item.role === "assistant")) return Response.json({ ok: true, messages: existing.map(present), ledgerChanged: existing.find((item) => item.role === "assistant")?.ledgerChanged ?? true });
    if (shown) await saveChatImage(settings.supabase, profile.profileId, clientId, { mime: shown.type as "image/jpeg", bytes: Buffer.from(await shown.arrayBuffer()) });
    const bytes = Buffer.from(await image.arrayBuffer());
    const picture = shown ? { image: true as const } : {};
    const pass = turnPass(settings.supabase);
    const read = await readImageText({ bytes, mime, ai: settings.ai, google: settings.google, meter: modelMeter(settings.supabase, profile.profileId, "screenshot", pass) })
      .catch(async (error: unknown) => {
        await messages.append({ ownerId: profile.profileId, role: "user", body: screenshotBody(""), channel: "web", clientId, ...picture });
        throw error;
      });
    await messages.append({ ownerId: profile.profileId, role: "user", body: screenshotBody(read.text), channel: "web", clientId, ...picture });
    if (!read.text) {
      await messages.append({ ownerId: profile.profileId, role: "assistant", body: "I couldn't make out any text in that image. A sharper screenshot usually does it.", channel: "web", clientId, ledgerChanged: false });
      return Response.json({ ok: true, messages: await thread(), ledgerChanged: false });
    }

    const bankReply = await bankScreenshotReply(settings.supabase, profile, read);
    if (bankReply) {
      await messages.append({ ownerId: profile.profileId, role: "assistant", body: bankReply, channel: "web", clientId, intent: "bank:screenshot", ledgerChanged: true });
      return Response.json({ ok: true, text: bankReply, messages: await thread(), ledgerChanged: true });
    }

    const deps = createStudioDeps({ ...settings, confirmTransactions: "always", fromScreenshot: true, picture: { mime, base64: bytes.toString("base64") } }, pass);
    const result = await handleProfileTurn(profile, { text: screenshotBody(read.text).slice(0, LIMITS.maxUserTextChars), clientId }, deps);
    return Response.json({ ok: true, text: result.text, actionId: result.actionId ?? null, messages: (result.messages ?? []).map(present), ledgerChanged: result.ledgerChanged ?? true });
  } catch (error) {
    if (error instanceof DailyLimitError) {
      await messages.append({ ownerId: profile.profileId, role: "assistant", body: userFacingError(error), channel: "web", clientId, intent: "chat:limit", ledgerChanged: false });
      return Response.json({ ok: true, text: userFacingError(error), messages: await thread(), ledgerChanged: false });
    }
    logError("chat_image", error);
    return fail("Alfred couldn't read that image. Try again in a moment.", 500);
  }
}
