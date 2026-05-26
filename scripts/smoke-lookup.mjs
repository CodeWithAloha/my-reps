#!/usr/bin/env node

import { pathToFileURL } from "node:url";

const LIVE_SOURCE = "openstates";
const LIVE_SOURCES = ["census_geocoder", "openstates"];
const COVERAGE_STATUSES = new Set(["complete", "partial", "unknown"]);
const DEFAULT_ATTEMPTS = 12;
const DEFAULT_RETRY_DELAY_MS = 5000;

export function collectLookupSmokeFailures({ payload, responseOk, responseStatus, expectMock }) {
  const representatives = payload?.data?.representatives;
  const failures = [];

  if (!responseOk) {
    failures.push(`expected HTTP 2xx, got ${responseStatus}`);
  }
  if (payload?.schema_version !== "1.0") {
    failures.push(`expected schema_version "1.0", got ${JSON.stringify(payload?.schema_version)}`);
  }
  if (payload?.success !== true) {
    failures.push(`expected success true, got ${JSON.stringify(payload?.success)}`);
  }
  if (payload?.meta?.is_mock !== expectMock) {
    failures.push(`expected meta.is_mock ${expectMock}, got ${JSON.stringify(payload?.meta?.is_mock)}`);
  }
  if (!Array.isArray(representatives) || representatives.length === 0) {
    failures.push("expected a non-empty data.representatives array");
  }

  if (!expectMock) {
    collectLiveMetadataFailures(payload, failures);
  }

  return failures;
}

async function main() {
  const baseUrl = process.argv[2];
  const expectMock = process.env.EXPECT_MOCK === "false" ? false : true;
  const attempts = readPositiveInteger(process.env.SMOKE_ATTEMPTS, DEFAULT_ATTEMPTS);
  const retryDelayMs = readPositiveInteger(process.env.SMOKE_RETRY_DELAY_MS, DEFAULT_RETRY_DELAY_MS);

  if (!baseUrl) {
    console.error("Usage: npm run smoke:lookup -- <base-url>");
    process.exit(2);
  }

  const url = new URL("/api/lookup", baseUrl);
  let result;
  try {
    result = await fetchLookupJsonWithRetry(url, {
      attempts,
      retryDelayMs,
      request: {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address: "530 S King St, Honolulu, HI 96813" })
      }
    });
  } catch (error) {
    console.error(`Smoke check failed: ${error.message}`);
    process.exit(1);
  }

  const failures = collectLookupSmokeFailures({
    payload: result.payload,
    responseOk: result.response.ok,
    responseStatus: result.response.status,
    expectMock
  });

  if (failures.length > 0) {
    console.error("Smoke check failed:");
    for (const failure of failures) {
      console.error(`- ${failure}`);
    }
    if (result.payload?.meta?.error?.code) {
      console.error(`- error code: ${result.payload.meta.error.code}`);
    }
    process.exit(1);
  }

  const representatives = result.payload.data.representatives;
  console.log(
    `Smoke check passed: ${representatives.length} ${expectMock ? "mock" : "live"} representatives from ${result.payload.meta.source} at ${url.toString()}`
  );
}

export async function fetchLookupJsonWithRetry(
  url,
  { attempts = DEFAULT_ATTEMPTS, retryDelayMs = DEFAULT_RETRY_DELAY_MS, request, fetchImpl = fetch, sleep = delay } = {}
) {
  let lastError;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, request);
      try {
        return { response, payload: await response.json() };
      } catch (error) {
        lastError = new Error(`response was not JSON (${safeErrorMessage(error)})`);
      }
    } catch (error) {
      lastError = new Error(`request failed (${safeErrorMessage(error)})`);
    }

    if (attempt < attempts) {
      await sleep(retryDelayMs);
    }
  }

  throw new Error(`${lastError?.message ?? "request failed"} after ${attempts} attempts`);
}

function collectLiveMetadataFailures(payload, failures) {
  const meta = payload?.meta;
  const sources = meta?.sources;
  const coverage = meta?.coverage;

  if (meta?.source !== LIVE_SOURCE) {
    failures.push(`expected live meta.source "${LIVE_SOURCE}"`);
  }

  if (!Array.isArray(sources)) {
    failures.push("expected live meta.sources array");
  } else {
    for (const source of LIVE_SOURCES) {
      if (!sources.includes(source)) {
        failures.push(`expected live meta.sources to include "${source}"`);
      }
    }
  }

  if (!coverage || typeof coverage !== "object" || Array.isArray(coverage)) {
    failures.push("expected live meta.coverage object");
    return;
  }

  if (!COVERAGE_STATUSES.has(coverage.status)) {
    failures.push("expected live meta.coverage.status to be present");
  }

  if (coverage.levels?.state !== "covered") {
    failures.push('expected live meta.coverage.levels.state "covered"');
  }

  if (coverage.levels?.county !== "missing") {
    failures.push('expected live meta.coverage.levels.county "missing"');
  }

  if (coverage.levels?.local !== "missing") {
    failures.push('expected live meta.coverage.levels.local "missing"');
  }
}

function readPositiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function safeErrorMessage(error) {
  if (!error || typeof error !== "object") {
    return "unknown error";
  }

  const message = typeof error.message === "string" && error.message.length > 0 ? error.message : "unknown error";
  const cause = error.cause;
  if (cause && typeof cause === "object" && typeof cause.code === "string") {
    return `${message}; cause code ${cause.code}`;
  }

  return message;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
