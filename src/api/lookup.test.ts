import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupRepresentatives } from "../core/lookup";
import { HONOLULU_HALE_ADDRESS } from "../core/mockSource";
import type { GeoRepEnvelope, GeoRepErrorCode, LookupData } from "../core/types";
import { handleLookupRequest, statusForEnvelope } from "./lookup";

describe("handleLookupRequest", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("returns the same canonical representative data as the core mock lookup", async () => {
    const response = await handleLookupRequest(
      new Request("http://local.test/api/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address: HONOLULU_HALE_ADDRESS, mock: true })
      })
    );
    const apiEnvelope = await response.json();
    const coreEnvelope = await lookupRepresentatives({ address: HONOLULU_HALE_ADDRESS, mock: true });

    expect(response.status).toBe(200);
    expect(apiEnvelope.data.representatives).toEqual(coreEnvelope.data?.representatives);
    expect(stripVolatile(apiEnvelope)).toEqual(stripVolatile(coreEnvelope));
  });

  it("returns 400 invalid_input without echoing unsafe address input", async () => {
    const sentinel = "API-SENTINEL-georep-9pz-3 <private residence>";
    const response = await handleLookupRequest(
      new Request("http://local.test/api/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address: sentinel, mock: true })
      })
    );
    const envelope = await response.json();
    const serialized = JSON.stringify(envelope);

    expect(response.status).toBe(400);
    expect(envelope).toMatchObject({
      success: false,
      data: null,
      meta: {
        query: { type: "address" },
        error: { code: "invalid_input" }
      }
    });
    expect(serialized).not.toContain(sentinel);
    expect(serialized).not.toContain("API-SENTINEL-georep-9pz-3");
  });

  it("returns 400 invalid_input without echoing exact coordinates", async () => {
    const response = await handleLookupRequest(
      new Request("http://local.test/api/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lat: 21.3045, lon: -181.8557, mock: true })
      })
    );
    const envelope = await response.json();
    const serialized = JSON.stringify(envelope);

    expect(response.status).toBe(400);
    expect(envelope).toMatchObject({
      success: false,
      data: null,
      meta: {
        query: { type: "coordinates" },
        error: { code: "invalid_input" }
      }
    });
    expect(serialized).not.toContain("21.3045");
    expect(serialized).not.toContain("-181.8557");
  });

  it("returns 400 invalid_input for partial coordinate input", async () => {
    const response = await handleLookupRequest(
      new Request("http://local.test/api/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lat: 21.3045, mock: true })
      })
    );
    const envelope = await response.json();
    const serialized = JSON.stringify(envelope);

    expect(response.status).toBe(400);
    expect(envelope).toMatchObject({
      success: false,
      data: null,
      meta: {
        query: { type: "coordinates" },
        error: { code: "invalid_input" }
      }
    });
    expect(serialized).not.toContain("21.3045");
  });

  it("returns 400 live coordinate not_supported without credentials or fetch", async () => {
    vi.stubEnv("GEOREP_MODE", "live");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleLookupRequest(
      new Request("http://local.test/api/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lat: 21.3045, lon: -157.8557 })
      })
    );
    const envelope = await response.json();
    const serialized = JSON.stringify(envelope);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.status).toBe(400);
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
    expect(serialized).not.toContain("missing_api_key");
    expect(serialized).not.toContain("21.3045");
    expect(serialized).not.toContain("-157.8557");
  });

  it("returns missing_api_key when live mode has no OpenStates key", async () => {
    const response = await handleLookupRequest(
      new Request("http://local.test/api/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address: HONOLULU_HALE_ADDRESS })
      }),
      { env: { GEOREP_MODE: "live" } }
    );
    const envelope = await response.json();
    const serialized = JSON.stringify(envelope);

    expect(response.status).toBe(503);
    expect(envelope).toMatchObject({
      success: false,
      data: null,
      meta: {
        source: "openstates",
        sources: ["census_geocoder", "openstates"],
        is_mock: false,
        query: { type: "address" },
        error: { code: "missing_api_key" }
      }
    });
    expect(serialized).not.toContain(HONOLULU_HALE_ADDRESS);
  });

  it("uses the shared OpenStates provider in live mode with env bindings", async () => {
    const fetchMock = fetchForLiveProvider();
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleLookupRequest(
      new Request("http://local.test/api/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address: HONOLULU_HALE_ADDRESS })
      }),
      { env: { GEOREP_MODE: "live", OPENSTATES_API_KEY: "API-TEST-KEY-georep-2r1-4" } }
    );
    const envelope = await response.json();

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1]?.headers).toEqual({ "X-API-KEY": "API-TEST-KEY-georep-2r1-4" });
    expect(envelope).toMatchObject({
      success: true,
      data: {
        representatives: [
          {
            id: "ocd-person/api-test:ocd-division/country:us/state:hi/sldl:24",
            name: "API Test",
            level: "state",
            source: "openstates"
          }
        ]
      },
      meta: {
        source: "openstates",
        sources: ["census_geocoder", "openstates"],
        coverage: {
          status: "partial",
          levels: {
            federal: "missing",
            state: "covered",
            county: "missing",
            local: "missing"
          }
        }
      }
    });
  });

  it("uses Cloudflare-style env bindings for runtime mode", async () => {
    const response = await handleLookupRequest(
      new Request("http://local.test/api/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address: HONOLULU_HALE_ADDRESS })
      }),
      { env: { GEOREP_MODE: "mock" } }
    );
    const envelope = await response.json();

    expect(response.status).toBe(200);
    expect(envelope).toMatchObject({
      success: true,
      meta: {
        source: "mock",
        is_mock: true
      }
    });
  });

  it("handles API preflight with same-origin CORS only", async () => {
    const response = await handleLookupRequest(
      new Request("http://local.test/api/lookup", {
        method: "OPTIONS",
        headers: { origin: "http://local.test" }
      })
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe("http://local.test");
    expect(response.headers.get("access-control-allow-methods")).toContain("POST");
  });

  it.each([
    ["missing_api_key", 503],
    ["source_timeout", 504],
    ["source_rate_limited", 429],
    ["source_unavailable", 503],
    ["source_malformed_response", 502],
    ["no_results", 404],
    ["partial_results", 206],
    ["internal_error", 500]
  ] satisfies Array<[GeoRepErrorCode, number]>)("maps %s to HTTP %i", (code, status) => {
    expect(statusForEnvelope(envelopeFor(code))).toBe(status);
  });
});

