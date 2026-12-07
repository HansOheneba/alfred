import { readChatImage } from "@/lib/accounts/chat-images";
import { isClientMessageId } from "@/lib/accounts/messages";
import { logError } from "@/lib/log";
import { fail, requireOwner } from "@/lib/web/api";

/** A picture they sent in Chat, for their own bubble. Never shared or cached anywhere but their browser. */
export async function GET(_request: Request, context: { params: Promise<{ clientId: string }> }): Promise<Response> {
  const owner = await requireOwner();
  if (owner instanceof Response) return owner;
  const { clientId } = await context.params;
  if (!isClientMessageId(clientId)) return fail("That picture isn't here.", 404);
  try {
    const image = await readChatImage(owner.settings.supabase, owner.profile.profileId, clientId);
    if (!image) return fail("That picture isn't here.", 404);
    return new Response(new Uint8Array(image.bytes), {
      headers: {
        "content-type": image.mime,
        "cache-control": "private, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    logError("chat_image_read", error);
    return fail("That picture couldn't be loaded.", 500);
  }
}
