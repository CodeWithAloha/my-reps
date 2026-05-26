import type { LookupRequest, Query } from "./types";

const DECIMAL_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u;
const ASCII_CONTROLS = /[\x00-\x1F]/u;
const ANGLE_BRACKETS = /[<>]/u;

export type ValidatedLookup =
  | { ok: true; query: { type: "address" }; address: string }
  | { ok: true; query: { type: "coordinates" }; lat: number; lon: number }
  | { ok: false; query: Query; message: string };

export function validateLookupRequest(request: Pick<LookupRequest, "address" | "lat" | "lon">): ValidatedLookup {
  const hasAddress = hasOwn(request, "address");
  const hasLat = hasOwn(request, "lat");
  const hasLon = hasOwn(request, "lon");

  if (hasAddress && (hasLat || hasLon)) {
    return {
      ok: false,
      query: { type: hasLat || hasLon ? "coordinates" : "address" },
      message: "Provide either an address or coordinates, not both."
    };
  }

  if (hasLat || hasLon) {
    return validateCoordinateLookup(request.lat, request.lon, hasLat, hasLon);
  }

  return validateAddressLookup(request.address);
}

export function validateAddressLookup(address: unknown): ValidatedLookup {
  if (typeof address !== "string") {
    return { ok: false, query: { type: "address" }, message: "Address is required." };
  }

  const normalized = address.normalize("NFC");
  if (normalized.trim().length === 0) {
    return { ok: false, query: { type: "address" }, message: "Address is required." };
  }

  if ([...normalized].length > 300) {
    return { ok: false, query: { type: "address" }, message: "Address is too long." };
  }

  if (ASCII_CONTROLS.test(normalized)) {
    return { ok: false, query: { type: "address" }, message: "Address contains unsupported control characters." };
  }

  if (ANGLE_BRACKETS.test(normalized)) {
    return { ok: false, query: { type: "address" }, message: "Address contains unsupported characters." };
  }

  return { ok: true, query: { type: "address" }, address: normalized };
}

export function normalizeRenderableAddressDraft(address: string): string | null {
  const normalized = address.normalize("NFC");
  if ([...normalized].length > 300 || ASCII_CONTROLS.test(normalized) || ANGLE_BRACKETS.test(normalized)) {
    return null;
  }

  return normalized;
}

function validateCoordinateLookup(lat: unknown, lon: unknown, hasLat: boolean, hasLon: boolean): ValidatedLookup {
  const query = { type: "coordinates" as const };

  if (!hasLat || !hasLon) {
    return { ok: false, query, message: "Latitude and longitude are required together." };
  }

  const parsedLat = parseDecimalNumber(lat);
  const parsedLon = parseDecimalNumber(lon);

  if (parsedLat === null || parsedLon === null) {
    return { ok: false, query, message: "Latitude and longitude must be finite decimal numbers." };
  }

  if (parsedLat < -90 || parsedLat > 90) {
    return { ok: false, query, message: "Latitude is out of range." };
  }

  if (parsedLon < -180 || parsedLon > 180) {
    return { ok: false, query, message: "Longitude is out of range." };
  }

  return { ok: true, query, lat: parsedLat, lon: parsedLon };
}

function parseDecimalNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  if (!DECIMAL_NUMBER.test(trimmed)) {
    return null;
  }

  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function hasOwn<T extends object>(value: T, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}
