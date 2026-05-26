import { commandSuccessEnvelope } from "./envelope";
import { ERROR_MESSAGES } from "./errorMapping";
import type {
  CommandMeta,
  GeoRepEnvelope,
  GeoRepErrorCode,
  LookupCoverageLevel,
  LookupCoverageLevelStatus,
  LookupCoverageStatus,
  RepresentativeLevel
} from "./types";

export type GeoRepSchemaData = {
  schema_version: "1.0";
  envelope_schema: {
    schema_version: "1.0";
    required_top_level_fields: ["schema_version", "success", "data", "meta"];
    meta_required_fields: ["source", "sources", "is_mock", "count", "latency_ms", "generated_at"];
    meta_optional_fields: ["query", "command", "coverage", "error"];
    coverage_schema: {
      status: LookupCoverageStatus[];
      levels: LookupCoverageLevel[];
      level_values: LookupCoverageLevelStatus[];
      message: string;
    };
  };
  representative_schema: {
    required_fields: Array<keyof RepresentativeSchemaFields>;
    fields: RepresentativeSchemaFields;
  };
  error_code_enum: GeoRepErrorCode[];
  errors: Array<{ code: GeoRepErrorCode; message: string }>;
  cli_commands: CliCommandSchema[];
};

type RepresentativeSchemaFields = {
  id: string;
  name: string;
  office: string;
  level: RepresentativeLevel[];
  division: string;
  party: string;
  phones: string;
  emails: string;
  urls: string;
  channels: string;
  photo_url: string;
  source: string;
};

type CliCommandSchema = {
  name: "lookup" | "schema" | "source-status";
  usage: string;
  description: string;
  options: Array<{ name: string; description: string }>;
  output: string;
};

export const GEOREP_ERROR_CODES: GeoRepErrorCode[] = [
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
];

const REPRESENTATIVE_LEVELS: RepresentativeLevel[] = [
  "federal",
  "state",
  "county",
  "local",
  "regional",
  "unknown"
];

export function getSchemaEnvelope(): GeoRepEnvelope<GeoRepSchemaData, CommandMeta> {
  const startedAt = performance.now();
  const data = buildSchemaData();
  return commandSuccessEnvelope("schema", data, startedAt, {
    count: data.cli_commands.length
  });
}

export function buildSchemaData(): GeoRepSchemaData {
  const representativeFields: RepresentativeSchemaFields = {
    id: "stable string id scoped to source payload position",
    name: "display name string",
    office: "office title string",
    level: REPRESENTATIVE_LEVELS,
    division: "Open Civic Data division id string",
    party: "string or null",
    phones: "array of phone strings",
    emails: "array of email strings",
    urls: "array of https/http URL strings",
    channels: "array of social/contact channel objects with type and id strings",
    photo_url: "https/http URL string or null",
    source: "source name string"
  };

  return {
    schema_version: "1.0",
    envelope_schema: {
      schema_version: "1.0",
      required_top_level_fields: ["schema_version", "success", "data", "meta"],
      meta_required_fields: ["source", "sources", "is_mock", "count", "latency_ms", "generated_at"],
      meta_optional_fields: ["query", "command", "coverage", "error"],
      coverage_schema: {
        status: ["complete", "partial", "unknown"],
        levels: ["federal", "state", "county", "local"],
        level_values: ["covered", "missing", "unknown"],
        message: "optional provider-neutral human-readable coverage note"
      }
    },
    representative_schema: {
      required_fields: Object.keys(representativeFields) as Array<keyof RepresentativeSchemaFields>,
      fields: representativeFields
    },
    error_code_enum: GEOREP_ERROR_CODES,
    errors: GEOREP_ERROR_CODES.map((code) => ({ code, message: ERROR_MESSAGES[code] })),
    cli_commands: [
      {
        name: "lookup",
        usage: "georep lookup --address <address> [--mock]",
        description: "Returns representatives for an address.",
        options: [
          { name: "--address <address>", description: "Address lookup input. Not echoed in envelopes." },
          { name: "--lat <lat> --lon <lon>", description: "Coordinate input. Currently returns not_supported." },
          { name: "--mock", description: "Use fixture-backed mock data." }
        ],
        output: "My Reps envelope with lookup data or sanitized error metadata."
      },
      {
        name: "schema",
        usage: "georep schema [--pretty]",
        description: "Returns machine-readable My Reps schema metadata.",
        options: [{ name: "--pretty", description: "Render Markdown instead of JSON." }],
        output: "My Reps envelope with schema data by default; Markdown with --pretty."
      },
      {
        name: "source-status",
        usage: "georep source-status [--pretty]",
        description: "Returns source configuration and availability summary without secrets or resident inputs.",
        options: [{ name: "--pretty", description: "Render Markdown instead of JSON." }],
        output: "My Reps envelope with source status data by default; Markdown with --pretty."
      }
    ]
  };
}

export function renderSchemaMarkdown(data: GeoRepSchemaData): string {
  const commandRows = data.cli_commands.map((command) => `| ${command.name} | ${command.usage} | ${command.output} |`);
  const errorRows = data.errors.map((error) => `| ${error.code} | ${error.message} |`);

  return [
    `# My Reps Schema ${data.schema_version}`,
    "",
    "## Envelope",
    "",
    `Top-level fields: ${data.envelope_schema.required_top_level_fields.join(", ")}`,
    `Required meta fields: ${data.envelope_schema.meta_required_fields.join(", ")}`,
    `Optional meta fields: ${data.envelope_schema.meta_optional_fields.join(", ")}`,
    "",
    "### Coverage Metadata",
    "",
    "`meta.coverage` is optional. When present, it has `status` (`complete`, `partial`, or `unknown`), `levels` for `federal`, `state`, `county`, and `local` coverage using `covered`, `missing`, or `unknown`, and an optional provider-neutral `message`.",
    "",
    "## Representatives",
    "",
    `Required fields: ${data.representative_schema.required_fields.join(", ")}`,
    `Levels: ${REPRESENTATIVE_LEVELS.join(", ")}`,
    "",
    "## Error Codes",
    "",
    "| Code | Message |",
    "| --- | --- |",
    ...errorRows,
    "",
    "## CLI Commands",
    "",
    "| Command | Usage | Output |",
    "| --- | --- | --- |",
    ...commandRows,
    ""
  ].join("\n");
}
