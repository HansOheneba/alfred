import { DASHBOARD_URL } from "@/lib/config";
import { paymentTargetId } from './payment-target';
import { paymentPushBody, paymentPushDetails, type PaymentPushDetails } from './payment-copy';
import { messagePushDetails, type MessagePush } from './message-copy';
import { ApnsUnconfirmed, appPhone, sendApns, type AppPhone } from './apns';

export type PushSubscriptionRecord = {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
};
export type QueuedPushKind = "payment" | "bill" | "weekly";
export type PushKind = QueuedPushKind | "test" | "message";
export type PushConfiguration = { publicKey: string; privateKey: string; subject: string };
export type PushEnvironment = Record<string, string | undefined>;
export type PushStage = "authorization" | "encryption" | "connection";
export class PushFailure extends Error {
  constructor(readonly stage: PushStage) {
    super(`Push ${stage} failed.`);
    this.name = "PushFailure";
  }
}
const encoder = new TextEncoder();
type Bytes = Uint8Array<ArrayBuffer>;
export function base64url(value: ArrayBuffer | Uint8Array): string {
  return Buffer.from(value instanceof Uint8Array ? value : new Uint8Array(value)).toString("base64url");
}
export function decodeBase64url(value: string): Bytes {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid push key.");
  const decoded = new Uint8Array(Buffer.from(value, "base64url"));
  if (base64url(decoded) !== value) throw new Error("Invalid push key.");
  return decoded;
}
function concat(...parts: Uint8Array[]): Bytes {
  const output = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
}
function subjectAllowed(value: string): boolean {
  if (value.length > 512 || /[\r\n]/.test(value)) return false;
  try {
    const url = new URL(value);
    if (url.protocol === "mailto:") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(url.pathname) && !url.search && !url.hash;
    return url.protocol === "https:" && !!url.hostname && !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
}
export function pushConfiguration(env: PushEnvironment = process.env): {
  ready: boolean; publicKey: string | null; config: PushConfiguration | null;
} {
  try {
    const publicKey = env.VAPID_PUBLIC_KEY?.trim() ?? "";
    const privateKey = env.VAPID_PRIVATE_KEY?.trim() ?? "";
    const subject = env.VAPID_SUBJECT?.trim() ?? "";
    if (publicKey.length !== 87 || privateKey.length !== 43) throw new Error();
    const publicBytes = decodeBase64url(publicKey), privateBytes = decodeBase64url(privateKey);
    if (publicBytes.length !== 65 || publicBytes[0] !== 4 || privateBytes.length !== 32 || !subjectAllowed(subject)) throw new Error();
    return { ready: true, publicKey, config: { publicKey, privateKey, subject } };
  } catch { return { ready: false, publicKey: null, config: null }; }
}

export function endpointAllowed(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048 || /[\r\n]/.test(value)) return false;
  try {
    const url = new URL(value);
    const host = url.hostname;
    return url.href === value && url.protocol === "https:" && !url.username && !url.password && !url.port && !url.hash &&
      url.pathname.length > 1 &&
      (host === "fcm.googleapis.com" || host === "updates.push.services.mozilla.com" ||
       (host.endsWith(".push.apple.com") && /^[a-z0-9.-]+$/.test(host)));
  } catch { return false; }
}
export async function validateSubscription(input: unknown, now = Date.now()): Promise<PushSubscriptionRecord> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid push subscription.");
  const value = input as Record<string, unknown>;
  if (!endpointAllowed(value.endpoint) || !value.keys || typeof value.keys !== "object" || Array.isArray(value.keys)) throw new Error("Invalid push subscription.");
  if (value.expirationTime != null && (typeof value.expirationTime !== "number" || !Number.isFinite(value.expirationTime) || value.expirationTime <= now)) throw new Error("Invalid push subscription.");
  const keys = value.keys as Record<string, unknown>;
  if (typeof keys.p256dh !== "string" || keys.p256dh.length !== 87 || typeof keys.auth !== "string" || keys.auth.length !== 22) throw new Error("Invalid push subscription.");
  const publicKey = decodeBase64url(keys.p256dh), auth = decodeBase64url(keys.auth);
  if (publicKey.length !== 65 || publicKey[0] !== 4 || auth.length !== 16) throw new Error("Invalid push subscription.");
  await crypto.subtle.importKey("raw", publicKey, { name: "ECDH", namedCurve: "P-256" }, false, []);
  return { endpoint: value.endpoint, expirationTime: value.expirationTime as number | null | undefined ?? null, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}
