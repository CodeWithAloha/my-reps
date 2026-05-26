import { ERROR_MESSAGES } from "./errorMapping";
import { failureEnvelope, partialEnvelope, successEnvelope } from "./envelope";
import { lookupMockRepresentatives } from "./mockSource";
import type {
  AddressLookupResult,
  GeoRepEnvelope,
  LookupCoverage,
  LookupCoverageLevel,
  LookupCoverageLevelStatus,
  LookupData,
  LookupRequest,
  RepresentativeSource,
  RepresentativeSourceCoverage,
  RuntimeMode
} from "./types";
import { validateLookupRequest } from "./validation";

type SourceFailureCode =
  | "missing_api_key"
  | "source_timeout"
  | "source_rate_limited"
  | "source_unavailable"
  | "source_malformed_response"
  | "no_results";

type LookupOptions = {
  representativeSource?: RepresentativeSource;
  env?: Record<string, string | undefined>;
};

const mockRepresentativeSource: RepresentativeSource = {
  name: "mock",
  coverage: "unknown",
  async lookupByAddress(address: string): Promise<AddressLookupResult> {
    return { representatives: lookupMockRepresentatives(address) };
  }
};

export class RepresentativeSourceError extends Error {
  readonly code: SourceFailureCode;

  constructor(code: SourceFailureCode, message: string) {
    super(message);
    this.name = "RepresentativeSourceError";
    this.code = code;
  }
}

export async function lookupRepresentatives(
  request: LookupRequest,
  options: LookupOptions = {}
): Promise<GeoRepEnvelope<LookupData>> {
  const startedAt = performance.now();
  const validation = validateLookupRequest(request);

  if (!validation.ok) {
    return failureEnvelope("invalid_input", validation.message, validation.query, startedAt);
  }

  const query = validation.query;
  const mode = selectMode(request, options.env);
  if ("lat" in validation) {
    const source = mode === "live" ? "live" : "mock";
    return failureEnvelope("not_supported", "Coordinate lookup is not supported yet.", query, startedAt, source);
  }

  const source = mode === "live" ? "live" : "mock";
  let sourceName = source;
  let sourceNames = [source];
  try {
    if (mode === "live" && !options.representativeSource) {
      return failureEnvelope(
        "source_unavailable",
        "Live representative source is not configured.",
        query,
        startedAt,
        source
      );
    }

    const representativeSource = mode === "live" ? options.representativeSource : mockRepresentativeSource;
    if (!representativeSource) {
      return failureEnvelope(
        "source_unavailable",
        "Live representative source is not configured.",
        query,
        startedAt,
        source
      );
    }

    sourceName = representativeSource.name;
    sourceNames = representativeSource.sources ?? [representativeSource.name];
    const result = normalizeAddressResult(await representativeSource.lookupByAddress(validation.address));
    const representatives = result.representatives;
    const coverage = result.coverage ?? coverageForSource(representativeSource.coverage, result.partial === true);
    if (representatives.length === 0) {
      return failureEnvelope("no_results", ERROR_MESSAGES.no_results, query, startedAt, sourceName, sourceNames);
    }

    if (result.partial) {
      return partialEnvelope({ representatives }, query, startedAt, sourceName, coverage, sourceNames);
    }

    return successEnvelope({ representatives }, query, startedAt, sourceName, coverage, sourceNames);
  } catch (error) {
    if (error instanceof RepresentativeSourceError) {
      return failureEnvelope(error.code, ERROR_MESSAGES[error.code], query, startedAt, sourceName, sourceNames);
    }

    return failureEnvelope(
      "internal_error",
      ERROR_MESSAGES.internal_error,
      query,
      startedAt,
      sourceName,
      sourceNames
    );
  }
}

function selectMode(request: LookupRequest, runtimeEnv?: Record<string, string | undefined>): RuntimeMode {
  if (request.mock) {
    return "mock";
  }

  const requestedMode = request.mode ?? envMode(runtimeEnv) ?? "auto";
  if (requestedMode === "auto") {
    return "mock";
  }

  return requestedMode;
}

function envMode(runtimeEnv?: Record<string, string | undefined>): RuntimeMode | null {
  const value = env("GEOREP_MODE", runtimeEnv);
  return value === "mock" || value === "live" || value === "auto" ? value : null;
}

function env(key: string, runtimeEnv?: Record<string, string | undefined>): string | undefined {
  if (runtimeEnv) {
    return runtimeEnv[key];
  }

  if (typeof process === "undefined") {
    return undefined;
  }

  return process.env[key];
}

function normalizeAddressResult(value: AddressLookupResult): AddressLookupResult {
  if (
    value &&
    typeof value === "object" &&
    Array.isArray(value.representatives) &&
    (value.partial === undefined || typeof value.partial === "boolean") &&
    (value.coverage === undefined || isLookupCoverage(value.coverage))
  ) {
    return value;
  }

  throw new Error("Address source returned an invalid result.");
}

const COVERAGE_LEVELS: LookupCoverageLevel[] = ["federal", "state", "county", "local"];
const COVERAGE_LEVEL_STATUSES: LookupCoverageLevelStatus[] = ["covered", "missing", "unknown"];

function coverageForSource(sourceCoverage: RepresentativeSourceCoverage, partial: boolean): LookupCoverage | undefined {
  if (sourceCoverage === "complete") {
    return {
      status: "complete",
      levels: {
        federal: "covered",
        state: "covered",
        county: "covered",
        local: "covered"
      }
    };
  }

  if (sourceCoverage === "partial") {
    return {
      status: "partial",
      levels: unknownCoverageLevels(),
      message: "Representative source reports partial coverage; specific missing levels are unknown."
    };
  }

  if (partial) {
    return {
      status: "partial",
      levels: unknownCoverageLevels(),
      message: "Representative source returned partial results; specific missing levels are unknown."
    };
  }

  return undefined;
}

function unknownCoverageLevels(): Record<LookupCoverageLevel, "unknown"> {
  return {
    federal: "unknown",
    state: "unknown",
    county: "unknown",
    local: "unknown"
  };
}

function isLookupCoverage(value: unknown): value is LookupCoverage {
  if (!value || typeof value !== "object") {
    return false;
  }

  const coverage = value as { status?: unknown; levels?: unknown; message?: unknown };
  if (
    coverage.status !== "complete" &&
    coverage.status !== "partial" &&
    coverage.status !== "unknown"
  ) {
    return false;
  }

  if (!coverage.levels || typeof coverage.levels !== "object" || Array.isArray(coverage.levels)) {
    return false;
  }

  const levels = coverage.levels as Record<string, unknown>;
  const hasOnlyKnownLevels = Object.keys(levels).every((level) =>
    COVERAGE_LEVELS.includes(level as LookupCoverageLevel)
  );
  const hasOnlyKnownStatuses = Object.values(levels).every((status) =>
    COVERAGE_LEVEL_STATUSES.includes(status as LookupCoverageLevelStatus)
  );

  return (
    hasOnlyKnownLevels &&
    hasOnlyKnownStatuses &&
    (coverage.message === undefined || typeof coverage.message === "string")
  );
}
