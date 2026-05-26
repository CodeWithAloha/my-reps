import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cliExitCodeForError } from "../core/errorMapping";
import { HONOLULU_HALE_ADDRESS } from "../core/mockSource";
import type { AddressLookupResult, GeoRepErrorCode, Representative, RepresentativeSource } from "../core/types";
import { runGeorepCli } from "./georep";

describe("georep CLI", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("writes parseable schema JSON only by default", () => {
    const result = spawnSync(process.execPath, [path.resolve("bin/georep.js"), "schema"], { encoding: "utf8" });

    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");

    const parsed = JSON.parse(result.stdout);
    expect(parsed).toMatchObject({
      schema_version: "1.0",
      success: true,
      data: {
        schema_version: "1.0",
        envelope_schema: {
          schema_version: "1.0",
          required_top_level_fields: ["schema_version", "success", "data", "meta"],
          meta_optional_fields: ["query", "command", "coverage", "error"],
          coverage_schema: {
            status: ["complete", "partial", "unknown"],
            levels: ["federal", "state", "county", "local"],
            level_values: ["covered", "missing", "unknown"]
          }
        },
        representative_schema: {
          fields: {
            id: expect.any(String),
            source: expect.any(String)
          }
        },
        error_code_enum: [
          "invalid_input",
          "not_supported",
          "missing_api_key",
          "source_timeout",
          "source_rate_limited",
          "source_unavailable",
          "source_malformed_response",
          "no_results",
          "partial_results",
          "internal_error"
        ],
        cli_commands: expect.arrayContaining([
          expect.objectContaining({ name: "lookup" }),
          expect.objectContaining({ name: "schema" }),
          expect.objectContaining({ name: "source-status" })
        ])
      },
      meta: {
        command: "schema",
        source: "georep",
        sources: ["georep"],
        is_mock: false,
        count: expect.any(Number),
        latency_ms: expect.any(Number),
        generated_at: expect.any(String)
      }
    });
    expect(parsed.data.errors.map((error: { code: string }) => error.code)).toEqual(parsed.data.error_code_enum);
  });

  it("writes schema Markdown only with --pretty", () => {
    const result = spawnSync(process.execPath, [path.resolve("bin/georep.js"), "schema", "--pretty"], {
      encoding: "utf8"
    });

    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain("# My Reps Schema 1.0");
    expect(result.stdout).toContain("### Coverage Metadata");
    expect(result.stdout).toContain("`meta.coverage` is optional.");
    expect(result.stdout).toContain("| invalid_input | Lookup input is invalid. |");
    expect(result.stdout).not.toContain("```");
    expect(result.stdout.trim().startsWith("{")).toBe(false);
    expect(() => JSON.parse(result.stdout)).toThrow();
  });

  it("writes parseable source-status JSON without secrets or resident inputs", () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), "georep-cli-status-"));
    const sentinelSecret = "STATUS-SECRET-georep-9pz-4";
    const residentAddress = "742 Evergreen Terrace georep-9pz-4";
    writeFileSync(path.join(tempDir, ".env"), `SOME_FUTURE_SOURCE_KEY=${sentinelSecret}\nGEOREP_MODE=live\n`);

    try {
      const result = spawnSync(process.execPath, [path.resolve("bin/georep.js"), "source-status"], {
        cwd: tempDir,
        encoding: "utf8",
        env: {
          ...process.env,
          SOME_FUTURE_SOURCE_KEY: "",
          OPENSTATES_API_KEY: "",
          GEOREP_MODE: "",
          ADDRESS: residentAddress,
          LAT: "21.304512",
          LON: "-157.855676"
        }
      });

      expect(result.status).toBe(0);
      expect(result.stderr).toBe("");

      const parsed = JSON.parse(result.stdout);
      const serialized = JSON.stringify(parsed);
      expect(parsed).toMatchObject({
        schema_version: "1.0",
        success: true,
        data: {
          schema_version: "1.0",
          sources: [
            {
              name: "mock",
              mode: "live",
              configured: true,
              available: true
            },
            {
              name: "live",
              mode: "live",
              configured: false,
              available: false
            }
          ]
        },
        meta: {
          command: "source-status",
          source: "georep",
          sources: ["mock", "live"],
          is_mock: false,
          count: 2,
          latency_ms: expect.any(Number),
          generated_at: expect.any(String)
        }
      });
      expect(serialized).not.toContain(sentinelSecret);
      expect(serialized).not.toContain("SOME_FUTURE_SOURCE_KEY");
      expect(serialized).not.toContain(residentAddress);
      expect(serialized).not.toContain("21.304512");
      expect(serialized).not.toContain("-157.855676");
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("reports live configured when OpenStates credentials are present without exposing credential details", () => {
    const secret = "STATUS-OPENSTATES-SECRET-georep-2r1-4";
    const result = spawnSync(process.execPath, [path.resolve("bin/georep.js"), "source-status"], {
      encoding: "utf8",
      env: {
        ...process.env,
        GEOREP_MODE: "live",
        OPENSTATES_API_KEY: secret
      }
    });
    const parsed = JSON.parse(result.stdout);
    const serialized = JSON.stringify(parsed);

    expect(result.status).toBe(0);
    expect(parsed.data.sources).toContainEqual({
      name: "live",
      mode: "live",
      configured: true,
      available: false
    });
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain("OPENSTATES_API_KEY");
  });

  it("writes source-status Markdown only with --pretty", () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), "georep-cli-status-empty-"));

    try {
      const result = spawnSync(process.execPath, [path.resolve("bin/georep.js"), "source-status", "--pretty"], {
        cwd: tempDir,
        encoding: "utf8",
        env: {
          ...process.env,
          GEOREP_MODE: "",
          OPENSTATES_API_KEY: ""
        }
      });

      expect(result.status).toBe(0);
      expect(result.stderr).toBe("");
      expect(result.stdout).toContain("# My Reps Source Status 1.0");
      expect(result.stdout).toContain("| mock | auto | yes | yes |");
      expect(result.stdout).toContain("| live | auto | no | no |");
      expect(result.stdout).not.toContain("```");
      expect(result.stdout.trim().startsWith("{")).toBe(false);
      expect(() => JSON.parse(result.stdout)).toThrow();
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("writes parseable lookup JSON only", () => {
    const result = spawnSync(
      process.execPath,
      [path.resolve("bin/georep.js"), "lookup", "--address", HONOLULU_HALE_ADDRESS, "--mock"],
      { encoding: "utf8" }
    );

    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");

    const parsed = JSON.parse(result.stdout);
    expect(parsed.schema_version).toBe("1.0");
    expect(parsed.success).toBe(true);
    expect(parsed.data.representatives).toEqual(expect.any(Array));
    expect(parsed.data.representatives[0]).toMatchObject({
      id: "fixture:honolulu-hale:0",
      source: "fixture"
    });
    expect(parsed.meta).toMatchObject({
      source: "mock",
      sources: ["mock"],
      is_mock: true,
      query: { type: "address" }
    });
    expect(parsed.meta).toEqual(
      expect.objectContaining({
        count: parsed.data.representatives.length,
        latency_ms: expect.any(Number),
        generated_at: expect.any(String)
      })
    );
  });

  it("writes partial lookup coverage JSON and exits 0 with an injected source", async () => {
    const representative: Representative = {
      id: "fixture:partial:1",
      name: "Jane Public",
      office: "State Senator",
      level: "state",
      division: "ocd-division/country:us/state:hi/sldu:13",
      party: null,
      phones: [],
      emails: [],
      urls: [],
      channels: [],
      photo_url: null,
      source: "fixture"
    };
    const stdout: string[] = [];
    const stderr: string[] = [];

    const status = await runGeorepCli(["lookup", "--address", HONOLULU_HALE_ADDRESS], {
      env: { GEOREP_MODE: "live" },
      representativeSource: sourceWith(async (): Promise<AddressLookupResult> => ({
        representatives: [representative],
        partial: true,
        coverage: {
          status: "partial",
          levels: {
            federal: "covered",
            state: "covered",
            county: "missing",
            local: "missing"
          }
        }
      })),
      stdout: { write: (text) => stdout.push(text) },
      stderr: { write: (text) => stderr.push(text) }
    });

    const parsed = JSON.parse(stdout.join(""));
    expect(status).toBe(0);
    expect(stderr.join("")).toBe("");
    expect(parsed).toMatchObject({
      schema_version: "1.0",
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
          }
        },
        error: {
          code: "partial_results",
          message: "Representative source returned partial results."
        }
      }
    });
  });

  it("uses the shared OpenStates provider in live mode with env credentials", async () => {
    const fetchMock = fetchForLiveProvider();
    vi.stubGlobal("fetch", fetchMock);
    const stdout: string[] = [];
    const stderr: string[] = [];

    const status = await runGeorepCli(["lookup", "--address", HONOLULU_HALE_ADDRESS], {
      env: { GEOREP_MODE: "live", OPENSTATES_API_KEY: "CLI-TEST-KEY-georep-2r1-4" },
      stdout: { write: (text) => stdout.push(text) },
      stderr: { write: (text) => stderr.push(text) }
    });
    const parsed = JSON.parse(stdout.join(""));

    expect(status).toBe(0);
    expect(stderr.join("")).toBe("");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1]?.headers).toEqual({ "X-API-KEY": "CLI-TEST-KEY-georep-2r1-4" });
    expect(parsed).toMatchObject({
      success: true,
      data: {
        representatives: [
          {
            id: "ocd-person/cli-test:ocd-division/country:us/state:hi/sldl:24",
            name: "CLI Test",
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

  it("returns invalid_input and exit 2 without echoing unsafe address input", () => {
    const sentinel = "CLI-SENTINEL-georep-9pz-3 <private residence>";
    const result = spawnSync(
      process.execPath,
      [path.resolve("bin/georep.js"), "lookup", "--address", sentinel, "--mock"],
      { encoding: "utf8" }
    );

    expect(result.status).toBe(2);
    expect(result.stderr).toBe("");

    const parsed = JSON.parse(result.stdout);
    const serialized = JSON.stringify(parsed);
    expect(parsed).toMatchObject({
      success: false,
      data: null,
      meta: {
        query: { type: "address" },
        error: { code: "invalid_input" }
      }
    });
    expect(serialized).not.toContain(sentinel);
    expect(serialized).not.toContain("CLI-SENTINEL-georep-9pz-3");
  });

  it("returns invalid_input and exit 2 without echoing exact coordinates", () => {
    const result = spawnSync(
      process.execPath,
      [path.resolve("bin/georep.js"), "lookup", "--lat", "91.12345", "--lon", "-157.8557", "--mock"],
      { encoding: "utf8" }
    );

    expect(result.status).toBe(2);
    expect(result.stderr).toBe("");

    const parsed = JSON.parse(result.stdout);
    const serialized = JSON.stringify(parsed);
    expect(parsed).toMatchObject({
      success: false,
      data: null,
      meta: {
        query: { type: "coordinates" },
        error: { code: "invalid_input" }
      }
    });
    expect(serialized).not.toContain("91.12345");
    expect(serialized).not.toContain("-157.8557");
  });

  it("returns invalid_input and exit 2 for partial coordinate input", () => {
    const result = spawnSync(
      process.execPath,
      [path.resolve("bin/georep.js"), "lookup", "--lat", "21.3045", "--mock"],
      { encoding: "utf8" }
    );

    expect(result.status).toBe(2);
    expect(result.stderr).toBe("");

    const parsed = JSON.parse(result.stdout);
    const serialized = JSON.stringify(parsed);
    expect(parsed).toMatchObject({
      success: false,
      data: null,
      meta: {
        query: { type: "coordinates" },
        error: { code: "invalid_input" }
      }
    });
    expect(serialized).not.toContain("21.3045");
  });

  it("returns live coordinate not_supported and exit 2 without source configuration", () => {
    const result = spawnSync(
      process.execPath,
      [path.resolve("bin/georep.js"), "lookup", "--lat", "21.3", "--lon", "-157.8"],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          GEOREP_MODE: "live"
        }
      }
    );

    expect(result.status).toBe(2);
    expect(result.stderr).toBe("");

    const parsed = JSON.parse(result.stdout);
    const serialized = JSON.stringify(parsed);
    expect(parsed).toMatchObject({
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
    expect(serialized).not.toContain("21.3");
    expect(serialized).not.toContain("-157.8");
  });

  it("returns missing_api_key and exit 3 for live lookup without OpenStates credentials", () => {
    const result = spawnSync(
      process.execPath,
      [path.resolve("bin/georep.js"), "lookup", "--address", HONOLULU_HALE_ADDRESS],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          GEOREP_MODE: "live",
          OPENSTATES_API_KEY: ""
        }
      }
    );
    const serialized = result.stdout;

    expect(result.status).toBe(3);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toMatchObject({
      success: false,
      data: null,
      meta: {
        source: "openstates",
        error: {
          code: "missing_api_key",
          message: "Live lookup requires server-side source credentials."
        }
      }
    });
    expect(serialized).not.toContain(HONOLULU_HALE_ADDRESS);
  });

  it("returns no_results and exit 1 for an unmatched mock address", () => {
    const result = spawnSync(
      process.execPath,
      [path.resolve("bin/georep.js"), "lookup", "--address", "1600 Pennsylvania Ave NW, Washington, DC 20500", "--mock"],
      { encoding: "utf8" }
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toMatchObject({
      success: false,
      data: null,
      meta: {
        error: {
          code: "no_results",
          message: "No representatives found for this address."
        }
      }
    });
  });

  it.each([
    ["missing_api_key", 3],
    ["source_timeout", 3],
    ["source_rate_limited", 3],
    ["source_unavailable", 3],
    ["source_malformed_response", 3],
    ["no_results", 1],
    ["partial_results", 0],
    ["internal_error", 4]
  ] satisfies Array<[GeoRepErrorCode, number]>)("maps %s to CLI exit %i", (code, exitCode) => {
    expect(cliExitCodeForError(code)).toBe(exitCode);
  });
});

function sourceWith(lookupByAddress: RepresentativeSource["lookupByAddress"]): RepresentativeSource {
  return {
    name: "live-test-source",
    coverage: "unknown",
    lookupByAddress
  };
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
            id: "ocd-person/cli-test",
            name: "CLI Test",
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
