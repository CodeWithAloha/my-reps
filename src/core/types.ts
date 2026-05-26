export type RuntimeMode = "mock" | "live" | "auto";
export type Query = { type: "address" } | { type: "coordinates" };
export type RepresentativeLevel = "federal" | "state" | "county" | "local" | "regional" | "unknown";

export type Channel = {
  type: string;
  id: string;
};

export type Representative = {
  id: string;
  name: string;
  office: string;
  level: RepresentativeLevel;
  division: string;
  party: string | null;
  phones: string[];
  emails: string[];
  urls: string[];
  channels: Channel[];
  photo_url: string | null;
  source: string;
};

export type GeoRepErrorCode =
  | "invalid_input"
  | "not_supported"
  | "missing_api_key"
  | "source_timeout"
  | "source_rate_limited"
  | "source_unavailable"
  | "source_malformed_response"
  | "no_results"
  | "partial_results"
  | "internal_error";

export type LookupCoverageStatus = "complete" | "partial" | "unknown";
export type LookupCoverageLevel = "federal" | "state" | "county" | "local";
export type LookupCoverageLevelStatus = "covered" | "missing" | "unknown";

export type LookupCoverage = {
  status: LookupCoverageStatus;
  levels: Partial<Record<LookupCoverageLevel, LookupCoverageLevelStatus>>;
  message?: string;
};

export type GeoRepBaseMeta = {
  source: string;
  sources: string[];
  is_mock: boolean;
  count: number;
  latency_ms: number;
  generated_at: string;
  coverage?: LookupCoverage;
  error?: {
    code: GeoRepErrorCode;
    message: string;
  };
};

export type LookupMeta = GeoRepBaseMeta & {
  query: Query;
};

export type CommandMeta = GeoRepBaseMeta & {
  command: "schema" | "source-status";
};

export type GeoRepEnvelope<T, Meta extends GeoRepBaseMeta = LookupMeta> = {
  schema_version: "1.0";
  success: boolean;
  data: T | null;
  meta: Meta;
};

export type LookupData = {
  representatives: Representative[];
};

export type AddressLookupResult = {
  representatives: Representative[];
  partial?: boolean;
  coverage?: LookupCoverage;
};

export type RepresentativeSourceCoverage = "partial" | "complete" | "unknown";

export type RepresentativeSource = {
  name: string;
  sources?: string[];
  coverage: RepresentativeSourceCoverage;
  lookupByAddress(address: string): Promise<AddressLookupResult>;
};

export type LookupRequest = {
  address?: unknown;
  lat?: unknown;
  lon?: unknown;
  mock?: boolean;
  mode?: RuntimeMode;
};
