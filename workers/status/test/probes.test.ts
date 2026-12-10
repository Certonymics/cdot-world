import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { checkCLayer, checkCos, checkPLayer, grpcHealthServing } from "../src/probes.ts";
import { json, stubFetch } from "./helpers.ts";

const frame = (flag: number, payload: Uint8Array) => {
  const out = new Uint8Array(5 + payload.length);
  out[0] = flag;
  new DataView(out.buffer).setUint32(1, payload.length);
  out.set(payload, 5);
  return out;
};
const trailer = (text: string) => frame(0x80, new TextEncoder().encode(text));
const concat = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((p) => [...p]));

// What testnet.p-layer.net:43037 answered on 2026-12-10.
const SERVING_REPLY = concat(frame(0, Uint8Array.of(0x08, 0x01)), trailer("grpc-status:0\r\n"));

let fetchStub: ReturnType<typeof stubFetch> | undefined;
afterEach(() => fetchStub?.restore());

describe("grpcHealthServing", () => {
  it("accepts SERVING with grpc-status 0", () => {
    assert.equal(grpcHealthServing(SERVING_REPLY), true);
  });

  it("rejects NOT_SERVING", () => {
    assert.equal(grpcHealthServing(concat(frame(0, Uint8Array.of(0x08, 0x02)), trailer("grpc-status:0\r\n"))), false);
  });

  it("rejects an empty message, which is UNKNOWN", () => {
    assert.equal(grpcHealthServing(concat(frame(0, new Uint8Array()), trailer("grpc-status:0\r\n"))), false);
  });

  it("rejects a failed call", () => {
    assert.equal(grpcHealthServing(trailer("grpc-status:14\r\ngrpc-message:unavailable\r\n")), false);
  });

  it("rejects a reply with no trailer", () => {
    assert.equal(grpcHealthServing(frame(0, Uint8Array.of(0x08, 0x01))), false);
  });

  it("rejects a truncated reply", () => {
    assert.equal(grpcHealthServing(SERVING_REPLY.subarray(0, 6)), false);
  });
});

describe("checkPLayer", () => {
  it("sends one empty frame and passes on a SERVING reply", async () => {
    fetchStub = stubFetch(() => new Response(SERVING_REPLY, { headers: { "Content-Type": "application/grpc-web+proto" } }));
    assert.equal((await checkPLayer()).result, "ok");
    const [request] = fetchStub.requests;
    assert.equal(request.url, "http://testnet.p-layer.net:43037/grpc.health.v1.Health/Check");
    assert.deepEqual(new Uint8Array(await request.arrayBuffer()), new Uint8Array(5));
  });
});

describe("checkCos", () => {
  it("names itself, because COS's WAF refuses a request with no User-Agent", async () => {
    fetchStub = stubFetch((request) =>
      request.headers.get("User-Agent") ? new Response("d1de903a1348") : new Response("Forbidden", { status: 403 }),
    );
    assert.equal((await checkCos()).result, "ok");
  });
});

describe("checkCLayer", () => {
  it("passes when get_status returns a result", async () => {
    fetchStub = stubFetch(() => json({ jsonrpc: "2.0", id: 1, result: { node_id: "N1", current_cycle: 4998 } }));
    assert.equal((await checkCLayer()).result, "ok");
  });

  it("fails on the nginx 502 the testnet answers while its node is down", async () => {
    fetchStub = stubFetch(() => new Response("<html>502 Bad Gateway</html>", { status: 502 }));
    assert.equal((await checkCLayer()).result, "fail");
  });

  it("fails on a JSON-RPC error", async () => {
    fetchStub = stubFetch(() => json({ jsonrpc: "2.0", id: 1, error: { code: -32603, message: "internal" } }));
    assert.equal((await checkCLayer()).result, "fail");
  });

  it("fails when the host cannot be reached", async () => {
    fetchStub = stubFetch(() => {
      throw new TypeError("fetch failed");
    });
    const outcome = await checkCLayer();
    assert.equal(outcome.result, "fail");
    assert.equal(outcome.latencyMs, undefined);
  });
});
