/* The Worker behind cdot.world/status. Every minute it checks each service
   and records the result in D1. It answers two routes on cdot.world:
     GET  /status/api/summary  what the status page shows (src/pages/status.astro)
     POST /status/api/sns      cDot ID's alarm, pushed by AWS (sns.ts) */

import { currentNotices, type Notices } from "./feeds.ts";
import { checkMail, type MailEnv } from "./mail.ts";
import { checkCLayer, checkCos, checkPLayer, type Outcome } from "./probes.ts";
import { ALARM_KEY, handleSns, type AlarmState } from "./sns.ts";
import { d1State, type StateStore } from "./state.ts";
import {
  advance,
  DAYS,
  summarize,
  utcDay,
  type Current,
  type CurrentRow,
  type DailyRow,
  type ServiceId,
} from "./status.ts";

/* One cache entry for every viewer. A query string must not make a new one, or
   anyone could send each request through to D1, which the cron also uses. */
export const summaryCacheKey = (url: string) => new Request(new URL("/status/api/summary", url).href);

export interface Env extends MailEnv {
  DB: D1Database;
  SNS_TOPIC_ARN: string;
}

/* The alarm reports a state, not a request, so it has no latency. Until AWS
   has sent one, cDot ID is unknown. */
async function checkCdotId(store: StateStore): Promise<Outcome> {
  const alarm = JSON.parse((await store.get(ALARM_KEY)) ?? "null") as AlarmState | null;
  if (alarm?.value === "OK") return { result: "ok" };
  if (alarm?.value === "ALARM") return { result: "fail", detail: "cdot-id: the KYC alarm is in ALARM" };
  return { result: "unknown", detail: `cdot-id: the KYC alarm is ${alarm?.value ?? "not yet reported"}` };
}

const CHECKS: { id: ServiceId; failAfter: number; run(env: Env, store: StateStore, now: number): Promise<Outcome> }[] = [
  { id: "cos", failAfter: 2, run: () => checkCos() },
  { id: "cdot-id", failAfter: 1, run: (_, store) => checkCdotId(store) },
  { id: "c-layer", failAfter: 2, run: () => checkCLayer() },
  { id: "p-layer", failAfter: 2, run: () => checkPLayer() },
  { id: "gmail", failAfter: 2, run: (env, store, now) => checkMail("gmail", env, store, now) },
  { id: "outlook", failAfter: 2, run: (env, store, now) => checkMail("outlook", env, store, now) },
];

/* Daily rows are kept a little past the 90 days shown. */
const KEEP_DAYS = DAYS + 10;

async function runChecks(env: Env, now: number): Promise<void> {
  const store = d1State(env.DB, () => now);
  const notices = await currentNotices(store, now);
  const outcomes = await Promise.all(CHECKS.map((check) => check.run(env, store, now)));
  const { results } = await env.DB.prepare("SELECT service, status, since, fails FROM current").all<
    Current & { service: string }
  >();
  const day = utcDay(now);

  const writes = CHECKS.flatMap((check, i) => {
    const outcome = outcomes[i];
    if (outcome.result !== "ok") console.log(`${check.id}: ${outcome.result}: ${outcome.detail ?? ""}`);
    const previous = results.find((r) => r.service === check.id);
    const notice = check.id === "gmail" || check.id === "outlook" ? Boolean(notices[check.id]) : false;
    const next = advance(previous, outcome.result, notice, check.failAfter, now);
    const up = next.status === "up" || next.status === "degraded" ? 1 : 0;
    const unknown = next.status === "unknown" ? 1 : 0;
    return [
      env.DB.prepare(
        "INSERT INTO current (service, status, since, fails, latency_ms, checked_at) VALUES (?, ?, ?, ?, ?, ?) " +
          "ON CONFLICT (service) DO UPDATE SET status = excluded.status, since = excluded.since, " +
          "fails = excluded.fails, latency_ms = excluded.latency_ms, checked_at = excluded.checked_at",
      ).bind(check.id, next.status, next.since, next.fails, outcome.latencyMs ?? null, now),
      env.DB.prepare(
        "INSERT INTO daily (service, day, checks, up, unknown) VALUES (?, ?, 1, ?, ?) " +
          "ON CONFLICT (service, day) DO UPDATE SET checks = checks + 1, up = up + excluded.up, " +
          "unknown = unknown + excluded.unknown",
      ).bind(check.id, day, up, unknown),
    ];
  });
  writes.push(env.DB.prepare("DELETE FROM daily WHERE day < ?").bind(utcDay(now - KEEP_DAYS * 86_400_000)));
  await env.DB.batch(writes);
}

async function summary(env: Env, now: number): Promise<Response> {
  const store = d1State(env.DB, () => now);
  const since = utcDay(now - (DAYS - 1) * 86_400_000);
  const [current, daily, notices] = await Promise.all([
    env.DB.prepare("SELECT service, status, since, latency_ms, checked_at FROM current").all<CurrentRow>(),
    env.DB.prepare("SELECT service, day, checks, up, unknown FROM daily WHERE day >= ?").bind(since).all<DailyRow>(),
    store.get("notices"),
  ]);
  const stored = JSON.parse(notices ?? "null") as { notices: Notices } | null;
  const body = summarize(current.results, daily.results, stored?.notices ?? {}, now);
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=30" } });
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === "/status/api/summary" && request.method === "GET") {
      // Every viewer refreshes each minute; one D1 read serves them all for 30 s.
      const cache = caches.default;
      const key = summaryCacheKey(request.url);
      const hit = await cache.match(key);
      if (hit) return hit;
      const response = await summary(env, Date.now());
      ctx.waitUntil(cache.put(key, response.clone()));
      return response;
    }
    if (pathname === "/status/api/sns" && request.method === "POST") {
      return handleSns(await request.text(), env.SNS_TOPIC_ARN, d1State(env.DB, Date.now));
    }
    return new Response("Not found\n", { status: 404 });
  },

  async scheduled(controller, env) {
    await runChecks(env, controller.scheduledTime);
  },
} satisfies ExportedHandler<Env>;
