/* From check results to what the page shows: each service's status now, and
   its uptime per UTC day for the last 90 days. */

import type { Notices } from "./feeds.ts";
import type { Result } from "./probes.ts";

export const SERVICE_IDS = ["cos", "cdot-id", "c-layer", "p-layer", "gmail", "outlook"] as const;
export type ServiceId = (typeof SERVICE_IDS)[number];

export type Status = "up" | "degraded" | "down" | "unknown";

export interface Current {
  status: Status;
  since: number;
  fails: number;
}

/* One failed request from Cloudflare's edge is not an outage: a service is
   down after `failAfter` failures in a row, and keeps its status until then.
   cDot ID's alarm has already waited, so it goes down on the first. */
export function advance(
  previous: Current | undefined,
  result: Result,
  notice: boolean,
  failAfter: number,
  now: number,
): Current {
  const fails = result === "fail" ? (previous?.fails ?? 0) + 1 : 0;
  let status: Status;
  if (result === "unknown") status = "unknown";
  else if (result === "ok") status = notice ? "degraded" : "up";
  else if (fails >= failAfter) status = "down";
  else status = previous?.status ?? "unknown";
  return { status, fails, since: previous && previous.status === status ? previous.since : now };
}

export const DAYS = 90;
/* A service whose last check is older than this has stopped being checked. */
export const STALE_MS = 5 * 60_000;

export const utcDay = (time: number) => new Date(time).toISOString().slice(0, 10);

export interface CurrentRow {
  service: string;
  status: Status;
  since: number;
  latency_ms: number | null;
  checked_at: number;
}

export interface DailyRow {
  service: string;
  day: string;
  checks: number;
  up: number;
  unknown: number;
}

export interface ServiceSummary {
  status: Status;
  since: string | null;
  checkedAt: string | null;
  latencyMs: number | null;
  notice: { text: string; url: string } | null;
  uptime: number | null;
  days: { day: string; uptime: number | null }[];
}

export interface Summary {
  generatedAt: string;
  services: Record<ServiceId, ServiceSummary>;
}

/* A day's uptime counts only the checks that could decide: a minute when the
   mailbox token was revoked says nothing about Gmail. */
const ratio = (up: number, decided: number) => (decided > 0 ? up / decided : null);

export function summarize(current: CurrentRow[], daily: DailyRow[], notices: Notices, now: number): Summary {
  const days = Array.from({ length: DAYS }, (_, i) => utcDay(now - (DAYS - 1 - i) * 86_400_000));
  const services = Object.fromEntries(
    SERVICE_IDS.map((id) => {
      const row = current.find((r) => r.service === id);
      const fresh = row && now - row.checked_at <= STALE_MS;
      const byDay = new Map(daily.filter((d) => d.service === id).map((d) => [d.day, d]));
      let up = 0;
      let decided = 0;
      const bars = days.map((day) => {
        const d = byDay.get(day);
        if (!d) return { day, uptime: null };
        up += d.up;
        decided += d.checks - d.unknown;
        return { day, uptime: ratio(d.up, d.checks - d.unknown) };
      });
      const notice = id === "gmail" || id === "outlook" ? (notices[id] ?? null) : null;
      const summary: ServiceSummary = {
        status: fresh ? row.status : "unknown",
        since: fresh ? new Date(row.since).toISOString() : null,
        checkedAt: row ? new Date(row.checked_at).toISOString() : null,
        latencyMs: fresh ? row.latency_ms : null,
        notice,
        uptime: ratio(up, decided),
        days: bars,
      };
      return [id, summary];
    }),
  ) as Record<ServiceId, ServiceSummary>;
  return { generatedAt: new Date(now).toISOString(), services };
}