const copy: Record<PushKind, { title: string; body: string; path: string }> = {
  payment: { title: "Payment", body: "There’s a private update for you. Open Alfred to review.", path: "/chat" },
  bill: { title: "Reminder", body: "A private reminder is ready. Open Alfred to review.", path: "/dashboard" },
  weekly: { title: "Weekly overview", body: "Your private overview is ready. Open Alfred to review.", path: "/dashboard" },
  test: { title: "Test", body: "This is a test notification from Alfred.", path: "/settings" },
  message: { title: "New message", body: "Alfred sent you a message. Open Chat to read it.", path: "/chat" },
};
export function notificationPayload(kind: PushKind, targetId?: string, details?: PaymentPushDetails, suppliedMessage?: MessagePush) {
  if (!Object.hasOwn(copy, kind)) throw new Error("Invalid notification kind.");
  const selected = copy[kind];
  const target = targetId === undefined ? null : paymentTargetId(targetId);
  if (targetId !== undefined && (kind !== 'payment' || !target)) throw new Error('Invalid payment target.');
  const payment = details === undefined ? null : paymentPushDetails(details);
  if (details !== undefined && (kind !== 'payment' || !target || !payment)) throw new Error('Invalid payment details.');
  const message = suppliedMessage === undefined ? null : messagePushDetails(suppliedMessage);
  if (kind === "message" && !message || suppliedMessage !== undefined && (kind !== "message" || !message)) throw new Error("Invalid message notification.");
  const logged = payment && !payment.activity && !payment.ask && !payment.transfer;
  const path = target ? `${logged ? "/activity" : "/chat"}?payment=${target}` : selected.path;
  return {
    web_push: 8030,
    kind,
    ...(target ? { targetId: target } : {}),
    ...(payment ? { payment } : {}),
    ...(message ? { message } : {}),
    notification: { title: selected.title, body: message?.text ?? (payment ? paymentPushBody(payment) : selected.body), navigate: DASHBOARD_URL + path, silent: false, ...(message ? { tag: `alfred-message-${message.id}` } : {}) },
  };
}
async function hkdf(input: Bytes, salt: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", input, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}
export async function encryptedBody(subscription: PushSubscriptionRecord, payload: object): Promise<Bytes> {
  const recipient = decodeBase64url(subscription.keys.p256dh), auth = decodeBase64url(subscription.keys.auth);
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const sender = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const recipientKey = await crypto.subtle.importKey("raw", recipient, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: recipientKey }, pair.privateKey, 256));
  const ikm = await hkdf(shared, auth, concat(encoder.encode("WebPush: info\0"), recipient, sender), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(ikm, salt, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(ikm, salt, encoder.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const plain = concat(encoder.encode(JSON.stringify(payload)), new Uint8Array([2]));
  if (plain.length + 16 >= 4096) throw new Error("Push payload too large.");
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, plain));
  return concat(salt, new Uint8Array([0, 0, 16, 0, sender.length]), sender, encrypted);
}
export async function authorization(endpoint: string, config: PushConfiguration, now = Date.now()): Promise<string> {
  if (!endpointAllowed(endpoint) || !subjectAllowed(config.subject)) throw new Error("Invalid push configuration.");
  const publicKey = decodeBase64url(config.publicKey), privateKey = decodeBase64url(config.privateKey);
  if (publicKey.length !== 65 || publicKey[0] !== 4 || privateKey.length !== 32) throw new Error("Invalid push configuration.");
  const key = await crypto.subtle.importKey("jwk", {
    kty: "EC", crv: "P-256", x: base64url(publicKey.slice(1, 33)), y: base64url(publicKey.slice(33)), d: base64url(privateKey),
  }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const unsigned = base64url(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))) + "." +
    base64url(encoder.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 43_200, sub: config.subject })));
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(unsigned));
  return `vapid t=${unsigned}.${base64url(signature)}, k=${config.publicKey}`;
}
export type PushFetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export async function sendWebPush(
  subscription: PushSubscriptionRecord, config: PushConfiguration, kind: PushKind, fetcher: PushFetcher = fetch, targetId?: string, details?: PaymentPushDetails, message?: MessagePush,
): Promise<Response> {
  const phone = appPhone(subscription);
  if (phone) return sendToPhone(phone, () => notificationPayload(kind, targetId, details, message), 43_200);
  let auth: string, body: Bytes;
  try { auth = await authorization(subscription.endpoint, config); } catch { throw new PushFailure("authorization"); }
  try { body = await encryptedBody(subscription, notificationPayload(kind, targetId, details, message)); } catch { throw new PushFailure("encryption"); }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    return await fetcher(subscription.endpoint, {
      method: "POST", redirect: "manual", signal: controller.signal,
      headers: { Authorization: auth, "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "60", Urgency: "normal" },
      body,
    });
  } catch { throw new PushFailure("connection"); }
  finally { clearTimeout(timer); }
}

