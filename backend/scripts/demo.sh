#!/usr/bin/env bash
# PAYEEPROOF: starts everything with one command.
#
#   pnpm demo
#
# Installs, brings up Postgres + Redis, migrates, seeds, renders the demo
# invoices, starts the API, the worker and the web app, and prints where to look.
set -euo pipefail

cd "$(dirname "$0")/../.."
ROOT="$(pwd)"

say()  { printf '\n\033[1;36m▸ %s\033[0m\n' "$1"; }
warn() { printf '\033[1;33m  ! %s\033[0m\n' "$1"; }

say "checking prerequisites"
command -v node >/dev/null   || { echo "node 22.12+ required"; exit 1; }
command -v docker >/dev/null || { echo "docker required"; exit 1; }
node -e 'const [a,b]=process.versions.node.split(".").map(Number);
         if(a<22||(a===22&&b<12)){console.error("node >= 22.12 required");process.exit(1)}'
echo "  node $(node -v), pnpm $(pnpm -v)"

say "environment"
if [ ! -f .env ]; then
  cp .env.example .env
  warn "created .env from .env.example — testnet only, no real value"
fi

# Postgres/Redis are commonly already running on the default ports. Pick free
# ones rather than colliding with whatever else is on this machine.
pick_port() {
  local want="$1"
  for p in $(seq "$want" $((want + 20))); do
    if ! lsof -nP -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1; then echo "$p"; return; fi
  done
  echo "$want"
}
if ! grep -q '^DB_PORT=' .env; then
  DBP="$(pick_port 5432)"; RDP="$(pick_port 6379)"
  [ "$DBP" != "5432" ] && warn "port 5432 busy, using $DBP for Postgres"
  [ "$RDP" != "6379" ] && warn "port 6379 busy, using $RDP for Redis"
  {
    echo "DB_PORT=$DBP"
    echo "REDIS_PORT=$RDP"
  } >> .env
  # Point the service URLs at the ports we actually bound.
  node -e '
    const fs=require("fs");
    let s=fs.readFileSync(".env","utf8");
    const g=k=>(s.match(new RegExp("^"+k+"=(.*)$","m"))||[])[1];
    s=s.replace(/^DATABASE_URL=.*$/m,`DATABASE_URL=postgresql://payeeproof:payeeproof@localhost:${g("DB_PORT")}/payeeproof`);
    s=s.replace(/^REDIS_URL=.*$/m,`REDIS_URL=redis://localhost:${g("REDIS_PORT")}`);
    fs.writeFileSync(".env",s);
  '
fi

say "installing"
pnpm install --silent

say "starting postgres + redis"
docker compose up -d --wait

say "database: migrate + seed"
pnpm -F @payeeproof/api db:generate >/dev/null
pnpm -F @payeeproof/api db:migrate
pnpm -F @payeeproof/api db:seed

say "rendering the demo invoices"
VENV="$ROOT/backend/worker/.venv"
if [ ! -x "$VENV/bin/python" ]; then
  PY311="$(command -v python3.11 || command -v python3)"
  "$PY311" -m venv "$VENV"
  "$VENV/bin/pip" install --quiet --upgrade pip
  "$VENV/bin/pip" install --quiet pymupdf pytesseract pillow
fi
mkdir -p backend/fixtures/invoices
GOOD="$(grep -oE 'GB74[A-Z0-9]{52}' backend/contracts/deployments/identities.md | head -1)"
BAD="$(grep -E '^DEMO_ATTACKER_DESTINATION=' .env | cut -d= -f2)"
GOOD="${GOOD:-GB74GYKRVFTUQHZ4EHELX37CVEE2SJ6GIOS2G3KF75CBESEPDK3E4ZG5}"
BAD="${BAD:-GB6JBESSNWES4HL3BHJUCBJWKDQ2BZJHCGHEKKXMEQUYUTIHYLXHADX2}"
"$VENV/bin/python" backend/worker/python/make_invoice.py \
  backend/fixtures/invoices/northwind-clean.pdf    NW-2026-0481 "5,000.00" USDC "$GOOD" 2027-01-28 >/dev/null
