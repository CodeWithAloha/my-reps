import { commandSuccessEnvelope } from "./envelope";
import type { CommandMeta, GeoRepEnvelope, RuntimeMode } from "./types";

export type SourceStatusData = {
  schema_version: "1.0";
  sources: SourceStatusEntry[];
};

export type SourceStatusEntry = {
  name: "mock" | "live";
  mode: RuntimeMode;
  configured: boolean;
  available: boolean;
};

type SourceStatusOptions = {
  env?: Record<string, string | undefined>;
  envFileText?: string | null;
};

export function getSourceStatusEnvelope(
  options: SourceStatusOptions = {}
): GeoRepEnvelope<SourceStatusData, CommandMeta> {
  const startedAt = performance.now();
  const data = buildSourceStatusData(options);
  return commandSuccessEnvelope("source-status", data, startedAt, {
    count: data.sources.length,
    source: "georep",
    sources: data.sources.map((source) => source.name),
    isMock: false
  });
}

export function buildSourceStatusData(options: SourceStatusOptions = {}): SourceStatusData {
  const mode = readMode(options);
  const openStatesKey = readConfigValue("OPENSTATES_API_KEY", options);
  const liveConfigured = typeof openStatesKey === "string" && openStatesKey.trim().length > 0;

  return {
    schema_version: "1.0",
    sources: [
      {
        name: "mock",
        mode,
        configured: true,
        available: true
      },
      {
        name: "live",
        mode,
        configured: liveConfigured,
        available: false
      }
    ]
  };
}

export function renderSourceStatusMarkdown(data: SourceStatusData): string {
  const rows = data.sources.map(
    (source) =>
      `| ${source.name} | ${source.mode} | ${source.configured ? "yes" : "no"} | ${source.available ? "yes" : "no"} |`
  );

  return [
    `# My Reps Source Status ${data.schema_version}`,
    "",
    "| Source | Mode | Configured | Available |",
    "| --- | --- | --- | --- |",
    ...rows,
    ""
  ].join("\n");
}

function readMode(options: SourceStatusOptions): RuntimeMode {
  const mode = readConfigValue("GEOREP_MODE", options);
  return mode === "mock" || mode === "live" || mode === "auto" ? mode : "auto";
}

function readConfigValue(key: string, options: SourceStatusOptions): string | undefined {
  const envValue = (options.env ?? runtimeEnv())?.[key];
  if (typeof envValue === "string" && envValue.length > 0) {
    return envValue;
  }

  return readDotEnvValue(key, options.envFileText);
}

function runtimeEnv(): Record<string, string | undefined> | undefined {
  if (typeof process === "undefined") {
    return undefined;
  }

  return process.env;
}

function readDotEnvValue(key: string, envFileText: string | null | undefined): string | undefined {
  if (!envFileText) {
    return undefined;
  }

  for (const rawLine of envFileText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const equalsIndex = line.indexOf("=");
    if (equalsIndex <= 0) {
      continue;
    }

    if (line.slice(0, equalsIndex).trim() !== key) {
      continue;
    }

    return stripQuotes(line.slice(equalsIndex + 1).trim());
  }

  return undefined;
}

function stripQuotes(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }

  return value;
}