type Payload = { kind: string; targetId?: string; notification: { title: string; body: string; navigate: string; tag?: string } };

async function sendToPhone(phone: AppPhone, payload: () => Payload, ttlSeconds: number): Promise<Response> {
  let notice: Payload;
  try { notice = payload(); } catch { throw new PushFailure("encryption"); }
  const { title, body, navigate, tag } = notice.notification, url = new URL(navigate);
  try {
    return await sendApns(phone, { title, body, kind: notice.kind, path: url.pathname + url.search, tag: tag ?? `alfred-${notice.kind}${notice.targetId ? `-${notice.targetId}` : ""}` }, ttlSeconds);
  } catch (error) { throw new PushFailure(error instanceof ApnsUnconfirmed ? "connection" : "authorization"); }
}

export type CheckinExtras = { actions: { action: string; title: string }[]; say?: string; gentle?: boolean; letter?: boolean };

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;
const CHECKIN_ACTIONS = new Set(["log", "nothing", "again", "later", "fewer", "time", "keep", "quiet"]);

function checkedExtras(extras: CheckinExtras): CheckinExtras {
  const actions = extras.actions.slice(0, 2);
  if (actions.some((item) => !CHECKIN_ACTIONS.has(item.action) || !item.title || item.title.length > 40 || CONTROL_CHARACTERS.test(item.title))) throw new Error("Invalid check-in action.");
  if (extras.say !== undefined && (!extras.say.trim() || extras.say.length > 80 || CONTROL_CHARACTERS.test(extras.say))) throw new Error("Invalid check-in log text.");
  return { actions, ...(extras.say ? { say: extras.say.trim() } : {}), ...(extras.gentle ? { gentle: true } : {}), ...(extras.letter ? { letter: true } : {}) };
}

export function checkinPayload(text: string, title = "Check-in", open = false, extras?: CheckinExtras) {
  const clean = text.trim();
  if (!clean || clean.length > 180 || CONTROL_CHARACTERS.test(clean)) throw new Error("Invalid check-in text.");
  if (!title || title.length > 40 || CONTROL_CHARACTERS.test(title)) throw new Error("Invalid check-in title.");
  return {
    web_push: 8030,
    kind: "checkin" as const,
    checkin: { text: clean, title, ...(open ? { open: true } : {}), ...(extras ? checkedExtras(extras) : {}) },
    notification: { title, body: clean, navigate: DASHBOARD_URL + (open ? "/chat?checkin=open" : "/chat"), silent: false, tag: extras?.letter ? "alfred-weekly" : "alfred-checkin" },
  };
}

export async function sendCheckinPush(subscription: PushSubscriptionRecord, config: PushConfiguration, text: string, fetcher: PushFetcher = fetch, title?: string, open = false, extras?: CheckinExtras): Promise<Response> {
  return sendPlainPush(subscription, config, () => checkinPayload(text, title, open, extras), { TTL: "1800", Urgency: "high", Topic: extras?.letter ? "alfred-weekly" : "alfred-checkin" }, fetcher);
}