"$VENV/bin/python" backend/worker/python/make_invoice.py \
  backend/fixtures/invoices/northwind-tampered.pdf NW-2026-0481 "5,000.00" USDC "$BAD"  2027-01-28 >/dev/null
echo "  clean + tampered invoices ready (they differ in one field: the payout address)"

say "building the web app"
# Built once, so pages open at once. These settings are fixed at build time.
export NEXT_PUBLIC_API_MOCK=false NEXT_PUBLIC_API_URL=http://localhost:3001 NEXT_PUBLIC_WALLET_MODE=demo
pnpm -F @payeeproof/web build > /tmp/payeeproof-web.log 2>&1 || {
  echo "the web app did not build; see /tmp/payeeproof-web.log"; tail -20 /tmp/payeeproof-web.log; exit 1;
}

say "clearing anything left from a previous run"
# tsx spawns a child whose command line starts with the node binary, so a
# pattern match on the script path misses it. Clear the port, and stop any
# worker still attached to our queues — a stale worker running older code will
# race the new one and produce results that look random.
lsof -nP -iTCP:3001 -sTCP:LISTEN -t 2>/dev/null | xargs -r kill -9 2>/dev/null || true
pkill -9 -f 'tsx .*backend/worker/src/index.ts' 2>/dev/null || true
pkill -9 -f 'cli.mjs src/index.ts' 2>/dev/null || true
sleep 1

say "starting api, worker and web app"
pnpm -F @payeeproof/api serve  > /tmp/payeeproof-api.log    2>&1 &
API_PID=$!
pnpm -F @payeeproof/worker serve > /tmp/payeeproof-worker.log 2>&1 &
WORKER_PID=$!

# The web app, on the next free port if 3000 is taken. 3001 is the API's.
WEB_PORT="$(pick_port 3000)"
[ "$WEB_PORT" = "3001" ] && WEB_PORT="$(pick_port 3002)"
pnpm -F @payeeproof/web exec next start -p "$WEB_PORT" >> /tmp/payeeproof-web.log 2>&1 &
WEB_PID=$!
cleanup() {
  kill "$API_PID" "$WORKER_PID" "$WEB_PID" 2>/dev/null || true
  # pnpm/tsx spawn children that outlive the parent; clear them and the ports too.
  pkill -9 -f "$ROOT/.*src/index.ts" 2>/dev/null || true
  lsof -nP -iTCP:3001 -sTCP:LISTEN -t 2>/dev/null | xargs -r kill -9 2>/dev/null || true
  lsof -nP -iTCP:"$WEB_PORT" -sTCP:LISTEN -t 2>/dev/null | xargs -r kill -9 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM

say "waiting for the api"
for _ in $(seq 1 240); do
  curl -sf --max-time 2 http://localhost:3001/api/v1/health >/dev/null 2>&1 && break
  sleep 1
done
curl -sf --max-time 3 http://localhost:3001/api/v1/health >/dev/null 2>&1 || {
  echo "api did not start; see /tmp/payeeproof-api.log"; tail -20 /tmp/payeeproof-api.log; exit 1;
}

say "contract IDs (Backend A, live on testnet)"
node -e '
  const d=require("./backend/contracts/deployments/testnet.json");
  for (const [k,v] of Object.entries(d.ours))
    console.log("  " + (v.startsWith("TODO_")?"pending ":"live    ") + k.padEnd(23) + v);
'

cat <<BANNER

  ███████████████████████████████████████████████████████████████
   PAYEEPROOF is running

   Web app    http://localhost:$WEB_PORT
   API        http://localhost:3001/api/v1/health
   Explorer   https://stellar.expert/explorer/testnet

   Show the fraud block (uploads both invoices, asserts the result):
       pnpm -F @payeeproof/api demo:block

   Every route, against fixtures:
       pnpm -F @payeeproof/api smoke

   Logs: /tmp/payeeproof-api.log  /tmp/payeeproof-worker.log
         /tmp/payeeproof-web.log
  ███████████████████████████████████████████████████████████████

BANNER

wait "$API_PID"
