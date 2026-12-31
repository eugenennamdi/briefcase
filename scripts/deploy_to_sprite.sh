#!/usr/bin/env bash
set -euo pipefail

# Deploy Briefcase onto a Fly.io Sprites 2 VM, install dependencies, register HTTP service,
# and set up the scheduled Morning Briefing automation.
#
# Usage:
#   SPRITE_NAME=briefcase ./scripts/deploy_to_sprite.sh

SPRITE_NAME="${SPRITE_NAME:-briefcase}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$HOME/.fly/bin:$PATH"

if ! command -v fly >/dev/null 2>&1; then
  echo "flyctl not found. Install via: curl -L https://fly.io/install.sh | sh" >&2
  exit 1
fi

echo "==> Checking Fly auth..."
fly auth whoami

echo "==> Ensuring Sprite '$SPRITE_NAME' exists..."
if ! fly sprites info -s "$SPRITE_NAME" >/dev/null 2>&1; then
  fly sprites create "$SPRITE_NAME" --label app:briefcase --label tier:zero-trust --skip-console
fi

echo "==> Building frontend bundle locally (if frontend/package.json exists)..."
if [ -f "$ROOT_DIR/frontend/package.json" ]; then
  (cd "$ROOT_DIR/frontend" && npm run build)
fi

echo "==> Packaging project tarball..."
TARBALL="$(mktemp /tmp/briefcase_deploy_XXXXXX.tar.gz)"
trap 'rm -f "$TARBALL"' EXIT
COPYFILE_DISABLE=1 tar -czf "$TARBALL" \
  --exclude='.git' \
  --exclude='.venv' \
  --exclude='node_modules' \
  --exclude='__pycache__' \
  --exclude='.briefcase' \
  --exclude='.env' \
  --exclude='.env.*' \
  --exclude='*.db' \
  --exclude='*.sqlite*' \
  --exclude='demo_data/generated' \
  --exclude='._*' \
  -C "$ROOT_DIR" .
chmod 644 "$TARBALL"

echo "==> Uploading bundle to Sprite '$SPRITE_NAME'..."
fly sprites file push -s "$SPRITE_NAME" "$TARBALL" /tmp/briefcase_deploy.tar.gz

echo "==> Extracting, installing OS/Python deps, and registering service on Sprite..."
fly sprites exec -s "$SPRITE_NAME" -- bash -lc '
set -euo pipefail
sudo chown "$(id -u):$(id -g)" /tmp/briefcase_deploy.tar.gz 2>/dev/null || true
mkdir -p /home/sprite/briefcase
tar -xzf /tmp/briefcase_deploy.tar.gz -C /home/sprite/briefcase
rm -f /tmp/briefcase_deploy.tar.gz

# Install poppler-utils (pdftotext) and ffmpeg if not already present
if ! command -v pdftotext >/dev/null 2>&1 || ! command -v ffmpeg >/dev/null 2>&1; then
  sudo apt-get update -qq && sudo apt-get install -y -qq poppler-utils ffmpeg >/dev/null
fi

cd /home/sprite/briefcase
if [ ! -d .venv ]; then
  python3 -m venv .venv
fi
# Skip PyPI install if dependencies are already present (supports air-gapped re-deploys)
if ! .venv/bin/python -c "import fastapi, uvicorn, httpx, pypdf, matplotlib" >/dev/null 2>&1; then
  .venv/bin/pip install --quiet --upgrade pip
  .venv/bin/pip install --quiet -r backend/requirements.txt
fi

# Generate sample demo PDFs locally on the Sprite
.venv/bin/python demo_data/generate_demo_pack.py

# Register Briefcase as the primary HTTP service on port 8080 (managed by Sprites 2)
sprite-env services delete http >/dev/null 2>&1 || true
sprite-env services create http \
  --http-port 8080 \
  --restart always \
  --env "SPRITE_NAME='"$SPRITE_NAME"'" \
  --env "BRIEFCASE_DATA_DIR=/home/sprite/.briefcase" \
  -- /home/sprite/briefcase/.venv/bin/uvicorn server:app --app-dir /home/sprite/briefcase/backend --host 0.0.0.0 --port 8080
'

echo "==> Setting Sprite HTTP URL to public (for live demo access)..."
fly sprites config update "$SPRITE_NAME" --url-auth public || true

echo "==> Configuring daily 07:30 UTC Scheduled Automation (Morning Briefing)..."
fly sprites automations create -s "$SPRITE_NAME" morning-briefing \
  --cron "30 7 * * *" \
  --after sleep_if_woken \
  --exec -- curl -fsS --retry 3 --retry-connrefused -X POST "http://127.0.0.1:8080/api/briefing?sync_first=true" || true

echo "==> Waiting for Sprite HTTP health..."
fly sprites exec -s "$SPRITE_NAME" -- bash -lc '
for i in $(seq 1 15); do
  if curl -fsS http://127.0.0.1:8080/api/health >/dev/null 2>&1; then
    exit 0
  fi
  sleep 1
done
echo "Health check failed" >&2
exit 1
'

echo "==> Taking clean baseline Sprite checkpoint..."
fly sprites checkpoint create -s "$SPRITE_NAME" --comment "deploy-baseline-$(date +%Y%m%d-%H%M)" || true

echo "==> Done! Sprite info:"
fly sprites info -s "$SPRITE_NAME"