export function budgetAlertPayload(text: string, budgetId: string) {
  const clean = text.trim();
  if (!clean || clean.length > 180 || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(clean)) throw new Error("Invalid budget alert text.");
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(budgetId)) throw new Error("Invalid budget id.");
  return {
    web_push: 8030,
    kind: "budget" as const,
    budget: { text: clean, id: budgetId },
    notification: { title: "Budget", body: clean, navigate: DASHBOARD_URL + "/budgets", silent: false, tag: `alfred-budget-${budgetId}` },
  };
}

export async function sendBudgetAlertPush(subscription: PushSubscriptionRecord, config: PushConfiguration, text: string, budgetId: string, fetcher: PushFetcher = fetch): Promise<Response> {
  return sendPlainPush(subscription, config, () => budgetAlertPayload(text, budgetId), { TTL: "43200", Urgency: "normal" }, fetcher);
}

export async function sendBadgePush(phone: AppPhone, id: string, text: string): Promise<Response> {
  const clean = text.trim();
  if (!clean || clean.length > 180 || CONTROL_CHARACTERS.test(clean)) throw new Error("Invalid badge text.");
  return sendOnce(phone, () => ({ kind: "badge", notification: { title: "New badge", body: clean, navigate: DASHBOARD_URL + "/dashboard", tag: `alfred-badge-${id}` } }), 43_200);
}

export type AnnouncementPush = { id: string; title: string; text: string };

export function announcementPayload({ id, title, text }: AnnouncementPush) {
  const cleanTitle = title.trim(), cleanText = text.replace(/\s+/g, " ").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) throw new Error("Invalid announcement id.");
  if (!cleanTitle || cleanTitle.length > 80 || CONTROL_CHARACTERS.test(cleanTitle)) throw new Error("Invalid announcement title.");
  if (!cleanText || cleanText.length > 400 || CONTROL_CHARACTERS.test(cleanText)) throw new Error("Invalid announcement text.");
  const tag = `alfred-announcement-${id}`;
  return {
    web_push: 8030,
    kind: "message" as const,
    message: { id, ...(cleanText.length <= 180 ? { text: cleanText } : {}) },
    announcement: { title: cleanTitle, text: cleanText },
    notification: { title: cleanTitle, body: cleanText, navigate: DASHBOARD_URL + "/chat", silent: false, tag },
  };
}

export async function sendAnnouncementPush(subscription: PushSubscriptionRecord, config: PushConfiguration, announcement: AnnouncementPush, fetcher: PushFetcher = fetch): Promise<Response> {
  return sendPlainPush(subscription, config, () => announcementPayload(announcement), { TTL: "86400", Urgency: "normal" }, fetcher);
}

/** The senders behind this try again after anything but a 2xx, so a notification Apple may already have shown counts as sent. */
async function sendOnce(phone: AppPhone, payload: () => Payload, ttlSeconds: number): Promise<Response> {
  try { return await sendToPhone(phone, payload, ttlSeconds); }
  catch (error) {
    if (error instanceof PushFailure && error.stage === "connection") return new Response(null, { status: 202 });
    throw error;
  }
}

async function sendPlainPush(subscription: PushSubscriptionRecord, config: PushConfiguration, payload: () => Payload, headers: Record<string, string> & { TTL: string }, fetcher: PushFetcher): Promise<Response> {
  const phone = appPhone(subscription);
  if (phone) return sendOnce(phone, payload, Number(headers.TTL));
  let auth: string, body: Bytes;
  try { auth = await authorization(subscription.endpoint, config); } catch { throw new PushFailure("authorization"); }
  try { body = await encryptedBody(subscription, payload()); } catch { throw new PushFailure("encryption"); }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    return await fetcher(subscription.endpoint, {
      method: "POST", redirect: "manual", signal: controller.signal,
      headers: { Authorization: auth, "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", ...headers },
      body,
    });
  } catch { throw new PushFailure("connection"); }
  finally { clearTimeout(timer); }
}
