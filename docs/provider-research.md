# Provider Research

Status: accepted for the first live slice.

Checked on 2026-05-24.

## Decision

Use OpenStates API v3 plus the U.S. Census Geocoder as the first live provider path.

This is intentionally a partial live mode. The first implementation slice returns current state legislators for U.S. addresses that can be geocoded, discloses that live coverage is state-only, and keeps mock mode as the reliable public demo path until live smoke tests prove the provider works for fixture addresses.

OpenStates was selected because it has public API documentation, state-legislator lookup by point, API-key access, open contribution paths, and reasonable alignment with the current project shape. The Census Geocoder was selected as the address resolver because it is an official U.S. Census REST service that supports single-address geocoding and geography lookup.

## Sources Checked

| Source | Relevant facts used |
| --- | --- |
| [OpenStates API v3 overview](https://docs.openstates.org/api-v3/) | JSON API for state legislative information; API key required via `X-API-KEY` or `apikey`; `/people.geo` gets legislators for a location; jurisdictions are primarily states plus DC and Puerto Rico, with limited municipal support. |
| [OpenStates introduction](https://docs.openstates.org/) | Project aggregates legislative information from all 50 states, Washington, DC, and Puerto Rico, then publishes standardized data through API and bulk downloads. |
| [OpenStates people data contribution docs](https://docs.openstates.org/contributing/people/) | People data is maintained in YAML; update flows include manual updates and re-scraping after elections. |
| [OpenStates scraper docs](https://docs.openstates.org/contributing/scrapers/) | State-specific scrapers extract bills, legislators, committees, and votes from state websites; scraper independence creates maintenance variability. |
| [OpenStates bulk downloads](https://open.pluralpolicy.com/downloads/) | Bulk data comes from scraping state legislative sites and public dumps update monthly. |
| [U.S. Census Geocoder API](https://geocoding.geo.census.gov/geocoder/Geocoding_Services_API.html) | REST API supports single-line address, parsed address, coordinates, and batch geocoding; geographies mode can return Congressional Districts and State Legislative Districts by benchmark/vintage. |
| [Census developer terms](https://www.census.gov/data/developers/terms-of-service.html) | Census APIs may block clients that exceed or circumvent service limits; exact geocoder request-rate limits were not published on the checked geocoder pages. |
| [Cicero docs and pricing](https://www.cicerodata.com/pricing/) | Address, point, or postal-code lookup can match districts and officials; U.S. national/state/local coverage; public credit package pricing and trial. |
| [BallotReady / CivicEngine](https://organizations.ballotready.org/officeholders-api) | Officeholder data can include local offices and location filtering, but test/production access and pricing require vendor contact. |
| [Ballotpedia Geographic APIs](https://developer.ballotpedia.org/geographic-apis/getting-started-with-geographic-apis) | Officeholder API can return officials for a lat/long point; pricing and package access are sales-gated; top-local coverage is limited. |
| [Congress.gov API](https://www.loc.gov/apis/additional-apis/congress-dot-gov-api/) and [Census TIGERweb](https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Legislative/MapServer) | Official congressional data and legislative boundaries are available but would require a larger custom data pipeline. |

## Options Considered

| Option | Coverage | Decision |
| --- | --- | --- |
| OpenStates API v3 plus Census Geocoder | State legislative offices only for the first live slice. | Selected because it is implementable without vendor sales and fits a partial live mode. |
| Cicero | Federal, state, and local coverage. | Keep as an upgrade candidate after confirming cost, quota, terms, and source freshness. |
| BallotReady / CivicEngine | Federal, state, and local officeholder coverage. | Keep as a candidate if budget and access terms are clear enough for a public demo. |
| Ballotpedia officeholders plus a geocoder | Federal, state, and some local coverage. | Not selected because pricing/access are sales-gated and address geocoding is separate. |
| Custom resolver from district geodata and official datasets | Potentially broad, with substantial build and maintenance work. | Not selected for the first slice because geometry ETL, official rosters, freshness, and QA would dominate the project. |
| No live provider | No live coverage. | Not selected because the project needs a path to validate real data while preserving mock mode. |

## Consequences

- `meta.source` should use a provider-specific value such as `openstates`.
- `meta.sources` should include every upstream used for the lookup, such as `["census_geocoder", "openstates"]`.
- `meta.is_mock` must be `false` for live OpenStates responses.
- The envelope must not return or log raw addresses, exact coordinates, Census matched-address strings, provider keys, or raw upstream responses.
- Live UI and CLI output must disclose partial coverage: OpenStates state legislators only, with federal, county, city, school board, and other local offices missing until later provider work.
- OpenStates freshness varies by jurisdiction because source websites, scrapers, and manual corrections vary. The app should not promise real-time or complete accuracy.
- Census benchmark and vintage choices can affect geography IDs. The implementation should pin or record values so district matching remains debuggable.

## Non-Goals

- Selecting the final federal/state/local provider.
- Adding ballot, polling-place, registration, candidate, issue-stance, or election-date features.
- Building a custom geospatial ETL pipeline now.
- Guaranteeing complete local-office coverage.
- Persisting addresses, exact coordinates, or lookup history.
