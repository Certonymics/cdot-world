/* The Gmail and Outlook checks: one authenticated read of a test mailbox's
   inbox, the way the app reads mail, through OAuth clients made only for this
   Worker (README, "Mail probes").

   A failure on our side (no secret yet, a revoked token, a quota) reads as
   "unknown", never as the provider being down. Only the provider's own 5xx,
   a timeout or an unreachable host reads as "fail". */

import { TIMEOUT_MS, USER_AGENT, type Outcome } from "./probes.ts";
import type { StateStore } from "./state.ts";

export type MailService = "gmail" | "outlook";

export interface MailEnv {
  GMAIL_CLIENT_ID?: string;
  GMAIL_CLIENT_SECRET?: string;
  GMAIL_REFRESH_TOKEN?: string;
  OUTLOOK_CLIENT_ID?: string;
  OUTLOOK_REFRESH_TOKEN?: string;
}

const PROVIDERS = {
  gmail: {
    tokenUrl: "https://oauth2.googleapis.com/token",
    // users.labels.get answers from the mailbox itself under the non-sensitive
    // gmail.labels scope.
    probeUrl: "https://gmail.googleapis.com/gmail/v1/users/me/labels/INBOX",
    credentials: (env: MailEnv) =>
      env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN
        ? {
            refreshToken: env.GMAIL_REFRESH_TOKEN,
            params: { client_id: env.GMAIL_CLIENT_ID, client_secret: env.GMAIL_CLIENT_SECRET },
          }
        : undefined,
  },
  outlook: {
    // A personal Microsoft account, like most of the app's Outlook users.
    tokenUrl: "https://login.microsoftonline.com/consumers/oauth2/v2.0/token",
    probeUrl: "https://graph.microsoft.com/v1.0/me/mailFolders/inbox?$select=id",
    credentials: (env: MailEnv) =>
      env.OUTLOOK_CLIENT_ID && env.OUTLOOK_REFRESH_TOKEN
        ? {
            refreshToken: env.OUTLOOK_REFRESH_TOKEN,
            params: {
              client_id: env.OUTLOOK_CLIENT_ID,
              scope: "https://graph.microsoft.com/Mail.ReadBasic offline_access",
            },
          }
        : undefined,
  },
};

/* What the Worker keeps per provider. Microsoft hands out a new refresh token
   on every refresh and the old one lapses within 90 days, so the newest is
   kept here. `seed` names the secret it descends from: after a new secret is
   put, the kept tokens belong to the old one and are dropped. */
interface Tokens {
  seed: string;
  accessToken: string;
  expiresAt: number;
  refreshToken?: string;
}

const isTokens = (value: unknown): value is Tokens =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Tokens).seed === "string" &&
  typeof (value as Tokens).accessToken === "string" &&
  typeof (value as Tokens).expiresAt === "number";

async function fingerprint(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return [...new Uint8Array(digest).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function checkMail(service: MailService, env: MailEnv, store: StateStore, now: number): Promise<Outcome> {
  const provider = PROVIDERS[service];
  const credentials = provider.credentials(env);
  if (!credentials) return { result: "unknown", detail: `${service}: no OAuth client or refresh token set` };

  const key = `oauth:${service}`;
  const seed = await fingerprint(credentials.refreshToken);
  const stored = parseJson(await store.get(key));
  let tokens = isTokens(stored) && stored.seed === seed ? stored : undefined;

  if (!tokens || tokens.expiresAt - 60_000 <= now) {
    const refreshed = await refresh(service, credentials.params, tokens?.refreshToken ?? credentials.refreshToken, now);
    if ("outcome" in refreshed) return refreshed.outcome;
    tokens = { seed, ...refreshed, refreshToken: refreshed.refreshToken ?? tokens?.refreshToken };
    await store.put(key, JSON.stringify(tokens));
  }

  const started = Date.now();
  try {
    const response = await fetch(provider.probeUrl, {
      headers: { Authorization: `Bearer ${tokens.accessToken}`, "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await response.arrayBuffer();
    const latencyMs = Date.now() - started;
    if (response.ok) return { result: "ok", latencyMs };
    const detail = `${service}: inbox read answered HTTP ${response.status}`;
    if (response.status >= 500) return { result: "fail", latencyMs, detail };
    // Our token, scope or quota. A 401 means the access token went stale
    // early; the next run refreshes it.
    if (response.status === 401) await store.put(key, JSON.stringify({ ...tokens, expiresAt: 0 }));
    return { result: "unknown", latencyMs, detail };
  } catch (error) {
    return { result: "fail", detail: `${service}: inbox read: ${String(error)}` };
  }
}

async function refresh(
  service: MailService,
  params: Record<string, string>,
  refreshToken: string,
  now: number,
): Promise<{ accessToken: string; expiresAt: number; refreshToken?: string } | { outcome: Outcome }> {
  try {
    const response = await fetch(PROVIDERS[service].tokenUrl, {
      method: "POST",
      headers: { "User-Agent": USER_AGENT },
      body: new URLSearchParams({ ...params, grant_type: "refresh_token", refresh_token: refreshToken }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = parseJson(await response.text()) as {
      access_token?: unknown;
      expires_in?: unknown;
      refresh_token?: unknown;
      error?: unknown;
    } | null;
    if (response.status >= 500) {
      return { outcome: { result: "fail", detail: `${service}: token endpoint answered HTTP ${response.status}` } };
    }
    if (!response.ok || typeof body?.access_token !== "string" || typeof body.expires_in !== "number") {
      return {
        outcome: {
          result: "unknown",
          detail: `${service}: token refresh refused (HTTP ${response.status}, ${String(body?.error)})`,
        },
      };
    }
    return {
      accessToken: body.access_token,
      expiresAt: now + body.expires_in * 1000,
      refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : undefined,
    };
  } catch (error) {
    return { outcome: { result: "fail", detail: `${service}: token endpoint: ${String(error)}` } };
  }
}

function parseJson(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
