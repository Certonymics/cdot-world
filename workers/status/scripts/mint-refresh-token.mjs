#!/usr/bin/env node
/* Signs a probe mailbox in once and prints the refresh token to put as the
   Worker's secret (README, "Mail probes"). Run it on your own machine:

     node scripts/mint-refresh-token.mjs gmail <client-id> <client-secret>
     node scripts/mint-refresh-token.mjs outlook <client-id>

   It opens nothing itself: it prints a sign-in URL, then waits on a localhost
   port for the provider's redirect. Google's desktop clients and Entra's
   "Mobile and desktop applications" platform both accept any localhost port.
   The code exchange uses PKCE, and `state` ties the redirect to this run. */

import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";

const PROVIDERS = {
  gmail: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scope: "https://www.googleapis.com/auth/gmail.labels",
    // Without both, Google issues no refresh token on a repeat consent.
    extra: { access_type: "offline", prompt: "consent" },
    secrets: ["GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"],
  },
  outlook: {
    authorize: "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize",
    token: "https://login.microsoftonline.com/consumers/oauth2/v2.0/token",
    scope: "https://graph.microsoft.com/Mail.ReadBasic offline_access",
    extra: {},
    secrets: ["OUTLOOK_CLIENT_ID", "OUTLOOK_REFRESH_TOKEN"],
  },
};

const [service, clientId, clientSecret] = process.argv.slice(2);
const provider = PROVIDERS[service];
if (!provider || !clientId || (service === "gmail" && !clientSecret)) {
  console.error("usage: mint-refresh-token.mjs gmail <client-id> <client-secret>\n       mint-refresh-token.mjs outlook <client-id>");
  process.exit(2);
}

const base64url = (bytes) => bytes.toString("base64url");
const verifier = base64url(randomBytes(32));
const state = base64url(randomBytes(16));

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname !== "/") return res.writeHead(404).end();
  if (url.searchParams.get("state") !== state) return res.writeHead(400).end("This redirect is not from this run.\n");
  const code = url.searchParams.get("code");
  if (!code) {
    res.writeHead(400).end(`Sign-in failed: ${url.searchParams.get("error_description") ?? url.searchParams.get("error")}\n`);
    return finish(1);
  }

  const response = await fetch(provider.token, {
    method: "POST",
    body: new URLSearchParams({
      client_id: clientId,
      ...(clientSecret ? { client_secret: clientSecret } : {}),
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      ...(service === "outlook" ? { scope: provider.scope } : {}),
    }),
  });
  const body = await response.json();
  if (!body.refresh_token) {
    res.writeHead(500).end("No refresh token came back; see the terminal.\n");
    console.error(`The token exchange answered HTTP ${response.status}:`, body.error, body.error_description ?? "");
    return finish(1);
  }
  res.writeHead(200).end("Signed in. You can close this tab.\n");
  console.log(`\nRefresh token for ${service}:\n\n${body.refresh_token}\n`);
  console.log("Put the secrets from workers/status (each command asks for its value):");
  for (const name of provider.secrets) console.log(`  npx wrangler secret put ${name}`);
  finish(0);
});

function finish(code) {
  server.close();
  process.exitCode = code;
}

let redirectUri;
server.listen(0, "localhost", () => {
  redirectUri = `http://localhost:${server.address().port}`;
  const authorize = new URL(provider.authorize);
  authorize.search = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: provider.scope,
    state,
    code_challenge: base64url(createHash("sha256").update(verifier).digest()),
    code_challenge_method: "S256",
    ...provider.extra,
  }).toString();
  console.log(`Open this in a browser and sign in as the probe mailbox:\n\n${authorize}\n`);
});
