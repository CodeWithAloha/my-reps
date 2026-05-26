import { describe, expect, it } from "vitest";
import { normalizeRenderableAddressDraft, validateLookupRequest } from "./validation";

describe("validateLookupRequest", () => {
  it("normalizes address input with NFC", () => {
    const result = validateLookupRequest({ address: "Cafe\u0301 Civic Center" });

    expect(result).toMatchObject({
      ok: true,
      query: { type: "address" },
      address: "Caf\u00e9 Civic Center"
    });
  });

  it("keeps unsafe address drafts out of renderable UI state", () => {
    expect(normalizeRenderableAddressDraft("Safe Civic Center")).toBe("Safe Civic Center");
    expect(normalizeRenderableAddressDraft("Unsafe <private residence>")).toBeNull();
    expect(normalizeRenderableAddressDraft("Unsafe\nprivate residence")).toBeNull();
    expect(normalizeRenderableAddressDraft("a".repeat(301))).toBeNull();
  });

  it.each([
    ["blank", { address: "   " }],
    ["newline control", { address: "123 Main\nSt" }],
    ["tab control", { address: "123 Main\tSt" }],
    ["literal less-than", { address: "123 < Main St" }],
    ["literal greater-than", { address: "123 > Main St" }],
    ["too long", { address: `${"a".repeat(301)}` }]
  ])("rejects invalid address input: %s", (_caseName, request) => {
    const result = validateLookupRequest(request);

    expect(result.ok).toBe(false);
    expect(result.query).toEqual({ type: "address" });
    if (result.ok) {
      throw new Error("expected validation to fail");
    }
    expect(result.message).toEqual(expect.any(String));
  });

  it.each([
    ["one coordinate", { lat: "21.3" }],
    ["address and coordinates", { address: "530 S King St", lat: "21.3", lon: "-157.8" }],
    ["non-finite latitude", { lat: "Infinity", lon: "-157.8" }],
    ["non-decimal latitude", { lat: "0x15", lon: "-157.8" }],
    ["exponent latitude", { lat: "2.13e1", lon: "-157.8" }],
    ["out-of-range latitude", { lat: "91", lon: "0" }],
    ["out-of-range longitude", { lat: "21.3", lon: "-181" }]
  ])("rejects invalid coordinate input: %s", (_caseName, request) => {
    const result = validateLookupRequest(request);

    expect(result.ok).toBe(false);
    expect(result.query).toEqual({ type: "coordinates" });
    if (result.ok) {
      throw new Error("expected validation to fail");
    }
    expect(result.message).toEqual(expect.any(String));
  });

  it("accepts finite decimal coordinates without echoing values into the query", () => {
    const result = validateLookupRequest({ lat: "21.3045", lon: "-157.8557" });

    expect(result).toMatchObject({
      ok: true,
      query: { type: "coordinates" },
      lat: 21.3045,
      lon: -157.8557
    });
    expect(JSON.stringify(result.query)).not.toContain("21.3045");
    expect(JSON.stringify(result.query)).not.toContain("-157.8557");
  });
});
