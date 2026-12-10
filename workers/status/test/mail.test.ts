import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { checkMail, type MailEnv } from "../src/mail.ts";
import { json, memoryState, stubFetch } from "./helpers.ts";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const OUTLOOK: MailEnv = { OUTLOOK_CLIENT_ID: "client", OUTLOOK_REFRESH_TOKEN: "seed-token" };
const GMAIL: MailEnv = { GMAIL_CLIENT_ID: "client", GMAIL_CLIENT_SECRET: "secret", GMAIL_REFRESH_TOKEN: "google-token" };

let fetchStub: ReturnType<typeof stubFetch> | undefined;
afterEach(() => fetchStub?.restore());

const isTokenRequest = (request: Request) =>
  request.url.startsWith("https://login.microsoftonline.com/") || request.url === "https://oauth2.googleapis.com/token";

/* A provider that rotates refresh tokens the way Microsoft does: each refresh
   answers a new one, and only the newest is accepted. */
function rotatingProvider(inbox: () => Response = () => json({ id: "inbox" })) {
  let valid = "seed-token";
  let issued = 0;
  return (request: Request) => {
    if (!isTokenRequest(request)) return inbox();
    return request.formData().then((form) => {
      if (form.get("refresh_token") !== valid) return json({ error: "invalid_grant" }, 400);
      issued += 1;
      valid = `rotated-${issued}`;
      return json({ access_token: `access-${issued}`, expires_in: 3600, refresh_token: valid });
    });
  };
}

describe("checkMail", () => {
  it("is unknown, and asks nothing, while its secrets are not set", async () => {
    fetchStub = stubFetch(() => assert.fail("no request expected"));
    const outcome = await checkMail("gmail", {}, memoryState(), NOW);
    assert.equal(outcome.result, "unknown");
  });

  it("reads the inbox with a refreshed access token", async () => {
    fetchStub = stubFetch(rotatingProvider());
    const outcome = await checkMail("outlook", OUTLOOK, memoryState(), NOW);
    assert.equal(outcome.result, "ok");
    const inbox = fetchStub.requests.at(-1)!;
    assert.equal(inbox.url, "https://graph.microsoft.com/v1.0/me/mailFolders/inbox?$select=id");
    assert.equal(inbox.headers.get("Authorization"), "Bearer access-1");
  });

  it("keeps Microsoft's rotated refresh token and uses it once the access token expires", async () => {
    fetchStub = stubFetch(rotatingProvider());
    const store = memoryState();
    await checkMail("outlook", OUTLOOK, store, NOW);
    const later = NOW + 2 * 3600_000;
    const outcome = await checkMail("outlook", OUTLOOK, store, later);
    assert.equal(outcome.result, "ok");
    assert.equal(fetchStub.requests.filter(isTokenRequest).length, 2);
    assert.equal(fetchStub.requests.at(-1)!.headers.get("Authorization"), "Bearer access-2");
  });

  it("reuses an access token until a minute before it expires", async () => {
    fetchStub = stubFetch(rotatingProvider());
    const store = memoryState();
    await checkMail("outlook", OUTLOOK, store, NOW);
    await checkMail("outlook", OUTLOOK, store, NOW + 58 * 60_000);
    assert.equal(fetchStub.requests.filter(isTokenRequest).length, 1);
  });

  it("drops kept tokens once a new refresh token secret is put", async () => {
    fetchStub = stubFetch(rotatingProvider());
    const store = memoryState();
    await checkMail("outlook", OUTLOOK, store, NOW);
    fetchStub.restore();

    fetchStub = stubFetch((request) =>
      isTokenRequest(request)
        ? request.formData().then((form) =>
            form.get("refresh_token") === "new-seed"
              ? json({ access_token: "fresh", expires_in: 3600, refresh_token: "next" })
              : json({ error: "invalid_grant" }, 400),
          )
        : json({ id: "inbox" }),
    );
    const outcome = await checkMail("outlook", { ...OUTLOOK, OUTLOOK_REFRESH_TOKEN: "new-seed" }, store, NOW + 60_000);
    assert.equal(outcome.result, "ok");
  });

  it("sends Google's client secret and keeps using the secret's refresh token", async () => {
    fetchStub = stubFetch((request) =>
      isTokenRequest(request) ? json({ access_token: "g-access", expires_in: 3599 }) : json({ id: "INBOX" }),
    );
    const store = memoryState();
    await checkMail("gmail", GMAIL, store, NOW);
    await checkMail("gmail", GMAIL, store, NOW + 2 * 3600_000);
    const refreshes = fetchStub.requests.filter(isTokenRequest);
    assert.equal(refreshes.length, 2);
    for (const refresh of refreshes) {
      const form = await refresh.formData();
      assert.equal(form.get("client_secret"), "secret");
      assert.equal(form.get("refresh_token"), "google-token");
    }
    assert.equal(fetchStub.requests.at(-1)!.url, "https://gmail.googleapis.com/gmail/v1/users/me/labels/INBOX");
  });

  it("is unknown, not down, when the refresh token is refused", async () => {
    fetchStub = stubFetch(() => json({ error: "invalid_grant" }, 400));
    assert.equal((await checkMail("gmail", GMAIL, memoryState(), NOW)).result, "unknown");
  });

  it("fails when the provider's token endpoint is down", async () => {
    fetchStub = stubFetch(() => new Response("unavailable", { status: 503 }));
    assert.equal((await checkMail("gmail", GMAIL, memoryState(), NOW)).result, "fail");
  });

  it("fails when the inbox read answers 5xx", async () => {
    fetchStub = stubFetch(rotatingProvider(() => new Response("", { status: 503 })));
    assert.equal((await checkMail("outlook", OUTLOOK, memoryState(), NOW)).result, "fail");
  });

  it("is unknown on a 401 and refreshes on the next run", async () => {
    let inboxStatus = 401;
    fetchStub = stubFetch(rotatingProvider(() => new Response("", { status: inboxStatus })));
    const store = memoryState();
    assert.equal((await checkMail("outlook", OUTLOOK, store, NOW)).result, "unknown");
    inboxStatus = 200;
    assert.equal((await checkMail("outlook", OUTLOOK, store, NOW + 60_000)).result, "ok");
    assert.equal(fetchStub.requests.filter(isTokenRequest).length, 2);
  });
});
