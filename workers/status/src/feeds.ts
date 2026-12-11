/* What Google and Microsoft say about their own mail services. Shown beside our
   mailbox checks: a declared incident turns a passing check into "degraded",
   and never decides "down" on its own. Read at most every five minutes; a feed
   that cannot be read declares nothing. */

import type { MailService } from "./mail.ts";
import type { StateStore } from "./state.ts";
import { TIMEOUT_MS, USER_AGENT } from "./probes.ts";

export interface Notice {
  text: string;
  url: string;
}

export type Notices = Partial<Record<MailService, Notice>>;

const KEY = "notices";
const REFRESH_MS = 5 * 60_000;
const GOOGLE_DASHBOARD = "https://www.google.com/appsstatus/dashboard/";
const MICROSOFT_DASHBOARD = "https://status.cloud.microsoft/";

/* Google Workspace's incident list. An incident is open while it has no end. */
export function gmailNotice(incidents: unknown): Notice | undefined {
  if (!Array.isArray(incidents)) return undefined;
  const open = incidents.find(
    (incident) =>
      typeof incident === "object" &&
      incident !== null &&
      !incident.end &&
      Array.isArray(incident.affected_products) &&
      incident.affected_products.some((product: { title?: unknown }) => product?.title === "Gmail"),
  );
  if (!open) return undefined;
  const path = typeof open.uri === "string" && /^incidents\/[A-Za-z0-9]+$/.test(open.uri) ? open.uri : "";
  return { text: "Google reports an ongoing Gmail incident.", url: GOOGLE_DASHBOARD + path };
}

/* Microsoft's consumer status, the feed behind status.cloud.microsoft. It is
   not a documented API; if its shape changes, no notice is shown. */
export function outlookNotice(posts: unknown): Notice | undefined {
  if (!Array.isArray(posts)) return undefined;
  const outlook = posts.find((post) => post?.ServiceWorkloadName === "Outlook.com");
  if (typeof outlook?.Status !== "string" || outlook.Status === "Operational") return undefined;
  return { text: "Microsoft reports an ongoing Outlook.com incident.", url: MICROSOFT_DASHBOARD };
}

async function readFeed(url: string): Promise<unknown> {
  try {
    const response = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

export async function currentNotices(store: StateStore, now: number): Promise<Notices> {
  const stored = JSON.parse((await store.get(KEY)) ?? "null") as { fetchedAt: number; notices: Notices } | null;
  if (stored && now - stored.fetchedAt < REFRESH_MS) return stored.notices;

  const [incidents, posts] = await Promise.all([
    readFeed("https://www.google.com/appsstatus/dashboard/incidents.json"),
    readFeed("https://status.cloud.microsoft/api/posts/m365Consumer"),
  ]);
  const notices: Notices = { gmail: gmailNotice(incidents), outlook: outlookNotice(posts) };
  await store.put(KEY, JSON.stringify({ fetchedAt: now, notices }));
  return notices;
}
