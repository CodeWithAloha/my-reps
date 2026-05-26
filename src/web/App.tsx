import { FormEvent, useRef, useState } from "react";
import type { GeoRepEnvelope, LookupCoverage, LookupData, Representative } from "../core/types";
import { HONOLULU_HALE_ADDRESS } from "../core/demoAddress";
import { normalizeRenderableAddressDraft, validateLookupRequest } from "../core/validation";

const STRINGS = {
  title: "My Reps",
  subtitle: "Look up elected representatives for a U.S. address.",
  label: "Address",
  placeholder: HONOLULU_HALE_ADDRESS,
  button: "Lookup",
  clear: "Clear address",
  loading: "Looking up representatives...",
  mock: "Mock data",
  liveSource: "Source",
  source: "Source",
  party: "Party",
  division: "Division",
  phone: "Phone",
  links: "Links",
  error: "Lookup failed.",
  noResults: "No representatives found for this address.",
  partial: "Showing partial results.",
  partialCoverage: "Partial coverage"
};

const SAFE_VALIDATION_ERROR = "Enter a valid address.";

export function App() {
  const addressInputRef = useRef<HTMLInputElement>(null);
  const [address, setAddress] = useState(HONOLULU_HALE_ADDRESS);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [envelope, setEnvelope] = useState<GeoRepEnvelope<LookupData> | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const validation = validateLookupRequest({ address });
    if (!validation.ok) {
      setEnvelope(null);
      setError(SAFE_VALIDATION_ERROR);
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch("/api/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address })
      });
      const payload = (await response.json()) as GeoRepEnvelope<LookupData>;
      setEnvelope(payload);
      if (payload.meta.error?.code === "no_results") {
        setError(null);
      } else if (!payload.success) {
        setError(
          payload.meta.error?.code === "invalid_input" ? SAFE_VALIDATION_ERROR : payload.meta.error?.message ?? STRINGS.error
        );
      }
    } catch {
      setError(STRINGS.error);
      setEnvelope(null);
    } finally {
      setIsLoading(false);
    }
  }

  const representatives = envelope?.success ? envelope.data?.representatives ?? [] : [];
  const sourceLabel = envelope
    ? envelope.meta.is_mock
      ? STRINGS.mock
      : `${STRINGS.liveSource}: ${envelope.meta.source}`
    : null;
  const stateMessage = statusMessageFor(envelope);

  return (
    <main className="shell">
      <section className="lookup">
        <div>
          <p className="eyebrow">{STRINGS.title}</p>
          <h1>{STRINGS.subtitle}</h1>
        </div>
        <form onSubmit={submit} className="lookup-form">
          <label htmlFor="address">{STRINGS.label}</label>
          <div className="input-row">
            <div className="address-field">
              <input
                ref={addressInputRef}
                id="address"
                name="address"
                value={address}
                placeholder={STRINGS.placeholder}
                onChange={(event) => {
                  const nextAddress = normalizeRenderableAddressDraft(event.currentTarget.value);
                  if (nextAddress !== null) {
                    setAddress(nextAddress);
                  } else {
                    setAddress("");
                  }
                }}
                aria-describedby={error ? "lookup-error" : undefined}
              />
              {address ? (
                <button
                  type="button"
                  className="clear-address"
                  aria-label={STRINGS.clear}
                  onClick={() => {
                    setAddress("");
                    addressInputRef.current?.focus();
                  }}
                >
                  X
                </button>
              ) : null}
            </div>
            <button type="submit" disabled={isLoading}>
              {STRINGS.button}
            </button>
          </div>
          {error ? (
            <p id="lookup-error" className="error" role="alert">
              {error}
            </p>
          ) : null}
        </form>
      </section>

      <section aria-live="polite" className="results">
        {isLoading ? <p className="status">{STRINGS.loading}</p> : null}
        {sourceLabel ? <p className="source-badge">{sourceLabel}</p> : null}
        {stateMessage ? (
          <p className={`status ${stateMessage.kind}`} role="status">
            {stateMessage.message}
          </p>
        ) : null}
        <div className="card-grid">
          {representatives.map((representative) => (
            <RepresentativeCard key={representative.id} representative={representative} />
          ))}
        </div>
      </section>
    </main>
  );
}

function statusMessageFor(envelope: GeoRepEnvelope<LookupData> | null): { kind: string; message: string } | null {
  if (!envelope?.meta.error?.code) {
    return null;
  }

  if (envelope.meta.error.code === "no_results") {
    return { kind: "empty-state", message: STRINGS.noResults };
  }

  if (envelope.meta.error.code === "partial_results") {
    return { kind: "partial-state", message: partialCoverageMessage(envelope.meta.coverage) };
  }

  return null;
}

function partialCoverageMessage(coverage: LookupCoverage | undefined): string {
  const missingLevels = (["federal", "state", "county", "local"] as const).filter(
    (level) => coverage?.levels[level] === "missing"
  );

  if (missingLevels.length === 0) {
    return STRINGS.partial;
  }

  return `${STRINGS.partialCoverage}: missing ${formatList(missingLevels)} offices.`;
}

function formatList(values: readonly string[]): string {
  if (values.length === 1) {
    return values[0];
  }

  if (values.length === 2) {
    return `${values[0]} and ${values[1]}`;
  }

  return `${values.slice(0, -1).join(", ")}, and ${values[values.length - 1]}`;
}

function RepresentativeCard({ representative }: { representative: Representative }) {
  const links = representative.urls.filter((url) => safeUrl(url));

  return (
    <article className="rep-card">
      <div>
        <h2>{representative.name}</h2>
        <p className="office">{representative.office}</p>
      </div>
      <dl>
        {representative.party ? (
          <>
            <dt>{STRINGS.party}</dt>
            <dd>{representative.party}</dd>
          </>
        ) : null}
        {representative.division ? (
          <>
            <dt>{STRINGS.division}</dt>
            <dd>{representative.division}</dd>
          </>
        ) : null}
        {representative.phones[0] ? (
          <>
            <dt>{STRINGS.phone}</dt>
            <dd>{representative.phones[0]}</dd>
          </>
        ) : null}
        <dt>{STRINGS.source}</dt>
        <dd>{representative.source}</dd>
      </dl>
      {links.length > 0 ? (
        <div className="links" aria-label={STRINGS.links}>
          {links.map((url) => (
            <a key={url} href={url} rel="noopener noreferrer" target="_blank">
              {new URL(url).hostname}
            </a>
          ))}
        </div>
      ) : null}
    </article>
  );
}

function safeUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
