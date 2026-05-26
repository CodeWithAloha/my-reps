import honoluluHaleRepresentatives from "./fixtures/honolulu-hale-representatives.json";
import type { Representative } from "./types";
import { HONOLULU_HALE_ADDRESS } from "./demoAddress";

export { HONOLULU_HALE_ADDRESS };

export function lookupMockRepresentatives(address: string): Representative[] {
  if (normalizeAddress(address) !== normalizeAddress(HONOLULU_HALE_ADDRESS)) {
    return [];
  }

  return honoluluHaleRepresentatives as Representative[];
}

function normalizeAddress(address: string): string {
  return address.trim().replace(/\s+/gu, " ").toLocaleLowerCase("en-US");
}
