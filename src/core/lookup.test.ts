import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupRepresentatives, RepresentativeSourceError } from "./lookup";
import { HONOLULU_HALE_ADDRESS, lookupMockRepresentatives } from "./mockSource";
import type { AddressLookupResult, GeoRepErrorCode, Representative, RepresentativeSource } from "./types";

function sourceWith(
  lookupByAddress: RepresentativeSource["lookupByAddress"],
  options: Partial<Pick<RepresentativeSource, "name" | "coverage">> = {}
): RepresentativeSource {
  return {
    name: options.name ?? "live-test-source",
    coverage: options.coverage ?? "unknown",
    lookupByAddress
  };
}

describe("lookupRepresentatives", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("returns the mock My Reps envelope from a canonical fixture", async () => {
    const envelope = await lookupRepresentatives({ address: HONOLULU_HALE_ADDRESS, mock: true });

    expect(envelope.schema_version).toBe("1.0");
    expect(envelope.success).toBe(true);
    expect(envelope.meta.source).toBe("mock");
    expect(envelope.meta.sources).toEqual(["mock"]);
    expect(envelope.meta.is_mock).toBe(true);
    expect(envelope.meta.query.type).toBe("address");
    expect(envelope.meta.coverage).toBeUndefined();
    expect(envelope.data?.representatives).toEqual(expect.any(Array));
    expect(envelope.meta.count).toBe(envelope.data?.representatives.length);
    expect(envelope.data?.representatives[0]).toMatchObject({
      id: "fixture:honolulu-hale:0",
      source: "fixture",
      office: "President of the United States"
    });
    expect(envelope.data?.representatives.flatMap((representative) => representative.urls)).not.toContain(
      "javascript:alert(1)"
    );
  });

  it("returns injected live source data with non-mock metadata and the source name", async () => {
    vi.stubEnv("GEOREP_MODE", "live");
    const representatives = lookupMockRepresentatives(HONOLULU_HALE_ADDRESS);
    const lookupByAddress = vi.fn(async (): Promise<AddressLookupResult> => ({ representatives }));

    const envelope = await lookupRepresentatives(
      { address: HONOLULU_HALE_ADDRESS },
      { representativeSource: sourceWith(lookupByAddress, { name: "live-test-source", coverage: "partial" }) }
    );

    expect(lookupByAddress).toHaveBeenCalledWith(HONOLULU_HALE_ADDRESS);
    expect(envelope).toMatchObject({
      success: true,
      data: { representatives },
      meta: {
        source: "live-test-source",
        sources: ["live-test-source"],
        is_mock: false,
        count: representatives.length,
        query: { type: "address" }
      }
    });
  });

  it("returns invalid_input before calling the address source", async () => {
    const lookupByAddress = vi.fn(async (): Promise<AddressLookupResult> => ({ representatives: [] }));
    const sentinel = "742 Evergreen Terrace <UNSAFE-SENTINEL-georep-9pz-3>";

    const envelope = await lookupRepresentatives(
      { address: sentinel, mock: true },
      { representativeSource: sourceWith(lookupByAddress) }
    );
    const serialized = JSON.stringify(envelope);

    expect(lookupByAddress).not.toHaveBeenCalled();
    expect(envelope.success).toBe(false);
    expect(envelope.data).toBeNull();
    expect(envelope.meta.error?.code).toBe("invalid_input");
    expect(serialized).not.toContain(sentinel);
    expect(serialized).not.toContain("742 Evergreen");
  });

  it("returns not_supported for valid coordinates only after validation", async () => {
    const lookupByAddress = vi.fn(async (): Promise<AddressLookupResult> => ({ representatives: [] }));
    const envelope = await lookupRepresentatives(
      { lat: "21.3045", lon: "-157.8557", mock: true },
      { representativeSource: sourceWith(lookupByAddress) }
    );
    const serialized = JSON.stringify(envelope);

    expect(lookupByAddress).not.toHaveBeenCalled();
    expect(envelope.success).toBe(false);
    expect(envelope.meta.error?.code).toBe("not_supported");
    expect(envelope.meta.query).toEqual({ type: "coordinates" });
    expect(serialized).not.toContain("21.3045");
    expect(serialized).not.toContain("-157.8557");
  });

  it("returns live coordinate not_supported without credentials or source calls", async () => {
    vi.stubEnv("GEOREP_MODE", "live");
    const lookupByAddress = vi.fn(async (): Promise<AddressLookupResult> => ({ representatives: [] }));

    const envelope = await lookupRepresentatives(
      { lat: "21.3045", lon: "-157.8557" },
      { representativeSource: sourceWith(lookupByAddress) }
    );
    const serialized = JSON.stringify(envelope);

    expect(lookupByAddress).not.toHaveBeenCalled();
    expect(envelope).toMatchObject({
      success: false,
      data: null,
      meta: {
        source: "live",
        sources: ["live"],
        is_mock: false,
        query: { type: "coordinates" },
        error: { code: "not_supported" }
      }
    });
    expect(serialized).not.toContain("21.3045");
    expect(serialized).not.toContain("-157.8557");
  });

  it("returns source_unavailable in forced live mode until a provider is configured", async () => {
    vi.stubEnv("GEOREP_MODE", "live");

    const envelope = await lookupRepresentatives({ address: "530 S King St, Honolulu, HI 96813" });
    const serialized = JSON.stringify(envelope);

    expect(envelope.success).toBe(false);
    expect(envelope.meta.source).toBe("live");
    expect(envelope.meta.sources).toEqual(["live"]);
    expect(envelope.meta.is_mock).toBe(false);
    expect(envelope.meta.error).toEqual({
      code: "source_unavailable",
      message: "Representative source is unavailable."
    });
    expect(serialized).not.toContain(HONOLULU_HALE_ADDRESS);
  });

  it.each([
    ["source_timeout", "Representative source timed out."],
    ["source_rate_limited", "Representative source is rate limited."],
    ["source_unavailable", "Representative source is unavailable."],
    ["source_malformed_response", "Representative source returned an unexpected response."]
  ] satisfies Array<[GeoRepErrorCode, string]>)(
    "returns a sanitized %s failure from the source facade",
    async (code, message) => {
      vi.stubEnv("GEOREP_MODE", "live");
      const rawUpstream = "RAW-UPSTREAM-BODY-georep-9pz-7";
      const lookupByAddress = vi.fn(async (): Promise<AddressLookupResult> => {
        throw new RepresentativeSourceError(code, `${message} ${rawUpstream}`);
      });

      const envelope = await lookupRepresentatives(
        { address: HONOLULU_HALE_ADDRESS },
        { representativeSource: sourceWith(lookupByAddress) }
      );
      const serialized = JSON.stringify(envelope);

      expect(envelope).toMatchObject({
        success: false,
        data: null,
        meta: {
          source: "live-test-source",
          is_mock: false,
          error: { code, message }
        }
      });
      expect(serialized).not.toContain(rawUpstream);
      expect(serialized).not.toContain(HONOLULU_HALE_ADDRESS);
    }
  );

  it("returns injected no-results as a standard failure envelope", async () => {
    vi.stubEnv("GEOREP_MODE", "live");
    const envelope = await lookupRepresentatives(
      { address: HONOLULU_HALE_ADDRESS },
      { representativeSource: sourceWith(async () => ({ representatives: [] })) }
    );

    expect(envelope).toMatchObject({
      success: false,
      data: null,
      meta: {
        source: "live-test-source",
        is_mock: false,
        count: 0,
        error: {
          code: "no_results",
          message: "No representatives found for this address."
        }
      }
    });
  });

  it("returns partial_results with usable representative data", async () => {
    vi.stubEnv("GEOREP_MODE", "live");
    const representative: Representative = {
      id: "fixture:partial:1",
      name: "Jane Public",
      office: "Mayor",
      level: "local",
      division: "ocd-division/country:us/state:hi/place:honolulu",
      party: null,
      phones: [],
      emails: [],
      urls: [],
      channels: [],
      photo_url: null,
      source: "fixture"
    };

    const envelope = await lookupRepresentatives(
      { address: HONOLULU_HALE_ADDRESS },
      {
        representativeSource: sourceWith(async () => ({
          representatives: [representative],
          partial: true,
          coverage: {
            status: "partial",
            levels: {
              federal: "covered",
              state: "covered",
              county: "missing",
              local: "missing"
            },
            message: "County and local coverage is not available for this source."
          }
        }))
      }
    );

    expect(envelope).toMatchObject({
      success: true,
      data: { representatives: [representative] },
      meta: {
        source: "live-test-source",
        is_mock: false,
        count: 1,
        coverage: {
          status: "partial",
          levels: {
            federal: "covered",
            state: "covered",
            county: "missing",
            local: "missing"
          },
          message: "County and local coverage is not available for this source."
        },
        error: {
          code: "partial_results",
          message: "Representative source returned partial results."
        }
      }
    });
  });

  it("returns internal_error without stack traces or raw exception messages", async () => {
    vi.stubEnv("GEOREP_MODE", "live");
    const rawMessage = "STACK-TRACE-PRIVATE-georep-9pz-7";
    const envelope = await lookupRepresentatives(
      { address: HONOLULU_HALE_ADDRESS },
      {
        representativeSource: sourceWith(async (): Promise<AddressLookupResult> => {
          throw new Error(rawMessage);
        })
      }
    );
    const serialized = JSON.stringify(envelope);

    expect(envelope).toMatchObject({
      success: false,
      data: null,
      meta: {
        error: {
          code: "internal_error",
          message: "My Reps could not complete the lookup."
        }
      }
    });
    expect(serialized).not.toContain(rawMessage);
    expect(serialized).not.toContain("Error:");
  });
});
