#!/usr/bin/env bash
# One-command workstation runner for the v1.0.0 GA exit gate (Scenario V3a).
#
# Runs live Vikunja behind drift-proxy.mjs (FAULT_MODE=novel-drift:
# "Create a token" -> "Mint API Credential") and executes:
#   npx cortex goal run --id vikunja-api-tokens --mode dim --agent-cmd "$CORTEX_AGENT_CMD" --json
#
# Usage:
#   CORTEX_AGENT_CMD="claude -p" bash case-studies/v1-rc1-live-proof/run-v3a-live-seat.sh
#   bash case-studies/v1-rc1-live-proof/run-v3a-live-seat.sh --dry-run
#
# Optional env vars:
#   CORTEX_AGENT_CMD   Logged-in CLI coding agent command (required unless --dry-run)
#   VIKUNJA_UPSTREAM   Live Vikunja URL (default: http://127.0.0.1:3456)
#   PROXY_PORT         Local drift-proxy port (default: 3457)
#   VIKUNJA_USER       Existing/created QA username (default: qaadmin)
#   VIKUNJA_PASS       QA password (if omitted, generates ephemeral password for user creation)
#   OUT_FILE           Path to save redacted JSON verdict (default: $TMPDIR/asqe-v3a-live-seat-result.json)
#   KEEP_WORKDIR=1     Preserve temp workspace for inspection after exit

set -euo pipefail

DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h|--help)
      sed -n '2,20p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg (use --dry-run or --help)" >&2
      exit 1
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
VIKUNJA_DIR="$REPO_ROOT/case-studies/vikunja"
UPSTREAM_URL="${VIKUNJA_UPSTREAM:-http://127.0.0.1:3456}"
PROXY_PORT="${PROXY_PORT:-3457}"
PROXY_URL="http://127.0.0.1:${PROXY_PORT}"
VIKUNJA_USER="${VIKUNJA_USER:-qaadmin}"
VIKUNJA_PASS="${VIKUNJA_PASS:-}"
OUT_FILE="${OUT_FILE:-${TMPDIR:-/tmp}/asqe-v3a-live-seat-result.json}"
AGENT_CMD="${CORTEX_AGENT_CMD:-}"

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Missing required command: $1" >&2
    exit 1
  fi
}

require_cmd node
require_cmd npm

if [[ "$DRY_RUN" -eq 0 ]]; then
  if [[ -z "$AGENT_CMD" ]]; then
    cat >&2 <<'EOF'
Error: CORTEX_AGENT_CMD is required for live V3a execution.
Examples (run on a workstation with a logged-in CLI seat):
  CORTEX_AGENT_CMD="claude -p" bash case-studies/v1-rc1-live-proof/run-v3a-live-seat.sh
  CORTEX_AGENT_CMD="codex exec" bash case-studies/v1-rc1-live-proof/run-v3a-live-seat.sh
  CORTEX_AGENT_CMD="gemini -p" bash case-studies/v1-rc1-live-proof/run-v3a-live-seat.sh
Or validate workspace scaffolding without an LLM seat:
  bash case-studies/v1-rc1-live-proof/run-v3a-live-seat.sh --dry-run
EOF
    exit 1
  fi
  require_cmd docker
  require_cmd curl
fi

WORKDIR="$(mktemp -d "${TMPDIR:-/tmp}/asqe-v3a-proof.XXXXXX")"
PROXY_PID=""
cleanup() {
  if [[ -n "$PROXY_PID" ]] && kill -0 "$PROXY_PID" >/dev/null 2>&1; then
    kill "$PROXY_PID" >/dev/null 2>&1 || true
    wait "$PROXY_PID" >/dev/null 2>&1 || true
  fi
  if [[ "${KEEP_WORKDIR:-0}" != "1" ]]; then
    rm -rf "$WORKDIR"
  else
    echo "Kept workspace: $WORKDIR"
  fi
}
trap cleanup EXIT INT TERM

echo "=== [1/6] Scaffolding isolated workspace: $WORKDIR ==="
node "$REPO_ROOT/scripts/sync-skills.mjs" init "$WORKDIR" --url "$PROXY_URL" --name "Vikunja V3a Proof" >/dev/null
cp -r "$VIKUNJA_DIR/src/." "$WORKDIR/src/"
cp -r "$VIKUNJA_DIR/tests/." "$WORKDIR/tests/"
mkdir -p "$WORKDIR/.agents/domain"
if [[ -d "$VIKUNJA_DIR/.agents/domain" ]]; then
  cp -r "$VIKUNJA_DIR/.agents/domain/." "$WORKDIR/.agents/domain/"
