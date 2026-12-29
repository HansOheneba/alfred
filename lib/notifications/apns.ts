import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import { connect, constants, type ClientHttp2Session } from "node:http2";

export const APNS_TOPIC = "com.designtechie.alfred";
export const APNS_ENVIRONMENTS = ["production", "sandbox"] as const;
export type ApnsEnvironment = (typeof APNS_ENVIRONMENTS)[number];
export type AppPhone = { apns: { token: string; environment: ApnsEnvironment } };
export type AppNotice = { title: string; body: string; kind: string; path: string; tag: string };
export type ApnsConfiguration = { keyId: string; teamId: string; key: KeyObject };
export class ApnsUnconfirmed extends Error {}

const HOSTS: Record<ApnsEnvironment, string> = { production: "https://api.push.apple.com", sandbox: "https://api.sandbox.push.apple.com" };
const IDLE_MS = 5_000;
const TIMEOUT_MS = 15_000;
const TOKEN_WINDOW_SECONDS = 1_800;

export const APNS_TOKEN = /^(?:[0-9a-f]{2}){32,100}$/;

export function appPhone(subscription: object): AppPhone | null {
  const apns = (subscription as Partial<AppPhone>).apns;
  return apns && APNS_TOKEN.test(apns.token) && APNS_ENVIRONMENTS.includes(apns.environment) ? { apns } : null;
}

export function apnsConfiguration(env: Record<string, string | undefined> = process.env): ApnsConfiguration | null {
  const keyId = env.APNS_KEY_ID?.trim() ?? "", teamId = env.APNS_TEAM_ID?.trim() ?? "";
  if (!/^[A-Z0-9]{10}$/.test(keyId) || !/^[A-Z0-9]{10}$/.test(teamId)) return null;
  try {
    const key = createPrivateKey((env.APNS_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim());
    return key.asymmetricKeyDetails?.namedCurve === "prime256v1" ? { keyId, teamId, key } : null;
  } catch { return null; }
}

let signed: { id: string; token: string } | null = null;

/** Apple refuses a token over an hour old, or changed more than every 20 minutes. */
function providerToken({ keyId, teamId, key }: ApnsConfiguration, now: number): string {
  const issued = Math.floor(now / 1000 / TOKEN_WINDOW_SECONDS) * TOKEN_WINDOW_SECONDS;
  const id = `${teamId}:${keyId}:${issued}`;
  if (signed?.id === id) return signed.token;
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${part({ alg: "ES256", kid: keyId })}.${part({ iss: teamId, iat: issued })}`;
  const signature = sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  signed = { id, token: `${unsigned}.${signature}` };
  return signed.token;
}

type Line = { session: Promise<ClientHttp2Session>; usedAt: number };
const lines = new Map<ApnsEnvironment, Line>();

function openLine(environment: ApnsEnvironment): Promise<ClientHttp2Session> {
  const open = lines.get(environment);
  if (open && Date.now() - open.usedAt < IDLE_MS) { open.usedAt = Date.now(); return open.session; }
  const session = new Promise<ClientHttp2Session>((resolve, reject) => {
    const client = connect(HOSTS[environment]);
    const drop = () => { if (lines.get(environment)?.session === session) lines.delete(environment); };
    const slow = setTimeout(() => client.destroy(new Error("Apple did not answer.")), TIMEOUT_MS);
    client.setTimeout(IDLE_MS, () => { drop(); client.close(); });
    client.on("connect", () => { clearTimeout(slow); resolve(client); });
    client.on("goaway", drop);
    client.on("close", () => { clearTimeout(slow); drop(); reject(new Error("Apple closed the connection.")); });
    client.on("error", (error) => { drop(); reject(error); });
  });
  lines.set(environment, { session, usedAt: Date.now() });
  return session;
}

type Answer = { status: number; reason: string };

async function post(environment: ApnsEnvironment, token: string, headers: Record<string, string>, body: string): Promise<Answer> {
  let session: ClientHttp2Session;
  try {
    session = await openLine(environment);
    if (session.closed || session.destroyed) { lines.delete(environment); session = await openLine(environment); }
  } catch { return { status: 503, reason: "unreachable" }; }
  return new Promise((resolve, reject) => {
    const request = session.request({ ":method": "POST", ":path": `/3/device/${token}`, ...headers });
    let status = 0, text = "";
    request.setEncoding("utf8");
    request.setTimeout(TIMEOUT_MS, () => request.close(constants.NGHTTP2_CANCEL));
    request.on("response", (answer) => { status = Number(answer[":status"]); });
    request.on("data", (chunk: string) => { text += chunk; });
    request.on("error", () => undefined);
    request.on("close", () => {
      if (request.rstCode === constants.NGHTTP2_REFUSED_STREAM) return resolve({ status: 503, reason: "refused" });
      if (!status) return reject(new ApnsUnconfirmed("Apple's answer was lost."));
      let reason = "";
      try { reason = String((JSON.parse(text) as { reason?: unknown }).reason ?? ""); } catch {}
      resolve({ status, reason });
    });
    request.end(body);
  });
}

const WRONG_HOST = ["BadDeviceToken", "BadEnvironmentKeyIdInToken"];

/** 410 means the phone should be forgotten, as with browser push. 501 means no key is set. */
export async function sendApns(phone: AppPhone, notice: AppNotice, ttlSeconds: number, configuration = apnsConfiguration()): Promise<Response> {
  if (!configuration) return new Response(null, { status: 501 });
  const { token, environment } = phone.apns, now = Date.now();
  const headers = {
    authorization: `bearer ${providerToken(configuration, now)}`, "apns-topic": APNS_TOPIC, "apns-push-type": "alert", "apns-priority": "10",
    "apns-expiration": String(Math.floor(now / 1000) + ttlSeconds), "apns-collapse-id": notice.tag,
  };
  // expo-notifications gives the app whatever is under `body` as the notification's data.
  const body = JSON.stringify({ aps: { alert: { title: notice.title, body: notice.body }, sound: "default", "thread-id": notice.kind }, body: { kind: notice.kind, path: notice.path } });
  const first = await post(environment, token, headers, body);
  if (!WRONG_HOST.includes(first.reason)) return answerFor(first);
  const second = await post(environment === "production" ? "sandbox" : "production", token, headers, body);
  if (first.reason === "BadDeviceToken" && second.reason === "BadDeviceToken") return new Response(null, { status: 410 });
  return answerFor(WRONG_HOST.includes(second.reason) ? { status: 403, reason: "key" } : second);
}

const answerFor = ({ status, reason }: Answer) => new Response(null, { status: reason === "DeviceTokenNotForTopic" ? 410 : status });
