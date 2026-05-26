import { RepresentativeSourceError } from "./lookup";
import type { AddressLookupResult, LookupCoverage, Representative, RepresentativeSource } from "./types";

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

type OpenStatesSourceOptions = {
  apiKey?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
};

type CensusAddressMatch = {
  coordinates?: {
    x?: unknown;
    y?: unknown;
  };
  geographies?: unknown;
};

type OpenStatesPerson = {
  id?: unknown;
  name?: unknown;
  party?: unknown;
  current_role?: {
    title?: unknown;
    org_classification?: unknown;
    district?: unknown;
    division_id?: unknown;
  };
  jurisdiction?: {
    id?: unknown;
  };
  image?: unknown;
  email?: unknown;
  openstates_url?: unknown;
  links?: Array<{ url?: unknown }> | unknown;
  offices?: Array<{ voice?: unknown }> | unknown;
};

const CENSUS_GEOCODER_URL = "https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress";
const OPENSTATES_GEO_URL = "https://v3.openstates.org/people.geo";
const DEFAULT_TIMEOUT_MS = 8000;
const OPENSTATES_SOURCES = ["census_geocoder", "openstates"];

export const OPENSTATES_PARTIAL_COVERAGE: LookupCoverage = {
  status: "partial",
  levels: {
    federal: "missing",
    state: "covered",
    county: "missing",
    local: "missing"
  },
  message: "Live lookup currently covers state legislators only."
};

export function createOpenStatesSource(options: OpenStatesSourceOptions = {}): RepresentativeSource {
  return {
    name: "openstates",
    sources: OPENSTATES_SOURCES,
    coverage: "partial",
    async lookupByAddress(address: string): Promise<AddressLookupResult> {
      const apiKey = options.apiKey?.trim();
      if (!apiKey) {
        throw new RepresentativeSourceError("missing_api_key", "OpenStates API key is not configured.");
      }

      const fetchImpl = options.fetchImpl ?? globalThis.fetch?.bind(globalThis);
      if (!fetchImpl) {
        throw new RepresentativeSourceError("source_unavailable", "Fetch is not available in this runtime.");
      }

      const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const point = await geocodeAddress(address, fetchImpl, timeoutMs);
      const representatives = await lookupOpenStatesPeople(point, apiKey, fetchImpl, timeoutMs);

      return {
        representatives,
        coverage: OPENSTATES_PARTIAL_COVERAGE
      };
    }
  };
}

export function createOpenStatesSourceFromEnv(
  env: Record<string, string | undefined> | undefined,
  options: Omit<OpenStatesSourceOptions, "apiKey"> = {}
): RepresentativeSource {
  return createOpenStatesSource({
    ...options,
    apiKey: env?.OPENSTATES_API_KEY
  });
}

async function geocodeAddress(
  address: string,
  fetchImpl: FetchLike,
  timeoutMs: number
): Promise<{ lat: number; lng: number }> {
  const url = new URL(CENSUS_GEOCODER_URL);
  url.searchParams.set("address", address);
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("vintage", "Current_Current");
  url.searchParams.set("format", "json");

  const payload = await fetchJson(url, fetchImpl, timeoutMs);
  const matches = readCensusMatches(payload);
  if (matches.length === 0) {
    return noResults();
  }

  const coordinates = matches[0]?.coordinates;
  const lng = readFiniteNumber(coordinates?.x);
  const lat = readFiniteNumber(coordinates?.y);
  if (lat === null || lng === null) {
    throw new RepresentativeSourceError("source_malformed_response", "Census Geocoder match has invalid coordinates.");
  }

  return { lat, lng };
}

async function lookupOpenStatesPeople(
  point: { lat: number; lng: number },
  apiKey: string,
  fetchImpl: FetchLike,
  timeoutMs: number
): Promise<Representative[]> {
  const url = new URL(OPENSTATES_GEO_URL);
  url.searchParams.set("lat", String(point.lat));
  url.searchParams.set("lng", String(point.lng));
  url.searchParams.append("include", "links");
  url.searchParams.append("include", "offices");

  const payload = await fetchJson(url, fetchImpl, timeoutMs, {
    headers: {
      "X-API-KEY": apiKey
    }
  });
  const people = readOpenStatesPeople(payload);

  return people.flatMap((person) => canonicalRepresentativesFor(person));
}

async function fetchJson(
  url: URL,
  fetchImpl: FetchLike,
  timeoutMs: number,
  init: RequestInit = {}
): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      ...init,
      signal: controller.signal
    });

    if (response.status === 429) {
      throw new RepresentativeSourceError("source_rate_limited", "Upstream source is rate limited.");
    }

    if (!response.ok) {
      throw new RepresentativeSourceError("source_unavailable", "Upstream source returned a service failure.");
    }

    try {
      return await response.json();
    } catch {
      throw new RepresentativeSourceError("source_malformed_response", "Upstream source returned invalid JSON.");
    }
  } catch (error) {
    if (error instanceof RepresentativeSourceError) {
      throw error;
    }

    if (isAbortError(error)) {
      throw new RepresentativeSourceError("source_timeout", "Upstream source timed out.");
    }

    throw new RepresentativeSourceError("source_unavailable", "Upstream source request failed.");
  } finally {
    clearTimeout(timeout);
  }
}

