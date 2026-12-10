#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

# Restore workspace links and any dependencies introduced by a merged task
# without allowing the merge hook to change the lockfile or prompt for input.
pnpm install --frozen-lockfile --non-interactive