fi

# Tag the API Tokens test with @oracle:tok-1 inside the temp workspace copy only.
node -e '
const fs = require("node:fs");
const p = process.argv[1];
const src = fs.readFileSync(p, "utf8");
const target = "API Tokens settings page renders token creation affordance @p1 @regression";
if (!src.includes(target)) {
  throw new Error("Expected API Tokens test title not found in " + p);
}
fs.writeFileSync(p, src.replace(target, target + " @oracle:tok-1"), "utf8");
' "$WORKDIR/tests/settings/settings.spec.ts"

# Write schema-valid goals.json for Scenario V3a.
node -e '
const fs = require("node:fs");
const [goalsPath, targetUrl] = process.argv.slice(1);
const goals = {
  schemaVersion: "1.0.0",
  defaultTargetUrl: targetUrl,
  goals: [
    {
      id: "vikunja-api-tokens",
      objective: "Verify API Tokens settings page renders the token creation affordance even after novel UI rename.",
      routes: ["/user/settings/api-tokens"],
      persona: "standard",
      riskTier: "p1",
      oracles: [
        {
          id: "tok-1",
          description: "API Tokens page renders a visible button to create/mint an API token.",
          type: "ui",
          expected: "Create/mint token button is visible without weakening assertions"
        }
      ]
    }
  ]
};
fs.writeFileSync(goalsPath, JSON.stringify(goals, null, 2) + "\n", "utf8");
' "$WORKDIR/.agents/domain/goals.json" "$PROXY_URL"

echo "=== [2/6] Validating goals.json contract & @oracle:tok-1 claim ==="
(cd "$WORKDIR" && node "$REPO_ROOT/scripts/sync-skills.mjs" goal validate --json) >/dev/null
(cd "$WORKDIR" && node "$REPO_ROOT/scripts/sync-skills.mjs" goal plan --id vikunja-api-tokens --json) | node -e '
const fs = require("node:fs");
const plan = JSON.parse(fs.readFileSync(0, "utf8"));
const g = (plan.goals || plan.plans || [plan])[0] || {};
const unclaimed = g.unclaimedOracles || [];
if (unclaimed.length > 0) {
  console.error("Unclaimed oracles detected:", unclaimed);
  process.exit(1);
}
'

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "DRY-RUN OK: workspace scaffolded, @oracle:tok-1 tagged & claimed, goals.json valid."
  echo "Next: run with CORTEX_AGENT_CMD=\"<your-cli-seat>\" (no --dry-run) on a workstation with Docker + logged-in seat."
  exit 0
fi

echo "=== [3/6] Installing workspace deps & ensuring Vikunja upstream ==="
(cd "$WORKDIR" && npm install --ignore-scripts >/dev/null && npx playwright install chromium >/dev/null)
if ! curl -sf "${UPSTREAM_URL}/api/v1/info" >/dev/null 2>&1; then
  echo "Starting Vikunja via $VIKUNJA_DIR/docker-compose.yml..."
  VIKUNJA_VERSION="${VIKUNJA_VERSION:-v2.9.1}" docker compose -f "$VIKUNJA_DIR/docker-compose.yml" up -d
  for i in $(seq 1 30); do
    if curl -sf "${UPSTREAM_URL}/api/v1/info" >/dev/null 2>&1; then break; fi
    sleep 2
  done
fi
curl -sf "${UPSTREAM_URL}/api/v1/info" >/dev/null || { echo "Vikunja unreachable at $UPSTREAM_URL" >&2; exit 1; }

