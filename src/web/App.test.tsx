import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { lookupRepresentatives } from "../core/lookup";
import { HONOLULU_HALE_ADDRESS } from "../core/mockSource";
import type { GeoRepEnvelope, LookupData, Representative } from "../core/types";
import { App } from "./App";

describe("App", () => {
  it("submits the prefilled fixture address and renders representative cards", async () => {
    const envelope = await lookupRepresentatives({ address: HONOLULU_HALE_ADDRESS, mock: true });
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return new Response(JSON.stringify(envelope), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    expect((screen.getByLabelText("Address") as HTMLInputElement).value).toBe(HONOLULU_HALE_ADDRESS);
    fireEvent.click(screen.getByRole("button", { name: "Lookup" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/lookup",
        expect.objectContaining({
          method: "POST"
        })
      );
    });
    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(requestInit.body as string)).toEqual({ address: HONOLULU_HALE_ADDRESS });

    const representatives = envelope.data?.representatives ?? [];
    const president = representatives.find(
      (representative) => representative.office === "President of the United States"
    );

    expect(president).toBeDefined();
    expect(await screen.findByText("President of the United States")).toBeTruthy();
    expect(screen.getByText("Mock data")).toBeTruthy();
    expect(screen.getByRole("heading", { name: president!.name })).toBeTruthy();
    expect(screen.getAllByText("Example Party").length).toBeGreaterThan(0);
    expect(screen.getAllByText("fixture").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "example.invalid" })[0].getAttribute("href")).toBe(
      "https://example.invalid/federal/president"
    );
  });

  it("renders a generic validation error without submitting or echoing unsafe input", async () => {
    const fetchMock = vi.fn();
    const sentinel = "UI-SENTINEL-georep-9pz-3 <private residence>";
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: sentinel } });
    fireEvent.click(screen.getByRole("button", { name: "Lookup" }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect((await screen.findByRole("alert")).textContent).toBe("Enter a valid address.");
    expect((screen.getByLabelText("Address") as HTMLInputElement).value).toBe("");
    expect(document.body.textContent).not.toContain(sentinel);
    expect(document.body.innerHTML).not.toContain("UI-SENTINEL-georep-9pz-3");
    expect(document.body.textContent).not.toContain("UI-SENTINEL-georep-9pz-3");
  });

  it("does not expose geolocation or coordinate lookup UI", () => {
    render(<App />);

    expect(screen.queryByRole("button", { name: /location/i })).toBeNull();
    expect(screen.queryByLabelText(/lat/i)).toBeNull();
    expect(screen.queryByLabelText(/lon/i)).toBeNull();
    expect(document.body.textContent).not.toMatch(/reverse geocod|coordinate|latitude|longitude|exact location/i);
  });

  it("clears the address input from the inline clear button", () => {
    render(<App />);

    const addressInput = screen.getByLabelText("Address") as HTMLInputElement;
    expect(addressInput.value).toBe(HONOLULU_HALE_ADDRESS);

    fireEvent.click(screen.getByRole("button", { name: "Clear address" }));

    expect(addressInput.value).toBe("");
    expect(document.activeElement).toBe(addressInput);
    expect(screen.queryByRole("button", { name: "Clear address" })).toBeNull();
  });

  it("renders a distinct no-results state from sanitized envelope data", async () => {
    stubFetch(envelopeFor("no_results"));

    render(<App />);
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: HONOLULU_HALE_ADDRESS } });
    fireEvent.click(screen.getByRole("button", { name: "Lookup" }));

    expect((await screen.findByRole("status")).textContent).toBe("No representatives found for this address.");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.body.textContent).not.toContain(HONOLULU_HALE_ADDRESS);
  });

  it("renders partial coverage with named missing levels and representative cards", async () => {
    stubFetch(envelopeFor("partial_results"));

    render(<App />);
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: HONOLULU_HALE_ADDRESS } });
    fireEvent.click(screen.getByRole("button", { name: "Lookup" }));

    expect((await screen.findByRole("status")).textContent).toBe(
      "Partial coverage: missing county and local offices."
    );
    expect(screen.getByRole("heading", { name: "Jane Public" })).toBeTruthy();
    expect(screen.getByText("Source: live")).toBeTruthy();
  });

  it("renders source failures as alerts without raw upstream bodies", async () => {
    stubFetch(envelopeFor("source_unavailable", "RAW-UPSTREAM-BODY-georep-9pz-7"));

    render(<App />);
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: HONOLULU_HALE_ADDRESS } });
    fireEvent.click(screen.getByRole("button", { name: "Lookup" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Representative source is unavailable.");
    expect(document.body.textContent).not.toContain("RAW-UPSTREAM-BODY-georep-9pz-7");
  });

  it("renders API transport failures as a generic alert", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("RAW-FETCH-FAILURE-georep-9pz-7");
      })
    );

    render(<App />);
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: HONOLULU_HALE_ADDRESS } });
    fireEvent.click(screen.getByRole("button", { name: "Lookup" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Lookup failed.");
    expect(document.body.textContent).not.toContain("RAW-FETCH-FAILURE-georep-9pz-7");
  });
});

function stubFetch(envelope: GeoRepEnvelope<LookupData>): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(envelope), { status: envelope.success ? 200 : 500 }))
  );
}

function envelopeFor(code: NonNullable<GeoRepEnvelope<LookupData>["meta"]["error"]>["code"], rawMessage = "") {
  const representative: Representative = {
    id: "fixture:partial:1",
    name: "Jane Public",
    office: "Mayor",
    level: "local",
    division: "ocd-division/country:us/state:hi/place:honolulu",
    party: null,
    phones: [],
    emails: [],
    urls: [],
    channels: [],
    photo_url: null,
    source: "fixture"
  };
  const partial = code === "partial_results";

  return {
    schema_version: "1.0" as const,
    success: partial,
    data: partial ? { representatives: [representative] } : null,
    meta: {
      source: "live",
      sources: ["live"],
      is_mock: false,
      query: { type: "address" as const },
      count: partial ? 1 : 0,
      latency_ms: 0,
      generated_at: "2026-05-23T00:00:00.000Z",
      coverage: partial
        ? {
            status: "partial",
            levels: {
              federal: "covered",
              state: "covered",
              county: "missing",
              local: "missing"
            }
          }
        : undefined,
      error: {
        code,
        message:
          code === "source_unavailable"
            ? "Representative source is unavailable."
            : code === "no_results"
              ? `No representatives found for this address. ${rawMessage}`.trim()
              : "Representative source returned partial results."
      }
    }
  } satisfies GeoRepEnvelope<LookupData>;
}
