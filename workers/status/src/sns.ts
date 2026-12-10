/* cDot ID's state, pushed by AWS. An alarm in the KYC stack (in cma) notifies
   an SNS topic whose one subscription is POST /status/api/sns.

   Every message is checked before it is believed: it must name our topic, and
   carry AWS's SHA256withRSA signature (SignatureVersion 2) made with a
   certificate served by SNS itself over HTTPS. RSA here is AWS's choice, not
   ours; the topic offers nothing else. */

import type { StateStore } from "./state.ts";

export const ALARM_KEY = "alarm:cdot-id";

export type AlarmValue = "OK" | "ALARM" | "INSUFFICIENT_DATA";

export interface AlarmState {
  value: AlarmValue;
  changedAt: number;
}

interface SnsMessage {
  Type: string;
  MessageId: string;
  TopicArn: string;
  Message: string;
  Timestamp: string;
  SignatureVersion: string;
  Signature: string;
  SigningCertURL: string;
  Subject?: string;
  SubscribeURL?: string;
  Token?: string;
}

const SNS_HOST = /^sns\.[a-z0-9-]+\.amazonaws\.com$/;

const fromSns = (url: string | undefined): URL | undefined => {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && SNS_HOST.test(parsed.hostname) ? parsed : undefined;
  } catch {
    return undefined;
  }
};

/* The fields AWS signs, in the order it signs them, each as "Name\nvalue\n". */
export function stringToSign(message: SnsMessage): string {
  const fields =
    message.Type === "Notification"
      ? ["Message", "MessageId", "Subject", "Timestamp", "TopicArn", "Type"]
      : ["Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type"];
  return fields
    .filter((name) => message[name as keyof SnsMessage] !== undefined)
    .map((name) => `${name}\n${message[name as keyof SnsMessage]}\n`)
    .join("");
}

const certificates = new Map<string, Promise<CryptoKey>>();

async function signingKey(url: URL): Promise<CryptoKey> {
  const response = await fetch(url.href);
  if (!response.ok) throw new Error(`signing certificate answered HTTP ${response.status}`);
  const pem = await response.text();
  const der = Uint8Array.from(atob(pem.replace(/-----[A-Z ]+-----|\s/g, "")), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey(
    "spki",
    subjectPublicKeyInfo(der),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
}

/* WebCrypto imports a bare public key, not a certificate. In an X.509
   certificate the key is tbsCertificate's seventh field, or its sixth when
   the optional [0] version is absent. */
export function subjectPublicKeyInfo(der: Uint8Array): Uint8Array {
  const read = (offset: number) => {
    const tag = der[offset];
    let length = der[offset + 1];
    let header = 2;
    if (length & 0x80) {
      const bytes = length & 0x7f;
      length = 0;
      for (let i = 0; i < bytes; i += 1) length = length * 256 + der[offset + 2 + i];
      header += bytes;
    }
    return { tag, start: offset, body: offset + header, end: offset + header + length };
  };
  const certificate = read(0);
  const tbs = read(certificate.body);
  let field = read(tbs.body);
  if (field.tag === 0xa0) field = read(field.end);
  for (let i = 0; i < 5; i += 1) field = read(field.end);
  if (field.tag !== 0x30 || field.end > tbs.end) throw new Error("no public key in the signing certificate");
  return der.slice(field.start, field.end);
}

async function verified(message: SnsMessage): Promise<boolean> {
  const certificate = fromSns(message.SigningCertURL);
  if (message.SignatureVersion !== "2" || !certificate?.pathname.endsWith(".pem")) return false;
  let key = certificates.get(certificate.href);
  if (!key) {
    key = signingKey(certificate);
    certificates.set(certificate.href, key);
    key.catch(() => certificates.delete(certificate.href));
  }
  const signature = Uint8Array.from(atob(message.Signature), (c) => c.charCodeAt(0));
  return crypto.subtle.verify("RSASSA-PKCS1-v1_5", await key, signature, new TextEncoder().encode(stringToSign(message)));
}

const ALARM_VALUES = new Set<string>(["OK", "ALARM", "INSUFFICIENT_DATA"]);

/* CloudWatch writes "2026-12-10T21:00:00.000+0000"; Date.parse wants the
   offset with a colon. */
const parseAlarmTime = (time: string) => Date.parse(time.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));

export async function handleSns(body: string, topicArn: string, store: StateStore): Promise<Response> {
  let message: SnsMessage;
  try {
    message = JSON.parse(body);
  } catch {
    return new Response("not an SNS message\n", { status: 400 });
  }
  if (!topicArn || message.TopicArn !== topicArn) return new Response("unknown topic\n", { status: 403 });
  try {
    if (!(await verified(message))) return new Response("bad signature\n", { status: 403 });
  } catch (error) {
    console.error(`sns: could not check the signature: ${String(error)}`);
    return new Response("could not check the signature\n", { status: 502 });
  }

  if (message.Type === "SubscriptionConfirmation") {
    const subscribe = fromSns(message.SubscribeURL);
    if (!subscribe) return new Response("unexpected SubscribeURL\n", { status: 403 });
    const response = await fetch(subscribe.href);
    if (!response.ok) return new Response("confirmation failed\n", { status: 502 });
    console.log(`sns: subscribed to ${message.TopicArn}`);
    return new Response("subscribed\n");
  }
  if (message.Type !== "Notification") return new Response("ignored\n");

  let alarm: { NewStateValue?: unknown; StateChangeTime?: unknown };
  try {
    alarm = JSON.parse(message.Message);
  } catch {
    return new Response("not an alarm\n", { status: 400 });
  }
  const changedAt = typeof alarm.StateChangeTime === "string" ? parseAlarmTime(alarm.StateChangeTime) : NaN;
  if (typeof alarm.NewStateValue !== "string" || !ALARM_VALUES.has(alarm.NewStateValue) || Number.isNaN(changedAt)) {
    return new Response("not an alarm\n", { status: 400 });
  }

  // Retries can arrive after a later change; the later change wins.
  const stored = JSON.parse((await store.get(ALARM_KEY)) ?? "null") as AlarmState | null;
  if (!stored || changedAt >= stored.changedAt) {
    const state: AlarmState = { value: alarm.NewStateValue as AlarmValue, changedAt };
    await store.put(ALARM_KEY, JSON.stringify(state));
    // The cron samples this once a minute and can miss a short ALARM; the log
    // shows every change (`npx wrangler tail`).
    console.log(`sns: cDot ID's alarm is ${state.value} since ${new Date(changedAt).toISOString()}`);
  }
  return new Response("recorded\n");
}
