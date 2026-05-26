import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupRepresentatives } from "./lookup";
import { HONOLULU_HALE_ADDRESS } from "./mockSource";
import { createOpenStatesSource } from "./openStatesSource";

const API_KEY = "TEST-OPENSTATES-KEY-georep-2r1-4";
const RAW_BODY = "RAW-UPSTREAM-BODY-georep-2r1-4";

describe("createOpenStatesSource", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps Census and OpenStates responses into canonical state representatives with partial coverage", async () => {
    const fetchMock = fetchFor({
      census: censusResponse(),
      openstates: openStatesResponse()
    });
    const source = createOpenStatesSource({ apiKey: API_KEY, fetchImpl: fetchMock });

    const result = await source.lookupByAddress(HONOLULU_HALE_ADDRESS);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain("geocoding.geo.census.gov/geocoder/geographies/onelineaddress");
    expect(String(fetchMock.mock.calls[1][0])).toContain("v3.openstates.org/people.geo");
    expect(fetchMock.mock.calls[1][1]?.headers).toEqual({ "X-API-KEY": API_KEY });
    expect(result).toMatchObject({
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
      representatives: [
        {
          id: "ocd-person/jane:ocd-division/country:us/state:hi/sldu:13",
          name: "Jane Public",
          office: "Senator",
          level: "state",
          division: "ocd-division/country:us/state:hi/sldu:13",
          party: "Democratic",
          phones: ["808-555-0101"],
          emails: ["jane.public@example.test"],
          urls: [
            "https://openstates.org/person/jane-public/",
            "https://capitol.hawaii.gov/legislature/memberpage.aspx?member=1"
          ],
          channels: [],
          photo_url: "https://example.test/jane.jpg",
          source: "openstates"
        }
      ]
    });
    expect(result.representatives.flatMap((representative) => representative.urls)).not.toContain("javascript:alert(1)");
  });

  it("lets the shared core map empty OpenStates people results to no_results", async () => {
    const source = createOpenStatesSource({
      apiKey: API_KEY,
      fetchImpl: fetchFor({ census: censusResponse(), openstates: { results: [], pagination: {} } })
    });

    const envelope = await lookupRepresentatives(
      { address: HONOLULU_HALE_ADDRESS },
      { env: { GEOREP_MODE: "live" }, representativeSource: source }
    );

    expect(envelope).toMatchObject({
      success: false,
      data: null,
      meta: {
        source: "openstates",
        sources: ["census_geocoder", "openstates"],
        error: {
          code: "no_results",
          message: "No representatives found for this address."
        }
      }
    });
  });

  it("maps a missing OpenStates key to missing_api_key before fetch", async () => {
    const fetchMock = vi.fn();
    const source = createOpenStatesSource({ fetchImpl: fetchMock });

    const envelope = await lookupRepresentatives(
      { address: HONOLULU_HALE_ADDRESS },
      { env: { GEOREP_MODE: "live" }, representativeSource: source }
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(envelope.meta.error?.code).toBe("missing_api_key");
  });

  it("maps fetch aborts to source_timeout", async () => {
    const fetchMock = vi.fn(async () => {
      const error = new Error("timed out");
      error.name = "AbortError";
      throw error;
    });
    const source = createOpenStatesSource({ apiKey: API_KEY, fetchImpl: fetchMock });

    const envelope = await lookupRepresentatives(
      { address: HONOLULU_HALE_ADDRESS },
      { env: { GEOREP_MODE: "live" }, representativeSource: source }
    );

    expect(envelope.meta.error?.code).toBe("source_timeout");
  });

  it.each([
    [429, "source_rate_limited"],
    [500, "source_unavailable"],
    [503, "source_unavailable"]
  ] as const)("maps upstream HTTP %i to %s", async (status, code) => {
    const source = createOpenStatesSource({
      apiKey: API_KEY,
      fetchImpl: fetchFor({
        census: censusResponse(),
        openstates: RAW_BODY,
        openstatesStatus: status
      })
    });

    const envelope = await lookupRepresentatives(
      { address: HONOLULU_HALE_ADDRESS },
      { env: { GEOREP_MODE: "live" }, representativeSource: source }
    );

    expect(envelope.meta.error?.code).toBe(code);
  });

  it("maps malformed Census responses to source_malformed_response", async () => {
    const source = createOpenStatesSource({
      apiKey: API_KEY,
      fetchImpl: fetchFor({ census: { result: {} }, openstates: openStatesResponse() })
    });

    const envelope = await lookupRepresentatives(
      { address: HONOLULU_HALE_ADDRESS },
      { env: { GEOREP_MODE: "live" }, representativeSource: source }
    );

    expect(envelope.meta.error?.code).toBe("source_malformed_response");
  });

  it("maps malformed OpenStates responses to source_malformed_response", async () => {
    const source = createOpenStatesSource({
      apiKey: API_KEY,
      fetchImpl: fetchFor({ census: censusResponse(), openstates: { people: [] } })
    });

    const envelope = await lookupRepresentatives(
      { address: HONOLULU_HALE_ADDRESS },
      { env: { GEOREP_MODE: "live" }, representativeSource: source }
    );

    expect(envelope.meta.error?.code).toBe("source_malformed_response");
  });

  it("maps Census no-match responses to no_results", async () => {
    const source = createOpenStatesSource({
      apiKey: API_KEY,
      fetchImpl: fetchFor({ census: { result: { addressMatches: [] } }, openstates: openStatesResponse() })
    });

    const envelope = await lookupRepresentatives(
      { address: HONOLULU_HALE_ADDRESS },
      { env: { GEOREP_MODE: "live" }, representativeSource: source }
    );

    expect(envelope.meta.error?.code).toBe("no_results");
  });

  it("does not leak raw upstream bodies, resident inputs, exact coordinates, or secrets in envelopes", async () => {
    const fetchMock = fetchFor({
      census: censusResponse(),
      openstates: RAW_BODY,
      openstatesStatus: 500
    });
    const source = createOpenStatesSource({ apiKey: API_KEY, fetchImpl: fetchMock });
    const privateAddress = "530 S King St, Honolulu, HI 96813";

    const envelope = await lookupRepresentatives(
      { address: privateAddress },
      { env: { GEOREP_MODE: "live" }, representativeSource: source }
    );
    const serialized = JSON.stringify(envelope);

    expect(envelope.meta.error?.code).toBe("source_unavailable");
    expect(serialized).not.toContain(RAW_BODY);
    expect(serialized).not.toContain(privateAddress);
    expect(serialized).not.toContain("21.304512");
    expect(serialized).not.toContain("-157.855676");
    expect(serialized).not.toContain(API_KEY);
  });
});

