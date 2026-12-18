#!/usr/bin/env bash
# Generates the RS256 key pair for access tokens (local only). Output is gitignored.
# Prototype keys are generated the same way and stored as Render secrets (PEM with "\n" escaped).
set -euo pipefail

dir="$(cd "$(dirname "$0")/.." && pwd)/keys"
mkdir -p "$dir"

if [ -f "$dir/jwt-private.pem" ] && [ "${1:-}" != "--force" ]; then
  echo "keys/jwt-private.pem already exists (use --force to replace it)"
  exit 0
fi

openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$dir/jwt-private.pem"
openssl pkey -in "$dir/jwt-private.pem" -pubout -out "$dir/jwt-public.pem"
chmod 600 "$dir/jwt-private.pem"

echo "Wrote keys/jwt-private.pem and keys/jwt-public.pem"
echo "For .env, put each PEM on one line with \\n escapes, e.g.:"
echo "  awk 'NF {sub(/\\r/, \"\"); printf \"%s\\\\n\", \$0}' keys/jwt-private.pem"
