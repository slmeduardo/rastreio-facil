#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
RUNNER_TEMP="${RUNNER_TEMP:-$(mktemp -d)}"

if ! node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).entries.forEach(() => {})' \
  apps/api/drizzle/meta/_journal.json; then
  echo "::error::Could not read apps/api/drizzle/meta/_journal.json"
  exit 1
fi

# Own assertion first, so the rule does not depend on drizzle-kit's wording:
# the production migrator skips an entry whose "when" is not greater than the last applied one.
# shellcheck disable=SC2016 # ${...} below are JS template literals, not shell expansions.
if ! node -e '
  const { entries } = require("./apps/api/drizzle/meta/_journal.json");
  entries.forEach((e, i) => {
    if (e.idx !== i) throw new Error(`${e.tag}: idx ${e.idx}, expected ${i}`);
    if (i > 0 && e.when <= entries[i - 1].when)
      throw new Error(`${e.tag}: "when" is not greater than ${entries[i - 1].tag}`);
  });'; then
  echo "::error::Migration journal is out of order"
  exit 1
fi
pnpm --filter @rastreio/api exec drizzle-kit check 2>&1 | tee "$RUNNER_TEMP/check.log"
if grep -q "Warning:" "$RUNNER_TEMP/check.log"; then
  echo "::error::drizzle-kit check reported a journal warning"
  exit 1
fi