function fetchFor(options: {
  census: unknown;
  openstates: unknown;
  censusStatus?: number;
  openstatesStatus?: number;
}) {
  return vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes("geocoding.geo.census.gov")) {
      return responseFor(options.census, options.censusStatus ?? 200);
    }

    if (url.includes("v3.openstates.org")) {
      return responseFor(options.openstates, options.openstatesStatus ?? 200);
    }

    return responseFor({}, 404);
  });
}

function responseFor(payload: unknown, status: number): Response {
  return new Response(typeof payload === "string" ? payload : JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" }
  });
}

function censusResponse() {
  return {
    result: {
      addressMatches: [
        {
          matchedAddress: "530 S KING ST, HONOLULU, HI, 96813",
          coordinates: {
            x: -157.855676,
            y: 21.304512
          },
          geographies: {
            States: [{ STATE: "15" }]
          }
        }
      ]
    }
  };
}

function openStatesResponse() {
  return {
    results: [
      {
        id: "ocd-person/jane",
        name: "Jane Public",
        party: "Democratic",
        current_role: {
          title: "Senator",
          org_classification: "upper",
          district: "13",
          division_id: "ocd-division/country:us/state:hi/sldu:13"
        },
        jurisdiction: {
          id: "ocd-jurisdiction/country:us/state:hi/government"
        },
        image: "https://example.test/jane.jpg",
        email: "jane.public@example.test",
        openstates_url: "https://openstates.org/person/jane-public/",
        links: [
          { url: "https://capitol.hawaii.gov/legislature/memberpage.aspx?member=1" },
          { url: "javascript:alert(1)" }
        ],
        offices: [{ voice: "808-555-0101" }]
      },
      {
        id: "ocd-person/federal",
        name: "Federal Person",
        party: "Independent",
        current_role: {
          title: "Representative",
          org_classification: "legislature",
          district: "1",
          division_id: "ocd-division/country:us/state:hi/cd:1"
        }
      }
    ],
    pagination: {}
  };
}