function readCensusMatches(payload: unknown): CensusAddressMatch[] {
  if (!isRecord(payload) || !isRecord(payload.result) || !Array.isArray(payload.result.addressMatches)) {
    throw new RepresentativeSourceError("source_malformed_response", "Census Geocoder response shape is invalid.");
  }

  return payload.result.addressMatches as CensusAddressMatch[];
}

function readOpenStatesPeople(payload: unknown): OpenStatesPerson[] {
  if (!isRecord(payload) || !Array.isArray(payload.results)) {
    throw new RepresentativeSourceError("source_malformed_response", "OpenStates response shape is invalid.");
  }

  return payload.results as OpenStatesPerson[];
}

function canonicalRepresentativesFor(person: OpenStatesPerson): Representative[] {
  const id = readNonEmptyString(person.id);
  const name = readNonEmptyString(person.name);
  if (!id || !name) {
    throw new RepresentativeSourceError("source_malformed_response", "OpenStates person is missing required fields.");
  }

  const role = person.current_role;
  if (!role || !isStateLegislativeRole(role)) {
    return [];
  }

  const division = readNonEmptyString(role.division_id) ?? fallbackDivision(role, person);
  const office = readNonEmptyString(role.title) ?? fallbackOffice(role);
  const stableRoleId = division.replace(/[^a-zA-Z0-9:./_-]+/gu, "-");

  return [
    {
      id: `${id}:${stableRoleId}`,
      name,
      office,
      level: "state",
      division,
      party: readNonEmptyString(person.party),
      phones: uniqueStrings(readOfficePhones(person.offices)),
      emails: uniqueStrings(readEmail(person.email)),
      urls: uniqueStrings(readUrls(person)),
      channels: [],
      photo_url: validHttpUrl(person.image),
      source: "openstates"
    }
  ];
}

function isStateLegislativeRole(role: NonNullable<OpenStatesPerson["current_role"]>): boolean {
  const classification = readNonEmptyString(role.org_classification);
  return classification === "upper" || classification === "lower";
}

function fallbackDivision(role: NonNullable<OpenStatesPerson["current_role"]>, person: OpenStatesPerson): string {
  const state = stateFromJurisdiction(person.jurisdiction?.id) ?? "unknown";
  const district = readNonEmptyString(role.district) ?? "unknown";
  const classification = readNonEmptyString(role.org_classification);
  const chamber = classification === "upper" ? "sldu" : "sldl";

  return `ocd-division/country:us/state:${state}/${chamber}:${encodeDivisionPart(district)}`;
}

function fallbackOffice(role: NonNullable<OpenStatesPerson["current_role"]>): string {
  const classification = readNonEmptyString(role.org_classification);
  return classification === "upper" ? "State Senator" : "State Representative";
}

function stateFromJurisdiction(value: unknown): string | null {
  const jurisdiction = readNonEmptyString(value);
  const match = jurisdiction?.match(/\/state:([a-z]{2})\//u);
  return match?.[1] ?? null;
}

function encodeDivisionPart(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9_-]+/gu, "-").replace(/^-+|-+$/gu, "") || "unknown";
}

function readOfficePhones(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((office) => {
    if (!isRecord(office)) {
      return [];
    }

    const phone = readNonEmptyString(office.voice);
    return phone ? [phone] : [];
  });
}

function readEmail(value: unknown): string[] {
  const email = readNonEmptyString(value);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) {
    return [];
  }

  return [email];
}

function readUrls(person: OpenStatesPerson): string[] {
  const urls = [validHttpUrl(person.openstates_url)];

  if (Array.isArray(person.links)) {
    for (const link of person.links) {
      if (isRecord(link)) {
        urls.push(validHttpUrl(link.url));
      }
    }
  }

  return urls.filter((url): url is string => url !== null);
}

function validHttpUrl(value: unknown): string | null {
  const raw = readNonEmptyString(value);
  if (!raw) {
    return null;
  }

  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function readFiniteNumber(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") {
    return null;
  }

  const stringValue = String(value).trim();
  return stringValue.length > 0 ? stringValue : null;
}

function uniqueStrings(values: readonly string[]): string[] {
  return Array.from(new Set(values));
}

function noResults(): never {
  throw new RepresentativeSourceError("no_results", "No geocoder matches.");
}

function isAbortError(error: unknown): boolean {
  return isRecord(error) && error.name === "AbortError";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
