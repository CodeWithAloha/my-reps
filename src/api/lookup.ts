import { lookupRepresentatives } from "../core/lookup";
import { httpStatusForError } from "../core/errorMapping";
import { createOpenStatesSourceFromEnv } from "../core/openStatesSource";
import type { LookupRequest } from "../core/types";

type LookupRequestOptions = {
  env?: Record<string, string | undefined>;
};

export async function handleLookupRequest(request: Request, options: LookupRequestOptions = {}): Promise<Response> {
  if (request.method === "OPTIONS") {
    return empty(request, 204);
  }

  if (request.method !== "POST") {
    return json(request, { error: "Method not allowed." }, 405);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const payload = isRecord(body) ? body : {};
  const mode = payload.mode;
  const lookupRequest: LookupRequest = {
    mock: payload.mock === true || mode === "mock",
    mode: mode === "mock" || mode === "live" || mode === "auto" ? mode : undefined
  };

  copyIfPresent(payload, lookupRequest, "address");
  copyIfPresent(payload, lookupRequest, "lat");
  copyIfPresent(payload, lookupRequest, "lon");

  const envelope = await lookupRepresentatives(lookupRequest, {
    env: options.env,
    representativeSource: createOpenStatesSourceFromEnv(options.env ?? processEnv())
  });

  return json(request, envelope, statusForEnvelope(envelope));
}

function processEnv(): Record<string, string | undefined> | undefined {
  if (typeof process === "undefined") {
    return undefined;
  }

  return process.env;
}

export function statusForEnvelope(envelope: Awaited<ReturnType<typeof lookupRepresentatives>>): number {
  if (envelope.meta.error?.code) {
    return httpStatusForError(envelope.meta.error.code);
  }

  if (envelope.success) {
    return 200;
  }

  return 500;
}

function empty(request: Request, status: number): Response {
  return new Response(null, {
    status,
    headers: responseHeaders(request)
  });
}

function json(request: Request, value: unknown, status: number): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: responseHeaders(request, {
      "content-type": "application/json; charset=utf-8",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
    })
  });
}

function responseHeaders(request: Request, extra: Record<string, string> = {}): Headers {
  const headers = new Headers({
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "permissions-policy": "geolocation=()",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "600",
    vary: "Origin",
    ...extra
  });
  const origin = request.headers.get("origin");
  if (origin && origin === new URL(request.url).origin) {
    headers.set("access-control-allow-origin", origin);
  }
  return headers;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function copyIfPresent(source: Record<string, unknown>, target: LookupRequest, key: "address" | "lat" | "lon"): void {
  if (Object.prototype.hasOwnProperty.call(source, key)) {
    target[key] = source[key];
  }
}
