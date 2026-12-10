import type { StateStore } from "../src/state.ts";

export function memoryState(entries: Record<string, string> = {}): StateStore & { entries: Record<string, string> } {
  return {
    entries,
    async get(key) {
      return entries[key] ?? null;
    },
    async put(key, value) {
      entries[key] = value;
    },
  };
}

type Handler = (request: Request) => Response | Promise<Response>;

/* Replaces fetch for one test. Every request goes to the handler, so a
   request the test did not expect fails the test instead of reaching the
   network. */
export function stubFetch(handler: Handler): { requests: Request[]; restore(): void } {
  const original = globalThis.fetch;
  const requests: Request[] = [];
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    requests.push(request.clone());
    return handler(request);
  };
  return { requests, restore: () => void (globalThis.fetch = original) };
}

export const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
