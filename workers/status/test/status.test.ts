import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { advance, DAYS, summarize, type CurrentRow, type DailyRow } from "../src/status.ts";

const T0 = Date.parse("2026-12-10T12:00:00Z");
const MIN = 60_000;

describe("advance", () => {
  it("keeps a service up through one failed check, and marks it down on the second", () => {
    const up = advance(undefined, "ok", false, 2, T0);
    const blip = advance(up, "fail", false, 2, T0 + MIN);
    assert.equal(blip.status, "up");
    assert.equal(blip.since, T0);
    const down = advance(blip, "fail", false, 2, T0 + 2 * MIN);
    assert.equal(down.status, "down");
    assert.equal(down.since, T0 + 2 * MIN);
  });

  it("marks cDot ID down on its alarm's first ALARM", () => {
    assert.equal(advance(advance(undefined, "ok", false, 1, T0), "fail", false, 1, T0 + MIN).status, "down");
  });

  it("is degraded while the provider declares an incident and our check passes", () => {
    assert.equal(advance(undefined, "ok", true, 2, T0).status, "degraded");
  });

  it("is unknown when the check cannot decide, and clears the failure count", () => {
    const failed = advance(advance(undefined, "ok", false, 2, T0), "fail", false, 2, T0 + MIN);
    const unknown = advance(failed, "unknown", false, 2, T0 + 2 * MIN);
    assert.equal(unknown.status, "unknown");
    assert.equal(advance(unknown, "fail", false, 2, T0 + 3 * MIN).status, "unknown");
  });

  it("recovers on the first passing check", () => {
    const down = advance({ status: "down", since: T0, fails: 5 }, "ok", false, 2, T0 + MIN);
    assert.deepEqual(down, { status: "up", since: T0 + MIN, fails: 0 });
  });
});

describe("summarize", () => {
  const row = (service: string, checkedAt = T0): CurrentRow => ({
    service,
    status: "up",
    since: T0 - 3600_000,
    latency_ms: 42,
    checked_at: checkedAt,
  });
  const day = (service: string, date: string, checks: number, up: number, unknown = 0): DailyRow => ({
    service,
    day: date,
    checks,
    up,
    unknown,
  });

  it("lists 90 days ending today, oldest first, with null for days without checks", () => {
    const { services } = summarize([row("cos")], [day("cos", "2026-12-10", 10, 10)], {}, T0);
    assert.equal(services.cos.days.length, DAYS);
    assert.equal(services.cos.days[0].day, "2026-09-12");
    assert.deepEqual(services.cos.days.at(-1), { day: "2026-12-10", uptime: 1 });
    assert.equal(services.cos.days[0].uptime, null);
  });

  it("counts only the checks that decided", () => {
    const { services } = summarize(
      [row("gmail")],
      [day("gmail", "2026-12-09", 1440, 700, 40), day("gmail", "2026-12-10", 720, 720)],
      {},
      T0,
    );
    assert.equal(services.gmail.days.at(-2)!.uptime, 0.5);
    assert.equal(services.gmail.uptime, 1420 / 2120);
  });

  it("reports a service whose checks stopped as unknown", () => {
    const { services } = summarize([row("cos", T0 - 6 * MIN)], [], {}, T0);
    assert.equal(services.cos.status, "unknown");
    assert.equal(services.cos.latencyMs, null);
    assert.equal(services.cos.checkedAt, new Date(T0 - 6 * MIN).toISOString());
  });

  it("names every service, checked or not, and puts notices on the mail services only", () => {
    const notice = { text: "Google reports an ongoing Gmail incident.", url: "https://www.google.com/appsstatus/dashboard/" };
    const { services } = summarize([], [], { gmail: notice }, T0);
    assert.deepEqual(Object.keys(services), ["cos", "cdot-id", "c-layer", "p-layer", "gmail", "outlook"]);
    assert.equal(services.cos.status, "unknown");
    assert.deepEqual(services.gmail.notice, notice);
    assert.equal(services.outlook.notice, null);
  });
});
