#!/usr/bin/env bash
set -euo pipefail
# Avoid echoing live provider bindings if the wrapper is invoked through bash -x.
set +x

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

PROJECT_NAME="${PROJECT_NAME:-my-reps}"
PRODUCTION_BRANCH="${PRODUCTION_BRANCH:-main}"
COMPATIBILITY_DATE="${COMPATIBILITY_DATE:-2024-11-18}"
GEOREP_MODE="${GEOREP_MODE:-mock}"
HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-8788}"

usage() {
  cat <<EOF
Usage: scripts/mac-cloudflare-pages.sh <command>

Commands:
  preview   Build and run Cloudflare Pages locally on http://${HOST}:${PORT}
  deploy    Create the Cloudflare Pages project if needed, deploy to *.pages.dev, and smoke-test it
  login     Open the Cloudflare Wrangler login flow

Environment:
  PROJECT_NAME=${PROJECT_NAME}
  PRODUCTION_BRANCH=${PRODUCTION_BRANCH}
  COMPATIBILITY_DATE=${COMPATIBILITY_DATE}
  GEOREP_MODE=${GEOREP_MODE} (default: mock; use live only with OPENSTATES_API_KEY)
  HOST=${HOST}
  PORT=${PORT}

Examples:
  scripts/mac-cloudflare-pages.sh preview
  OPENSTATES_API_KEY=... GEOREP_MODE=live scripts/mac-cloudflare-pages.sh preview
  scripts/mac-cloudflare-pages.sh deploy
  PROJECT_NAME=my-reps-kevin scripts/mac-cloudflare-pages.sh deploy

No custom domain is required. Cloudflare Pages serves the deployment from the
Cloudflare-managed domain for the project, normally:
  https://${PROJECT_NAME}.pages.dev

Live deploys use Cloudflare Pages project configuration for runtime secrets.
Configure GEOREP_MODE=live and the OPENSTATES_API_KEY secret on the Pages
project before running an explicit live deploy; this wrapper does not print or
send the secret as a Pages deploy CLI argument.
EOF
}

wrangler() {
  npx --yes wrangler@latest "$@"
}

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Missing required command: $1" >&2
    exit 1
  fi
}

ensure_prereqs() {
  require_command node
  require_command npm
  require_command curl
  cd "$ROOT_DIR"
}

install_deps() {
  echo "Installing npm dependencies with npm ci..."
  npm ci
}

build_app() {
  echo "Building Pages assets..."
  npm run build
}

run_unit_tests() {
  echo "Running unit tests..."
  npm test
}

ensure_cloudflare_login() {
  if wrangler whoami >/dev/null 2>&1; then
    return
  fi

  echo "Wrangler is not logged in. Opening Cloudflare login..."
  wrangler login
}

expect_mock() {
  if [ "$GEOREP_MODE" = "live" ]; then
    printf "false"
  else
    printf "true"
  fi
}

validate_mode() {
  case "$GEOREP_MODE" in
    mock)
      ;;
    live)
      if [[ ! "${OPENSTATES_API_KEY:-}" =~ [^[:space:]] ]]; then
        echo "GEOREP_MODE=live requires OPENSTATES_API_KEY to be set in the environment." >&2
        echo "No secret value was printed. Use GEOREP_MODE=mock for the default deterministic preview/deploy." >&2
        exit 2
      fi
      ;;
    *)
      echo "Unsupported GEOREP_MODE=${GEOREP_MODE}. Use GEOREP_MODE=mock or GEOREP_MODE=live." >&2
      exit 2
      ;;
  esac
}

wrangler_preview_args() {
  local args=(
    pages dev dist
    --compatibility-date="$COMPATIBILITY_DATE"
    --binding "GEOREP_MODE=$GEOREP_MODE"
    --ip "$HOST"
    --port "$PORT"
  )

  if [ "$GEOREP_MODE" = "mock" ]; then
    args+=(--env-file=./config/wrangler-mock.env)
  else
    args+=(--binding "OPENSTATES_API_KEY=${OPENSTATES_API_KEY}")
  fi

  printf "%s\0" "${args[@]}"
}

note_live_deploy_secrets() {
  if [ "$GEOREP_MODE" != "live" ]; then
    return
  fi

  cat >&2 <<EOF
Live deploy selected.
Ensure the Cloudflare Pages project '${PROJECT_NAME}' has these runtime settings before deploy:
  - GEOREP_MODE=live
  - OPENSTATES_API_KEY configured as a project secret
The local OPENSTATES_API_KEY is used only as a guard here; Pages deploy does not receive it as a CLI binding.
EOF
}

project_exists() {
  local projects_json
  projects_json="$(mktemp "${TMPDIR:-/tmp}/my-reps-pages-projects.XXXXXX")"
  wrangler pages project list --json > "$projects_json"

  node - "$PROJECT_NAME" "$projects_json" <<'NODE'
const fs = require("node:fs");
const projectName = process.argv[2];
const path = process.argv[3];
const payload = JSON.parse(fs.readFileSync(path, "utf8"));
const projects = Array.isArray(payload) ? payload : payload.result || payload.projects || [];
const exists = projects.some((project) => project.name === projectName || project.project_name === projectName);
process.exit(exists ? 0 : 1);
NODE
  local exists_status=$?
  rm -f "$projects_json"
  return "$exists_status"
}

