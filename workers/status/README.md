# The status Worker

The live half of [cdot.world/status](https://cdot.world/status/). The page,
`src/pages/status.astro`, is static; this Cloudflare Worker checks each service
every minute, keeps 90 days of daily uptime in D1, and answers two routes on
`cdot.world`:

| Route | What it does |
|---|---|
| `GET /status/api/summary` | Each service's status now, its latency and its uptime per UTC day. The page reads it every minute. Cached for 30 s. |
| `POST /status/api/sns` | cDot ID's alarm state, pushed by AWS SNS. Only messages signed by SNS for our topic are believed. |

The route is a Worker route on the `cdot.world` zone, which runs ahead of the
Pages project on the same hostname, so only `/status/api/*` is the Worker's.

## What is checked

| Service | Check | Down when |
|---|---|---|
| COS | `GET https://api.certonym.org/healthz` | not 200, twice running |
| cDot ID | the KYC stack's composite alarm, pushed through SNS (below) | the alarm is in ALARM |
| C-Layer testnet | JSON-RPC `get_status` on `https://testnet.c-layer.net/api/v2` | no parsed `result`, twice running |
| P-Layer testnet | gRPC-web `grpc.health.v1.Health/Check` on `http://testnet.p-layer.net:43037` | not SERVING with `grpc-status: 0`, twice running |
| Gmail API | `users.labels.get` of a probe mailbox's INBOX | 5xx, a timeout or an unreachable host, twice running |
| Outlook API | Graph `GET /me/mailFolders/inbox` of a probe mailbox | the same |

- **Two failures in a row** make a service down, so one lost request from
  Cloudflare's edge is not an outage. cDot ID's alarm has already waited, so its
  first ALARM counts.
- **"Unknown" is not "down".** A check that cannot decide is unknown, and that
  minute counts toward neither side of the day's uptime. Examples: cDot ID before
  AWS has sent a state, or a mailbox probe whose secrets are not set or whose
  token was refused. Mail answers of 401, 403 and 429 are ours (a token, a scope,
  a quota) and are also unknown.
- **Provider notices.** Every five minutes the Worker reads Google Workspace's
  incident feed and Microsoft's consumer status feed. An open Gmail or
  Outlook.com incident is shown on that service's row. While our own check
  passes, the incident makes the service "degraded"; it never makes it "down".
  Microsoft's feed is the undocumented API behind status.cloud.microsoft, and if
  its shape changes the Worker just shows no notice.
- **Every request carries a User-Agent.** A Worker's `fetch` sends none, and
  some of the services refuse a request without one.
- **The public JSON carries only status, latency, times and uptime.** What a
  check actually saw goes to the Worker's logs, never to the page: raw answers
  name node IPs and COS's build commit.
- **A service whose last check is over five minutes old shows as unknown**, so
  a stopped cron cannot leave the page green.

### cDot ID

Most of cDot ID's parts cannot be reached from the internet, so the KYC stack
watches them from inside AWS. That stack lives in the private cma repository;
its README section "cDot ID on the status page" says what it watches.

One alarm there is in ALARM while any part is unhealthy. It notifies an SNS
topic on every change, and the topic's one subscription is
`POST /status/api/sns`. The Worker:

1. checks the topic ARN;
2. checks the SHA256withRSA signature (SignatureVersion 2), using the
   certificate SNS serves over HTTPS from `sns.<region>.amazonaws.com`;
3. confirms the subscription itself, so the terraform apply that creates it
   completes;
4. stores the newest state.

RSA is AWS's choice here; SNS offers nothing else.

SNS notifies only on a change. The topic retries a failed delivery for about 45
minutes; a change lost after that leaves the page wrong until the next one.

## Deploying

Once, from this directory, with a Cloudflare account that holds the
`cdot.world` zone:

1. `npx wrangler d1 create cdot-world-status`, and put the printed
   `database_id` in `wrangler.jsonc`.
2. `npx wrangler d1 migrations apply cdot-world-status --remote`.
3. `npx wrangler secret put SNS_TOPIC_ARN`, the topic's ARN from the KYC
   stack. It is a secret only because this repository is public and the ARN
   names an AWS account.
4. `npx wrangler deploy`, then check
   `curl https://cdot.world/status/api/summary` answers JSON and not the Pages
   404. COS, C-Layer and P-Layer fill in within two minutes.
5. In cma, apply the KYC stack for prod; its README gives the order. The apply
   subscribes this Worker, which confirms within seconds, and the alarm's first
   state follows within minutes. Until then cDot ID shows "unknown". The Worker
   logs every state it records, so `npx wrangler tail` shows each one arrive.
6. Set up the mail probes (below).

After that, a change is `npx wrangler deploy`. A change that adds a migration
runs `npx wrangler d1 migrations apply cdot-world-status --remote` first.

## Mail probes

Each probe reads one dedicated mailbox through an OAuth client made only for
this Worker. Use a mailbox that holds nothing else, because its refresh token
lives in Cloudflare.

**Gmail**

1. In a Google Cloud project, enable the Gmail API.
2. Create an OAuth client of type **Desktop app**.
3. The consent screen's only scope is `https://www.googleapis.com/auth/gmail.labels`.
   That scope is non-sensitive, so the app needs no verification.
4. Publish the consent screen **In production**. While it is "Testing", Google
   expires refresh tokens after 7 days.
5. Run `node scripts/mint-refresh-token.mjs gmail <client-id> <client-secret>`,
   open the URL it prints and sign in as the probe mailbox.
6. Put `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` and `GMAIL_REFRESH_TOKEN` with
   `npx wrangler secret put`.

**Outlook**

1. In Microsoft Entra, register an app for **personal Microsoft accounts**. The
   Worker signs in through the `consumers` endpoint, like most of the app's
   Outlook users.
2. Add the platform **Mobile and desktop applications** with the redirect URI
   `http://localhost`.
3. Turn on **Allow public client flows**. The Worker then needs no client
   secret, so there is no secret to expire.
4. Add the delegated Graph permission `Mail.ReadBasic`.
5. Run `node scripts/mint-refresh-token.mjs outlook <client-id>` and sign in as
   the probe mailbox, an outlook.com account.
6. Put `OUTLOOK_CLIENT_ID` and `OUTLOOK_REFRESH_TOKEN` as secrets.

Microsoft replaces the refresh token on every refresh and lets an unused one
lapse after 90 days. The Worker refreshes about once an hour and keeps the
newest token in D1. Putting a new `OUTLOOK_REFRESH_TOKEN` discards the kept
one, so re-minting is the whole repair after a revocation.

## Tests and local runs

```bash
npm ci
npm run typecheck
npm test
```

The tests run under Node's own runner and make no network requests: every
`fetch` goes to a stub.

The SNS tests sign with `test/fixtures/sns-test-signing.key`, a throwaway key
made for them and used nowhere else.

To run the Worker against the real services:

```bash
npx wrangler d1 migrations apply cdot-world-status --local
npx wrangler dev --local --test-scheduled
curl "http://localhost:8787/__scheduled?cron=*+*+*+*+*"   # one round of checks
curl http://localhost:8787/status/api/summary
```
