#!/usr/bin/env bash
set -euo pipefail

# Apply real Zero-Trust Sprites 2 policies:
# 1. Host-enforced strict egress lockdown (zero arbitrary public internet access;
#    all external APIs route exclusively through http://sprite.internal/v1/gateway/...)
# 2. Box Connector endpoint block-list (blocks /2.0/collaborations*, /2.0/shared_items*,
#    /2.0/users*, /2.0/web_links* at Fly's gateway with 403 Forbidden).
#
# Usage:
#   SPRITE_NAME=briefcase ./scripts/lockdown_policies.sh

SPRITE_NAME="${SPRITE_NAME:-briefcase}"
export PATH="$HOME/.fly/bin:$PATH"

echo "==> 1) Applying strict Host-Enforced Egress Lockdown on Sprite '$SPRITE_NAME'..."
echo '    Policy: {"rules": [{"domain": "*", "action": "deny"}]}'
echo '    (Note: http://sprite.internal/v1/gateway/* still works because it runs on the host!)'
echo '{"rules":[{"domain":"*","action":"deny"}]}' | \
  fly sprites network-policy set -s "$SPRITE_NAME" --file - --yes

echo "==> 2) Finding Box connector ID to enforce blocked_endpoints via Sprites API..."
BOX_CONN_ID="$(fly sprites api /v1/oauth/connections | python3 -c '
import json, sys
data = json.load(sys.stdin)
items = data if isinstance(data, list) else data.get("connections", [])
for c in items:
    if (c.get("provider") or "").lower() == "box":
        print(c.get("id") or c.get("connection_id") or "")
        break
' 2>/dev/null || true)"

if [ -n "$BOX_CONN_ID" ]; then
  echo "    Locking Box connector $BOX_CONN_ID with blocked_endpoints..."
  fly sprites api "/v1/oauth/connections/${BOX_CONN_ID}" -X PATCH \
    -H "Content-Type: application/json" \
    -d '{
      "access_policy": {
        "name_prefix": "'"$SPRITE_NAME"'",
        "allowed_endpoints": [
          "/2.0/folders",
          "/2.0/folders/*",
          "/2.0/files/*",
          "/upload/files/*"
        ],
        "blocked_endpoints": [
          "/2.0/collaborations*",
          "/2.0/shared_items*",
          "/2.0/users*",
          "/2.0/web_links*"
        ]
      }
    }'
  echo "    Box connector locked down!"
else
  echo "    Box connector not yet connected — run this script again right after connecting Box."
fi

echo "==> Lockdown complete! Verify with: fly sprites network-policy show -s $SPRITE_NAME"
