#!/usr/bin/env bash
set -euo pipefail
# Replit bundles pnpm 10; use the exact version required by this OHIF checkout.
manager=$(node -p "require('./package.json').packageManager")
if command -v pnpm >/dev/null && [[ "pnpm@$(pnpm --version)" == "$manager" ]]; then
  exec pnpm "$@"
fi
exec npm exec --yes --package="$manager" -- pnpm "$@"
