import type { CommandMeta, GeoRepEnvelope, GeoRepErrorCode, LookupCoverage, LookupData, Query } from "./types";
import { ERROR_MESSAGES } from "./errorMapping";

export function successEnvelope(
  data: LookupData,
  query: Query,
  startedAt: number,
  source = "mock",
  coverage?: LookupCoverage,
  sources = [source]
): GeoRepEnvelope<LookupData> {
  return {
    schema_version: "1.0",
    success: true,
    data,
    meta: {
      source,
      sources,
      is_mock: source === "mock",
      query,
      count: data.representatives.length,
      latency_ms: elapsedMs(startedAt),
      generated_at: new Date().toISOString(),
      ...(coverage ? { coverage } : {})
    }
  };
}

export function failureEnvelope(
  code: GeoRepErrorCode,
  message: string,
  query: Query,
  startedAt: number,
  source = "mock",
  sources = [source]
): GeoRepEnvelope<LookupData> {
  return {
    schema_version: "1.0",
    success: false,
    data: null,
    meta: {
      source,
      sources,
      is_mock: source === "mock",
      query,
      count: 0,
      latency_ms: elapsedMs(startedAt),
      generated_at: new Date().toISOString(),
      error: { code, message: sanitizedMessage(code, message) }
    }
  };
}

export function partialEnvelope(
  data: LookupData,
  query: Query,
  startedAt: number,
  source = "mock",
  coverage?: LookupCoverage,
  sources = [source]
): GeoRepEnvelope<LookupData> {
  return {
    schema_version: "1.0",
    success: true,
    data,
    meta: {
      source,
      sources,
      is_mock: source === "mock",
      query,
      count: data.representatives.length,
      latency_ms: elapsedMs(startedAt),
      generated_at: new Date().toISOString(),
      ...(coverage ? { coverage } : {}),
      error: { code: "partial_results", message: ERROR_MESSAGES.partial_results }
    }
  };
}

export function commandSuccessEnvelope<T>(
  command: CommandMeta["command"],
  data: T,
  startedAt: number,
  options: { count?: number; source?: string; sources?: string[]; isMock?: boolean } = {}
): GeoRepEnvelope<T, CommandMeta> {
  const source = options.source ?? "georep";

  return {
    schema_version: "1.0",
    success: true,
    data,
    meta: {
      command,
      source,
      sources: options.sources ?? [source],
      is_mock: options.isMock ?? false,
      count: options.count ?? 1,
      latency_ms: elapsedMs(startedAt),
      generated_at: new Date().toISOString()
    }
  };
}

function elapsedMs(startedAt: number): number {
  return Math.max(0, Math.round(performance.now() - startedAt));
}

function sanitizedMessage(code: GeoRepErrorCode, message: string): string {
  if (code === "invalid_input" || code === "not_supported") {
    return message;
  }

  return ERROR_MESSAGES[code];
}
