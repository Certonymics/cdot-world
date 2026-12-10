import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { currentNotices, gmailNotice, outlookNotice } from "../src/feeds.ts";
import { json, memoryState, stubFetch } from "./helpers.ts";

const gmailIncident = (end: string | null) => ({
  id: "abc",
  uri: "incidents/abc123",
  begin: "2026-12-10T10:00:00+00:00",
  end,
  affected_products: [{ title: "Gmail", id: "NNnDkY9CPrH1rBGRQbSB" }],
});

const outlookPosts = (status: string) => [
  { ServiceWorkloadName: "M365Consumer", Status: "Operational" },
  { ServiceWorkloadName: "Outlook.com", Status: status },
];

let fetchStub: ReturnType<typeof stubFetch> | undefined;
afterEach(() => fetchStub?.restore());

describe("gmailNotice", () => {
  it("names an open Gmail incident and links to it", () => {
    assert.deepEqual(gmailNotice([gmailIncident(null)]), {
      text: "Google reports an ongoing Gmail incident.",
      url: "https://www.google.com/appsstatus/dashboard/incidents/abc123",
    });
  });

  it("ignores ended incidents and other products", () => {
    const chrome = { ...gmailIncident(null), affected_products: [{ title: "ChromeOS" }] };
    assert.equal(gmailNotice([gmailIncident("2026-12-10T11:00:00+00:00"), chrome]), undefined);
  });

  it("links to the dashboard when the incident's path looks wrong", () => {
    assert.equal(gmailNotice([{ ...gmailIncident(null), uri: "https://elsewhere" }])?.url, "https://www.google.com/appsstatus/dashboard/");
  });

  it("declares nothing for a feed it cannot read", () => {
    assert.equal(gmailNotice({ incidents: [] }), undefined);
  });
});

describe("outlookNotice", () => {
  it("names Outlook.com when it is not operational", () => {
    assert.equal(outlookNotice(outlookPosts("ServiceDegradation"))?.text, "Microsoft reports an ongoing Outlook.com incident.");
  });

  it("is quiet while Outlook.com is operational, or missing", () => {
    assert.equal(outlookNotice(outlookPosts("Operational")), undefined);
    assert.equal(outlookNotice([{ ServiceWorkloadName: "OneDriveConsumer", Status: "ServiceInterruption" }]), undefined);
    assert.equal(outlookNotice("not a list"), undefined);
  });
});

describe("currentNotices", () => {
  const NOW = Date.parse("2026-12-10T12:00:00Z");
  const feeds = () =>
    stubFetch((request) =>
      request.url.includes("google.com") ? json([gmailIncident(null)]) : json(outlookPosts("Operational")),
    );

  it("reads both feeds at most every five minutes", async () => {
    fetchStub = feeds();
    const store = memoryState();
    const first = await currentNotices(store, NOW);
    await currentNotices(store, NOW + 4 * 60_000);
    assert.equal(fetchStub.requests.length, 2);
    assert.ok(first.gmail);
    assert.equal(first.outlook, undefined);
    await currentNotices(store, NOW + 5 * 60_000);
    assert.equal(fetchStub.requests.length, 4);
  });

  it("declares nothing when a feed cannot be reached", async () => {
    fetchStub = stubFetch(() => {
      throw new TypeError("fetch failed");
    });
    assert.deepEqual(await currentNotices(memoryState(), NOW), { gmail: undefined, outlook: undefined });
  });
});
