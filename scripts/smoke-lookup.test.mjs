import { describe, expect, it, vi } from "vitest";
import { collectLookupSmokeFailures, fetchLookupJsonWithRetry } from "./smoke-lookup.mjs";

describe("collectLookupSmokeFailures", () => {
  it("accepts live OpenStates metadata with current partial coverage", () => {
    expect(
      collectLookupSmokeFailures({
        payload: livePayload(),
        responseOk: true,
        responseStatus: 200,
        expectMock: false
      })
    ).toEqual([]);
  });

  it("rejects mock metadata when live smoke is expected", () => {
    const payload = livePayload({
      meta: {
        source: "mock",
        sources: ["mock"],
        is_mock: true
      }
    });

    expect(
      collectLookupSmokeFailures({
        payload,
        responseOk: true,
        responseStatus: 200,
        expectMock: false
      })
    ).toEqual(
      expect.arrayContaining([
        "expected meta.is_mock false, got true",
        'expected live meta.source "openstates"',
        'expected live meta.sources to include "census_geocoder"',
        'expected live meta.sources to include "openstates"'
      ])
    );
  });

  it("rejects live smoke without coverage metadata", () => {
    const payload = livePayload({
      meta: {
        coverage: undefined
      }
    });

    expect(
      collectLookupSmokeFailures({
        payload,
        responseOk: true,
        responseStatus: 200,
        expectMock: false
      })
    ).toEqual(expect.arrayContaining(["expected live meta.coverage object"]));
  });

  it("retries transient fetch failures before reading the response", async () => {
    const fetchImpl = vi.fn()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(responseFor(livePayload()));
    const sleeps = [];

    const result = await fetchLookupJsonWithRetry(new URL("https://example.test/api/lookup"), {
      attempts: 2,
      retryDelayMs: 25,
      request: {},
      fetchImpl,
      sleep: (ms) => {
        sleeps.push(ms);
        return Promise.resolve();
      }
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([25]);
    expect(result.payload.meta.source).toBe("openstates");
  });

  it("returns app error JSON without retrying", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(responseFor({
      schema_version: "1.0",
      success: false,
      data: null,
      meta: {
        source: "openstates",
        sources: ["census_geocoder", "openstates"],
        is_mock: false,
        query: { type: "address" },
        count: 0,
        latency_ms: 0,
        generated_at: "2026-05-23T00:00:00.000Z",
        error: { code: "missing_api_key", message: "Live lookup requires server-side source credentials." }
      }
    }, 503));

    const result = await fetchLookupJsonWithRetry(new URL("https://example.test/api/lookup"), {
      attempts: 3,
      retryDelayMs: 25,
      request: {},
      fetchImpl,
      sleep: () => Promise.resolve()
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.response.status).toBe(503);
    expect(result.payload.meta.error.code).toBe("missing_api_key");
  });
});

function responseFor(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" }
  });
}

function livePayload(overrides = {}) {
  const metaOverrides = overrides.meta ?? {};
  const { meta: _metaOverride, ...envelopeOverrides } = overrides;
  const meta = {
    source: "openstates",
    sources: ["census_geocoder", "openstates"],
    is_mock: false,
    count: 1,
    latency_ms: 7,
    generated_at: "2026-05-23T00:00:00.000Z",
    coverage: {
      status: "partial",
      levels: {
        federal: "missing",
        state: "covered",
        county: "missing",
        local: "missing"
      },
      message: "Live lookup currently covers state legislators only."
    },
    ...metaOverrides
  };

  if (Object.prototype.hasOwnProperty.call(metaOverrides, "coverage") && metaOverrides.coverage === undefined) {
    delete meta.coverage;
  }

  return {
    schema_version: "1.0",
    success: true,
    data: {
      representatives: [
        {
          id: "ocd-person/api-test:ocd-division/country:us/state:hi/sldl:24",
          name: "API Test",
          office: "Representative",
          level: "state",
          division: "ocd-division/country:us/state:hi/sldl:24",
          party: "Democratic",
          phones: [],
          emails: [],
          urls: [],
          channels: [],
          photo_url: null,
          source: "openstates"
        }
      ]
    },
    meta,
    ...envelopeOverrides
  };
}
