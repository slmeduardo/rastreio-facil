#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

# drizzle-kit migrate prints the same message for zero or N migrations; counting rows proves
# that a second run applied nothing. docker exec avoids depending on psql on the runner.
if ! expected="$(node -p 'require("./apps/api/drizzle/meta/_journal.json").entries.length')"; then
  echo "::error::Could not read apps/api/drizzle/meta/_journal.json"
  exit 1
fi
if ! applied="$(docker exec "${DB_CONTAINER:?}" psql -U rastreio -d rastreio -tAc \
  'select count(*) from drizzle.__drizzle_migrations')"; then
  echo "::error::Could not count drizzle.__drizzle_migrations (did db:migrate run?)"
  exit 1
fi
if [[ "$applied" != "$expected" ]]; then
  echo "::error::Expected $expected applied migrations, found $applied"
  exit 1
fi