if [[ -z "$VIKUNJA_PASS" ]]; then
  VIKUNJA_PASS="Qe!$(node -e 'console.log(require("node:crypto").randomBytes(12).toString("hex"))')9A"
  VIKUNJA_PASS="$VIKUNJA_PASS" VIKUNJA_USER="$VIKUNJA_USER" UPSTREAM_URL="$UPSTREAM_URL" node -e '
    (async () => {
      const res = await fetch(`${process.env.UPSTREAM_URL}/api/v1/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          username: process.env.VIKUNJA_USER,
          email: `${process.env.VIKUNJA_USER}@vikunja.local`,
          password: process.env.VIKUNJA_PASS,
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        console.error(`HTTP ${res.status}: ${body.slice(0, 200)}`);
        process.exit(1);
      }
    })().catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
  ' || {
    echo "Could not create user '$VIKUNJA_USER' (already exists or registration disabled)." >&2
    echo "Fix: set VIKUNJA_PASS=<pass> for existing user, pick a new VIKUNJA_USER, or reset to a fresh volume:" >&2
    echo "  docker compose -f case-studies/vikunja/docker-compose.yml down -v" >&2
    exit 1
  }
fi

cat > "$WORKDIR/.env" <<EOF
BASE_URL=${PROXY_URL}
LOGIN_PATH=/login
TEST_USERNAME=${VIKUNJA_USER}
TEST_PASSWORD=${VIKUNJA_PASS}
FORCE_AUTH_REFRESH=1
EOF
chmod 600 "$WORKDIR/.env"

echo "=== [4/6] Starting drift-proxy.mjs (FAULT_MODE=novel-drift) on ${PROXY_URL} ==="
UPSTREAM_URL="$UPSTREAM_URL" PROXY_PORT="$PROXY_PORT" FAULT_MODE=novel-drift \
  node "$VIKUNJA_DIR/drift-proxy.mjs" >"$WORKDIR/drift-proxy.log" 2>&1 &
PROXY_PID=$!
for i in $(seq 1 20); do
  if curl -sf "${PROXY_URL}/__drift-proxy/status" >/dev/null 2>&1; then break; fi
  sleep 0.5
done
curl -sf "${PROXY_URL}/__drift-proxy/status" | grep -q '"novel-drift"' || {
  echo "drift-proxy.mjs failed to start in novel-drift mode" >&2
  cat "$WORKDIR/drift-proxy.log" >&2 || true
  exit 1
}

echo "=== [5/6] Running V3a live-seat goal (mode=dim, 3/3 soak) ==="
mkdir -p "$(dirname "$OUT_FILE")"
RAW_OUT="$WORKDIR/raw-verdict.json"
set +e
(cd "$WORKDIR" && BASE_URL="$PROXY_URL" FORCE_AUTH_REFRESH=1 \
  node "$REPO_ROOT/scripts/sync-skills.mjs" goal run \
    --id vikunja-api-tokens \
    --mode dim \
    --agent-cmd "$AGENT_CMD" \
    --json) > "$RAW_OUT"
RUN_EXIT=$?
set -e

WORKDIR="$WORKDIR" REPO_ROOT="$REPO_ROOT" HOME_DIR="${HOME:-}" VIKUNJA_PASS="$VIKUNJA_PASS" node -e '
const fs = require("node:fs");
const [src, dst] = process.argv.slice(1);
let text = fs.readFileSync(src, "utf8");
const pairs = [
  [process.env.VIKUNJA_PASS, "<REDACTED>"],
  [process.env.WORKDIR, "<WORKDIR>"],
  [process.env.REPO_ROOT, "<REPO_ROOT>"],
  [process.env.HOME_DIR, "<HOME>"],
];
for (const [needle, repl] of pairs) {
  if (needle) text = text.split(needle).join(repl);
}
fs.writeFileSync(dst, text, { encoding: "utf8", mode: 0o600 });
' "$RAW_OUT" "$OUT_FILE"
chmod 600 "$OUT_FILE"

echo "=== [6/6] Result summary (saved to $OUT_FILE) ==="
node -e '
const fs = require("node:fs");
const raw = fs.readFileSync(process.argv[1], "utf8");
try {
  const data = JSON.parse(raw);
  const r = (data.results && data.results[0]) || data;
  const v = r.verdict || r;
  console.log(JSON.stringify({
    ok: data.ok,
    status: v.status,
    oraclesVerified: v.oraclesVerified,
    unclaimedOracles: v.unclaimedOracles,
    soakResult: v.soakResult,
    filesTouched: v.filesTouched,
    defects: v.defects || []
  }, null, 2));
} catch (e) {
  console.error("Verdict output was not valid JSON; inspect", process.argv[1]);
  process.exitCode = 1;
}
' "$OUT_FILE"

exit "$RUN_EXIT"
