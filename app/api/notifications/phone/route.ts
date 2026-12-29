import { z } from "zod";
import { requireOwner } from "@/lib/web/api";
import { APNS_ENVIRONMENTS, APNS_TOKEN, apnsConfiguration } from "@/lib/notifications/apns";
import { createNotificationStore } from "@/lib/notifications/store";
import { displayedOwnerMatches, fromAlfred, notificationJSON, privateJSON } from "@/lib/notifications/http";
import { logError } from "@/lib/log";

const phone = z.object({ installId: z.uuid(), token: z.string().toLowerCase().regex(APNS_TOKEN), environment: z.enum(APNS_ENVIRONMENTS) }).strict();
const install = z.object({ installId: z.uuid() }).strict();

async function handle<T>(request: Request, schema: z.ZodType<T>, act: (store: ReturnType<typeof createNotificationStore>, ownerId: string, input: T) => Promise<Response>): Promise<Response> {
  if (!fromAlfred(request)) return privateJSON({ ok: false }, 403);
  try {
    const owner = await requireOwner();
    if (owner instanceof Response) return owner;
    const ownerId = owner.profile.profileId;
    if (!displayedOwnerMatches(request, ownerId)) return privateJSON({ ok: false, text: "Your account changed. Reload Alfred." }, 409);
    const input = schema.safeParse(await notificationJSON(request).catch(() => null));
    if (!input.success) return privateJSON({ ok: false, text: "That iPhone could not be read." }, 400);
    return await act(createNotificationStore(owner.settings.supabase), ownerId, input.data);
  } catch (error) {
    logError("app_phone", error);
    return privateJSON({ ok: false, text: "Couldn’t save" }, 503);
  }
}

export async function POST(request: Request): Promise<Response> {
  return handle(request, phone, async (store, ownerId, { installId, token, environment }) => {
    if (!apnsConfiguration() || process.env.ALFRED_PUSH_DELIVERY_ENABLED !== "true") return privateJSON({ ok: false, text: "Notifications aren’t ready yet." }, 503);
    await store.savePhone(ownerId, installId, { apns: { token, environment } });
    return privateJSON({ ok: true });
  });
}

export async function DELETE(request: Request): Promise<Response> {
  return handle(request, install, async (store, ownerId, { installId }) => {
    await store.forgetPhone(ownerId, installId);
    return privateJSON({ ok: true });
  });
}
