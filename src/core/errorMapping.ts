import type { GeoRepErrorCode } from "./types";

export const ERROR_MESSAGES: Record<GeoRepErrorCode, string> = {
  invalid_input: "Lookup input is invalid.",
  not_supported: "Lookup path is not supported yet.",
  missing_api_key: "Live lookup requires server-side source credentials.",
  source_timeout: "Representative source timed out.",
  source_rate_limited: "Representative source is rate limited.",
  source_unavailable: "Representative source is unavailable.",
  source_malformed_response: "Representative source returned an unexpected response.",
  no_results: "No representatives found for this address.",
  partial_results: "Representative source returned partial results.",
  internal_error: "My Reps could not complete the lookup."
};

export function httpStatusForError(code: GeoRepErrorCode | undefined): number {
  switch (code) {
    case "invalid_input":
    case "not_supported":
      return 400;
    case "no_results":
      return 404;
    case "partial_results":
      return 206;
    case "missing_api_key":
    case "source_unavailable":
      return 503;
    case "source_rate_limited":
      return 429;
    case "source_timeout":
      return 504;
    case "source_malformed_response":
      return 502;
    case "internal_error":
    default:
      return 500;
  }
}

export function cliExitCodeForError(code: GeoRepErrorCode | undefined): number {
  switch (code) {
    case "partial_results":
      return 0;
    case "no_results":
      return 1;
    case "invalid_input":
    case "not_supported":
      return 2;
    case "missing_api_key":
    case "source_malformed_response":
    case "source_rate_limited":
    case "source_timeout":
    case "source_unavailable":
      return 3;
    case "internal_error":
    default:
      return 4;
  }
}