function envelopeFor(code: GeoRepErrorCode): GeoRepEnvelope<LookupData> {
  const success = code === "partial_results";
  const representatives = success
    ? [
        {
          id: "fixture:partial:1",
          name: "Jane Public",
          office: "Mayor",
          level: "local" as const,
          division: "ocd-division/country:us/state:hi/place:honolulu",
          party: null,
          phones: [],
          emails: [],
          urls: [],
          channels: [],
          photo_url: null,
          source: "fixture"
        }
      ]
    : [];

  return {
    schema_version: "1.0",
    success,
    data: success ? { representatives } : null,
    meta: {
      source: "live",
      sources: ["live"],
      is_mock: false,
      query: { type: "address" },
      count: representatives.length,
      latency_ms: 0,
      generated_at: "2026-05-23T00:00:00.000Z",
      error: { code, message: "Sanitized message." }
    }
  };
}

function stripVolatile(envelope: unknown) {
  const cloned = structuredClone(envelope) as { meta: { generated_at?: string; latency_ms?: number } };
  delete cloned.meta.generated_at;
  delete cloned.meta.latency_ms;
  return cloned;
}

function fetchForLiveProvider() {
  return vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes("geocoding.geo.census.gov")) {
      return new Response(
        JSON.stringify({
          result: {
            addressMatches: [{ coordinates: { x: -157.855676, y: 21.304512 }, geographies: {} }]
          }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({
        results: [
          {
            id: "ocd-person/api-test",
            name: "API Test",
            party: "Democratic",
            current_role: {
              title: "Representative",
              org_classification: "lower",
              district: "24",
              division_id: "ocd-division/country:us/state:hi/sldl:24"
            }
          }
        ],
        pagination: {}
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  });
}
