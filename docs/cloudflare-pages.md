# Cloudflare Pages Deployment

My Reps is configured as one Cloudflare Pages project named `my-reps`.

- Static UI build output: `dist`
- Pages Function route: `functions/api/lookup.ts` serves `/api/lookup`
- Compatibility date: `2024-11-18`
- Default demo mode: `GEOREP_MODE=mock`

The Pages Function imports the shared `src/api/lookup` handler, which imports the shared core lookup path. It does not shell out to the CLI.

## Local Preview

On the Mac host, use the wrapper script:

```bash
scripts/mac-cloudflare-pages.sh preview
```

It installs dependencies, builds `dist`, starts a Cloudflare Pages local preview in mock mode, runs the lookup smoke check, and opens the local URL when macOS `open` is available. Mock mode is the default path; no provider credentials are needed.

Build and run a local Pages preview with Wrangler:

```bash
npm run pages:preview
```

This runs:

```bash
npm run build
CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false npx wrangler pages dev dist --env-file=./config/wrangler-mock.env --compatibility-date=2024-11-18 --binding GEOREP_MODE=mock
```

Wrangler prints a local URL, usually `http://127.0.0.1:8788`. In another terminal, run the smoke check against that URL:

```bash
npm run smoke:lookup -- http://127.0.0.1:8788
```

The smoke check POSTs the public Honolulu Hale fixture address to `/api/lookup` and fails unless the response has `schema_version: "1.0"`, `success: true`, `meta.is_mock: true`, and a non-empty representatives array.

### Live Preview

Live preview is explicit and requires a server-side OpenStates key:

```bash
OPENSTATES_API_KEY=... GEOREP_MODE=live scripts/mac-cloudflare-pages.sh preview
```

The wrapper keeps `CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false`, does not let Wrangler load unrelated `.env` or `.dev.vars` files, and passes only these live bindings to the local Pages runtime:

```bash
--binding GEOREP_MODE=live
--binding OPENSTATES_API_KEY=<value>
```

The key is not printed by the wrapper. If `GEOREP_MODE=live` is set without a non-empty `OPENSTATES_API_KEY`, the wrapper exits before preview and prints only a non-secret configuration error.

Live smoke uses `EXPECT_MOCK=false` and fails unless the response is non-mock OpenStates data with `meta.source: "openstates"`, `meta.sources` including `census_geocoder` and `openstates`, and coverage metadata showing state coverage as covered with county and local coverage missing.

## Browser Verification

Run the Playwright public demo suite before sharing a public URL:

```bash
npm run test:e2e
```

By default this starts the same Cloudflare-style local preview flow in mock mode:

```bash
npm run pages:preview:e2e
```

That command builds `dist` and runs:

```bash
CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false npx wrangler pages dev dist --env-file=./config/wrangler-mock.env --compatibility-date=2024-11-18 --binding GEOREP_MODE=mock --ip 127.0.0.1 --port 8788
```

The suite submits `530 S King St, Honolulu, HI 96813` in a real Chromium browser and checks representative cards, the visible mock indicator, validation errors, keyboard submit, a mobile viewport, and the reachable mock no-results state. It does not cover live source/API failures by default because mock mode is deterministic and live mode requires a credentialed OpenStates provider.

To target an already running preview instead of letting Playwright start one:

```bash
PLAYWRIGHT_BASE_URL=http://127.0.0.1:8788 npm run test:e2e
```

Failure artifacts are written under `test-results/e2e`, and the HTML report is written to `playwright-report`.

## Deploy

No custom domain is required. Cloudflare Pages serves the project from its generated `*.pages.dev` domain. On the Mac host, run:

```bash
scripts/mac-cloudflare-pages.sh deploy
```

The script logs in with Wrangler if needed, creates the Pages project if it is missing, deploys `dist`, prints any deployment alias returned by Wrangler, and smoke-tests the stable project URL `https://<PROJECT_NAME>.pages.dev`. If `my-reps.pages.dev` is not available in your Cloudflare account, choose another project name:

```bash
PROJECT_NAME=my-reps-kevin scripts/mac-cloudflare-pages.sh deploy
```

After Cloudflare auth and project setup are available, deploy the `main` branch build:

```bash
npm run pages:deploy
```

This uses an explicit Pages project name and branch:

```bash
CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false npx wrangler pages deploy dist --project-name my-reps --branch main
```

Do not use `--env` with Pages deploy for this project. Configure per-project variables and secrets in Cloudflare instead.

Cloudflare auth and deploy may need to run on the user's Mac host with the correct Cloudflare credentials available to Wrangler.

## Live Mode

Mock mode is the default and remains the safe public demo path.

Live mode uses Census Geocoder for address coordinates and OpenStates for state legislative representatives. It currently reports partial coverage: state offices are covered; county and local offices are missing.

For local preview, pass the OpenStates key as a local environment variable and set `GEOREP_MODE=live` explicitly:

```bash
OPENSTATES_API_KEY=... GEOREP_MODE=live scripts/mac-cloudflare-pages.sh preview
```

For deploys, Pages deploy does not receive runtime bindings from the CLI command used here. Configure the Cloudflare Pages project before an explicit live deploy:

- Variable: `GEOREP_MODE=live`
- Secret: `OPENSTATES_API_KEY`

Then run the wrapper with a local non-empty key as an explicit live-mode guard:

```bash
OPENSTATES_API_KEY=... GEOREP_MODE=live scripts/mac-cloudflare-pages.sh deploy
```

The local key is not printed and is not passed as a Pages deploy CLI argument. The deployed Function reads the Cloudflare project secret at runtime. If the project secret is missing or empty, live smoke against the generated `https://<project>.pages.dev` URL fails with sanitized `missing_api_key` metadata and no secret value.

The generated URL is usually:

```text
https://my-reps.pages.dev
```

For a custom project name:

```text
https://<PROJECT_NAME>.pages.dev
```

Historical note: the removed Google Civic path is documented in the bead audit; the current live path is OpenStates plus Census.

## CORS And Security Headers

The MVP expects same-origin UI and API traffic from the same Pages project. `/api/lookup` responds to `POST` and `OPTIONS`; CORS only allows an `Origin` that exactly matches the request URL origin, so cross-origin browser callers are not opened by default.

Static Pages responses get basic security headers from `public/_headers`: `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy`. The API handler sets the same core response protections and an API-specific CSP.
