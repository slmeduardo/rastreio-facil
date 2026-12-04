#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

# Committed migrations are append-only: the migrator picks by created_at and never
# compares the hash, so an edited migration would never run again on existing databases.
if [[ -z "${BASE_SHA:-}" || "$BASE_SHA" =~ ^0+$ ]]; then
  echo "::notice::No base commit; skipping append-only check"
  exit 0
fi
if ! git rev-parse --quiet --verify "$BASE_SHA^{commit}" >/dev/null; then
  echo "::error::Base commit $BASE_SHA not found (force-push or invalid BASE_SHA)"
  exit 1
fi
changed="$(git diff --name-only --diff-filter=MDR "$BASE_SHA"...HEAD -- \
  'apps/api/drizzle/*.sql' 'apps/api/drizzle/meta/*_snapshot.json')"
if [[ -n "$changed" ]]; then
  echo "::error::Committed migrations must not be modified, deleted or renamed:"
  echo "$changed"
  exit 1
fi

# The journal is append-only too: the migrator applies an entry only if its "when" is greater
# than the last applied one, so changing or dropping a committed entry skips it silently.
journal="apps/api/drizzle/meta/_journal.json"
if ! base_journal="$(git show "$BASE_SHA:$journal" 2>/dev/null)"; then
  echo "::notice::No migration journal at base; skipping journal prefix check"
  exit 0
fi
# shellcheck disable=SC2016 # ${...} below are JS template literals, not shell expansions.
if ! BASE_JOURNAL="$base_journal" node -e '
  const base = JSON.parse(process.env.BASE_JOURNAL).entries;
  const head = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).entries;
  const key = (e) => JSON.stringify([e.idx, e.tag, e.when, e.breakpoints]);
  base.forEach((b, i) => {
    if (!head[i]) throw new Error(`${b.tag}: entry removed from the journal`);
    if (key(head[i]) !== key(b))
      throw new Error(`${b.tag}: entry changed (base ${key(b)}, head ${key(head[i])})`);
  });' "$journal"; then
  echo "::error::Committed migration journal entries must not be changed or removed"
  exit 1
fi
