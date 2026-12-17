#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
RUNNER_TEMP="${RUNNER_TEMP:-$(mktemp -d)}"

# The exit code of db:generate is not enough: without a TTY a column rename errors out with 0.
pnpm db:generate 2>&1 | tee "$RUNNER_TEMP/generate.log"
if ! grep -q "No schema changes" "$RUNNER_TEMP/generate.log"; then
  echo "::error::schema.ts has changes without a migration (run pnpm db:generate)"
  exit 1
fi
stray="$(git status --porcelain --untracked-files=all -- apps/api/drizzle)"
if [[ -n "$stray" ]]; then
  echo "::error::db:generate left new or changed files in apps/api/drizzle:"
  echo "$stray"
  exit 1
fi
