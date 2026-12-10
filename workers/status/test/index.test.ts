import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { summaryCacheKey } from "../src/index.ts";

describe("summaryCacheKey", () => {
  it("ignores the query string, so it cannot be used to skip the cache", () => {
    assert.equal(
      summaryCacheKey("https://cdot.world/status/api/summary?fresh=123").url,
      summaryCacheKey("https://cdot.world/status/api/summary").url,
    );
  });
});
