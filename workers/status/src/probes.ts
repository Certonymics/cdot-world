/* The checks behind cdot.world/status that need nothing but a request. Each
   returns an Outcome; `detail` goes to the Worker's logs and never to the
   page, because a raw answer can carry node IPs or a build commit. */

export type Result = "ok" | "fail" | "unknown";

export interface Outcome {
  result: Result;
  latencyMs?: number;
  detail?: string;
}

export const TIMEOUT_MS = 10_000;

/* A Worker's fetch sends no User-Agent, and some of the services refuse a
   request without one. Every request the checks make carries this. */
export const USER_AGENT = "cdot-world-status (+https://cdot.world/status)";

async function httpCheck(
  url: string,
  init: RequestInit,
  healthy: (response: Response) => Promise<boolean>,
): Promise<Outcome> {
  const started = Date.now();
  try {
    const headers = new Headers(init.headers);
    headers.set("User-Agent", USER_AGENT);
    const response = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const latencyMs = Date.now() - started;
    if (await healthy(response)) return { result: "ok", latencyMs };
    return { result: "fail", latencyMs, detail: `${url} answered HTTP ${response.status}` };
  } catch (error) {
    return { result: "fail", detail: `${url}: ${String(error)}` };
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/* COS answers /healthz with its build commit. That proves the process and its
   load balancer, not its stores. */
export const checkCos = () =>
  httpCheck("https://api.certonym.org/healthz", {}, async (response) => {
    await response.arrayBuffer();
    return response.status === 200;
  });

/* The testnet's JSON-RPC node answers only POSTs. Its nginx answers 502 while
   the node is down, so a parsed result is what counts. */
export const checkCLayer = () =>
  httpCheck(
    "https://testnet.c-layer.net/api/v2",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "get_status", params: [] }),
    },
    async (response) => response.status === 200 && isObject(((await response.json()) as { result?: unknown }).result),
  );

/* gRPC answers HTTP 200 even when the call fails, so the health check's own
   answer is read: SERVING, and grpc-status 0 in the trailer. The empty request
   is one uncompressed frame of zero bytes. Plain HTTP on 43037: the host is not
   behind Cloudflare, so a Worker may use any port. */
export const checkPLayer = () =>
  httpCheck(
    "http://testnet.p-layer.net:43037/grpc.health.v1.Health/Check",
    {
      method: "POST",
      headers: { "Content-Type": "application/grpc-web+proto", "X-Grpc-Web": "1" },
      body: new Uint8Array(5),
    },
    async (response) => response.status === 200 && grpcHealthServing(new Uint8Array(await response.arrayBuffer())),
  );

const SERVING = 1;

/* A gRPC-web body is a run of frames: a flag byte (0x80 marks the trailer),
   a 4-byte big-endian length, then the payload. The data frame is a
   HealthCheckResponse, whose field 1 is the status; proto3 omits it when it is
   0 (UNKNOWN). */
export function grpcHealthServing(body: Uint8Array): boolean {
  let status = 0;
  let grpcStatus: string | undefined;
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  for (let offset = 0; offset + 5 <= body.length; ) {
    const flag = body[offset];
    const length = view.getUint32(offset + 1);
    const payload = body.subarray(offset + 5, offset + 5 + length);
    if (payload.length !== length) return false;
    if (flag & 0x80) {
      grpcStatus = new TextDecoder().decode(payload).match(/^grpc-status:\s*(\d+)\s*$/im)?.[1];
    } else {
      const field = readVarintField1(payload);
      if (field === undefined) return false;
      status = field;
    }
    offset += 5 + length;
  }
  return status === SERVING && grpcStatus === "0";
}

function readVarint(bytes: Uint8Array, start: number): [value: number, next: number] | undefined {
  let value = 0;
  for (let i = start, shift = 0; i < bytes.length && shift < 35; i += 1, shift += 7) {
    value += (bytes[i] & 0x7f) * 2 ** shift;
    if (!(bytes[i] & 0x80)) return [value, i + 1];
  }
  return undefined;
}

/* Field 1 of a message, or 0 when it is absent; undefined when the message
   cannot be read. Only varint and length-delimited fields are expected. */
function readVarintField1(message: Uint8Array): number | undefined {
  let found = 0;
  for (let i = 0; i < message.length; ) {
    const key = readVarint(message, i);
    if (!key) return undefined;
    const [tag, afterKey] = key;
    const wireType = tag & 7;
    if (wireType === 0) {
      const value = readVarint(message, afterKey);
      if (!value) return undefined;
      if (tag >> 3 === 1) found = value[0];
      i = value[1];
    } else if (wireType === 2) {
      const length = readVarint(message, afterKey);
      if (!length) return undefined;
      i = length[1] + length[0];
    } else {
      return undefined;
    }
  }
  return found;
}