ensure_pages_project() {
  echo "Checking Cloudflare Pages project '${PROJECT_NAME}'..."
  if project_exists; then
    echo "Cloudflare Pages project already exists: ${PROJECT_NAME}"
    return
  fi

  echo "Creating Cloudflare Pages project '${PROJECT_NAME}'..."
  local create_log
  create_log="$(mktemp "${TMPDIR:-/tmp}/my-reps-pages-project-create.XXXXXX")"
  set +e
  wrangler pages project create "$PROJECT_NAME" \
    --production-branch="$PRODUCTION_BRANCH" \
    --compatibility-date="$COMPATIBILITY_DATE" 2>&1 | tee "$create_log"
  local create_status=${PIPESTATUS[0]}
  set -e

  if [ "$create_status" -eq 0 ]; then
    rm -f "$create_log"
    return
  fi

  if grep -qi "project with this name already exists" "$create_log"; then
    echo "Cloudflare Pages project already exists: ${PROJECT_NAME}"
    rm -f "$create_log"
    return
  fi

  rm -f "$create_log"
  exit "$create_status"
}

wait_for_local_preview() {
  local preview_pid="${1:-}"
  local url="http://${HOST}:${PORT}/api/lookup"
  local attempts=60

  echo "Waiting for local Pages preview at http://${HOST}:${PORT}..."
  while [ "$attempts" -gt 0 ]; do
    if [ -n "$preview_pid" ] && ! kill -0 "$preview_pid" >/dev/null 2>&1; then
      echo "Cloudflare Pages preview exited before it was reachable." >&2
      return 1
    fi
    if curl -fsS -X OPTIONS "$url" >/dev/null 2>&1; then
      return
    fi
    attempts=$((attempts - 1))
    sleep 1
  done

  echo "Timed out waiting for local Pages preview." >&2
  return 1
}

ensure_preview_port_available() {
  if node - "$HOST" "$PORT" <<'NODE'
const net = require("node:net");
const host = process.argv[2];
const port = Number(process.argv[3]);
const socket = net.createConnection({ host, port });
socket.setTimeout(1000);
socket.once("connect", () => {
  socket.destroy();
  process.exit(0);
});
socket.once("timeout", () => {
  socket.destroy();
  process.exit(1);
});
socket.once("error", () => process.exit(1));
NODE
  then
    echo "Port ${HOST}:${PORT} is already in use. Stop the existing preview or choose another PORT." >&2
    exit 2
  fi
}

preview() {
  ensure_prereqs
  validate_mode
  ensure_preview_port_available
  install_deps
  build_app

  local log_file
  log_file="$(mktemp "${TMPDIR:-/tmp}/my-reps-pages-preview.XXXXXX")"

  echo "Starting Cloudflare Pages preview. Logs: ${log_file}"
  local preview_args=()
  while IFS= read -r -d '' arg; do
    preview_args+=("$arg")
  done < <(wrangler_preview_args)

  CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false wrangler "${preview_args[@]}" > "$log_file" 2>&1 &

  local preview_pid=$!
  local tail_pid=""
  cleanup_preview() {
    if [ -n "${preview_pid:-}" ]; then
      kill "$preview_pid" >/dev/null 2>&1 || true
    fi
    if [ -n "${tail_pid:-}" ]; then
      kill "$tail_pid" >/dev/null 2>&1 || true
    fi
  }
  trap cleanup_preview EXIT INT TERM

  wait_for_local_preview "$preview_pid"
  EXPECT_MOCK="$(expect_mock)" npm run smoke:lookup -- "http://${HOST}:${PORT}"

  if command -v open >/dev/null 2>&1; then
    open "http://${HOST}:${PORT}" >/dev/null 2>&1 || true
  fi

  echo "Local preview is running at http://${HOST}:${PORT}"
  echo "Press Ctrl-C to stop it."
  tail -f "$log_file" &
  tail_pid=$!
  wait "$preview_pid"
}

deploy() {
  ensure_prereqs
  validate_mode
  note_live_deploy_secrets
  install_deps
  run_unit_tests
  build_app
  ensure_cloudflare_login
  ensure_pages_project

  local deploy_log
  deploy_log="$(mktemp "${TMPDIR:-/tmp}/my-reps-pages-deploy.XXXXXX")"

  echo "Deploying to Cloudflare Pages project '${PROJECT_NAME}'..."
  set +e
  CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false wrangler pages deploy dist \
    --project-name "$PROJECT_NAME" \
    --branch "$PRODUCTION_BRANCH" 2>&1 | tee "$deploy_log"
  local deploy_status=${PIPESTATUS[0]}
  set -e

  if [ "$deploy_status" -ne 0 ]; then
    echo "Deploy failed." >&2
    exit "$deploy_status"
  fi

  local deployed_url
  deployed_url="$(sed -nE 's#.*(https://[^[:space:]]+\.pages\.dev).*#\1#p' "$deploy_log" | tail -1)"

  local public_url="https://${PROJECT_NAME}.pages.dev"
  if [ -n "$deployed_url" ]; then
    echo "Deployment alias:"
    echo "  ${deployed_url}"
  fi

  echo "Smoke-testing ${public_url}..."
  EXPECT_MOCK="$(expect_mock)" npm run smoke:lookup -- "$public_url"

  echo
  echo "Cloudflare Pages URL:"
  echo "  ${public_url}"
}

main() {
  local command="${1:-}"
  case "$command" in
    preview)
      preview
      ;;
    deploy)
      deploy
      ;;
    login)
      ensure_prereqs
      wrangler login
      ;;
    -h|--help|help|"")
      usage
      ;;
    *)
      echo "Unknown command: ${command}" >&2
      usage >&2
      exit 2
      ;;
  esac
}

main "$@"
