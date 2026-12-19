#!/usr/bin/env bash
# Deploy smoke test for part 16: proves AC-16.1 (the API image boots from a production-like setup,
# migrations run with the production command, /health, security headers, non-root and no .env) and
# AC-16.4 (the shipper web site builds as static files with no secret). Also checks the API role
# (AC-16.2) is the one booting the image, and HSTS-free local/CI HTTP stays usable.
#
# Requirements: Docker, pnpm, node and openssl. The Postgres service on localhost:5432 uses the
# local/CI-only rastreio/rastreio credential (see docker-compose.yml and ci.yml).
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

IMAGE="${SMOKE_IMAGE:-rastreio-api:ci-smoke}"
API_CONTAINER="rastreio-image-smoke-api"
API_PORT="${SMOKE_API_PORT:-3000}"
PSQL_IMAGE="postgres:17-alpine"
DB_NAME="rastreio_image_smoke"
OWNER_URL="postgres://rastreio:rastreio@localhost:5432/${DB_NAME}"
ADMIN_URL="postgres://rastreio:rastreio@localhost:5432/postgres"
APP_PASSWORD="$(openssl rand -hex 24)"
APP_URL="postgres://rastreio_app:${APP_PASSWORD}@localhost:5432/${DB_NAME}"
ROLE_EXISTED=0
PROD_LOG="$(mktemp)"

fail() {
  echo "::error::$*" >&2
  exit 1
}

# psql runs in a throwaway container: psql is not guaranteed on the runner (and not on macOS).
admin_psql() {
  docker run --rm -i --network host "$PSQL_IMAGE" psql -v ON_ERROR_STOP=1 "$ADMIN_URL" "$@"
}

owner_psql() {
  docker run --rm -i --network host "$PSQL_IMAGE" psql -v ON_ERROR_STOP=1 "$OWNER_URL" "$@"
}

cleanup() {
  docker rm -f "$API_CONTAINER" >/dev/null 2>&1 || true
  admin_psql -c "drop database if exists ${DB_NAME} with (force)" >/dev/null 2>&1 || true
  if [[ "$ROLE_EXISTED" -eq 0 ]]; then
    admin_psql -c "drop role if exists rastreio_app" >/dev/null 2>&1 || true
  fi
  docker image rm -f "$IMAGE" >/dev/null 2>&1 || true
  rm -f "$PROD_LOG"
}
trap cleanup EXIT

echo "==> Fresh database ${DB_NAME}"
if [[ "$(admin_psql -tA -c "select 1 from pg_roles where rolname = 'rastreio_app'")" == "1" ]]; then
  ROLE_EXISTED=1
  echo "note: role rastreio_app already existed; it will be updated, not removed"
fi
admin_psql -c "drop database if exists ${DB_NAME} with (force)" >/dev/null
admin_psql -c "create database ${DB_NAME}" >/dev/null

echo "==> Build the API image from the repository root (AC-16.1)"
docker build -f apps/api/Dockerfile -t "$IMAGE" .
docker image inspect "$IMAGE" --format 'image size: {{.Size}} bytes'

echo "==> Image runs as node (not root) and has no .env (AC-16.1)"
docker run --rm --entrypoint sh "$IMAGE" -c '
  test "$(id -u)" != "0"
  test "$(id -un)" = "node"
  test ! -e /app/.env
  if find /app -name ".env" -print -quit | grep -q .; then
    echo "a .env file entered the image" >&2
    exit 1
  fi
  echo "container user=$(id -un) uid=$(id -u); no .env file"
'

echo "==> Apply migrations with the production migrator (AC-16.1)"
docker run --rm --network host -e MIGRATION_DATABASE_URL="$OWNER_URL" \
  "$IMAGE" node dist/db/migrate.js
docker run --rm --network host -e MIGRATION_DATABASE_URL="$OWNER_URL" \
  "$IMAGE" node dist/db/migrate.js
expected="$(node -p 'require("./apps/api/drizzle/meta/_journal.json").entries.length')"
applied="$(owner_psql -tA -c 'select count(*) from drizzle.__drizzle_migrations')"
if [[ "$applied" != "$expected" ]]; then
  fail "expected $expected applied migrations, found $applied"
fi

echo "==> Create/update the API role with the table owner (AC-16.2)"
docker run --rm -i --network host "$PSQL_IMAGE" \
  psql -v ON_ERROR_STOP=1 -v app_password="$APP_PASSWORD" "$OWNER_URL" \
  < apps/api/scripts/db-roles.sql

echo "==> Prove the production environment locks still refuse fake providers (AC-16.1)"
# PIX_PROVIDER and GEOCODER have no real implementation yet (parts 19/23). With NODE_ENV=production
# the image must refuse to boot with those locks; this proves production settings reach env.ts.
# HSTS with NODE_ENV=production is covered by app-setup.int-spec.ts.
prod_env=(
  -e NODE_ENV=production
  -e "DATABASE_URL=$APP_URL"
  -e "APP_URL=https://app.example.com"
  -e "CORS_ORIGINS=https://app.example.com"
  -e "ADMIN_ALLOWED_IPS=203.0.113.10"
  -e "THROTTLE_KEY_SECRET=smoke-only-throttle-key-secret-0123456789abcdef"
  -e "CPF_HASH_SECRET=smoke-only-cpf-hash-secret-0123456789abcdef"
  -e "SUPPORT_EMAIL=suporte@example.com"
  -e "TRUST_PROXY=false"
  -e "MAIL_TRANSPORT=smtp"
  -e "SMTP_HOST=smtp.example.com"
  -e "SMTP_PORT=465"
  -e "SMTP_USER=smoke-synthetic"
  -e "SMTP_PASSWORD=smoke-synthetic-password"
  -e "MAIL_FROM=Rastreio Fácil <no-reply@example.com>"
  -e "RECEIPT_STORAGE=s3"
  -e "S3_ENDPOINT=https://s3.example.com"
  -e "S3_REGION=auto"
  -e "S3_BUCKET=rastreio-receipts"
  -e "S3_ACCESS_KEY_ID=smoke-synthetic-key-id"
  -e "S3_SECRET_ACCESS_KEY=smoke-synthetic-secret-key"
  -e "PIX_PROVIDER=fake"
  -e "GEOCODER=fake"
)
prod_status=0
docker run --rm --network host "${prod_env[@]}" "$IMAGE" >"$PROD_LOG" 2>&1 || prod_status=$?
if [[ "$prod_status" -eq 0 ]]; then
  fail "NODE_ENV=production booted with simulated providers"
fi
grep -qF "a real Pix provider is required in production (PIX_PROVIDER)" "$PROD_LOG" \
  || { cat "$PROD_LOG" >&2; fail "production boot did not report the Pix provider lock"; }
grep -qF "a real address search is required in production (GEOCODER)" "$PROD_LOG" \
  || { cat "$PROD_LOG" >&2; fail "production boot did not report the geocoder lock"; }

echo "==> Boot the API image as rastreio_app and check /health and security headers (AC-16.1, AC-16.3)"
# Until a real Pix provider and geocoder exist, production cannot fully boot; this boot uses
# NODE_ENV=development with the local (--network host) database so the HTTP surface can be checked.
# The HSTS header is verified in app-setup.int-spec.ts, where NODE_ENV=production is exercised.
dev_env=(
  -e NODE_ENV=development
  -e "DATABASE_URL=$APP_URL"
  -e "PORT=$API_PORT"
  -e "THROTTLE_KEY_SECRET=smoke-only-throttle-key-secret-0123456789abcdef"
  -e "CPF_HASH_SECRET=smoke-only-cpf-hash-secret-0123456789abcdef"
  -e "PIX_PROVIDER=fake"
  -e "GEOCODER=fake"
  -e "RECEIPT_STORAGE=local"
  -e "MAIL_TRANSPORT=memory"
)
docker rm -f "$API_CONTAINER" >/dev/null 2>&1 || true
docker run -d --name "$API_CONTAINER" --network host "${dev_env[@]}" "$IMAGE" >/dev/null

ready=0
for _ in $(seq 1 30); do
  # Probe from inside the container: works with --network host on Linux CI and on Docker Desktop.
  if docker exec "$API_CONTAINER" node --input-type=module -e '
    try {
      const res = await fetch(`http://127.0.0.1:${process.env.PORT ?? "3000"}/health`);
      process.exit(res.ok ? 0 : 1);
    } catch {
      process.exit(1);
    }
  ' >/dev/null 2>&1; then
    ready=1
    break
  fi
  if ! docker ps --format '{{.Names}}' | grep -qx "$API_CONTAINER"; then
    docker logs "$API_CONTAINER" >&2 || true
    fail "API container exited before becoming healthy"
  fi
  sleep 1
done
if [[ "$ready" -ne 1 ]]; then
  docker logs "$API_CONTAINER" >&2 || true
  fail "API did not answer /health in time"
fi

docker exec -i "$API_CONTAINER" node --input-type=module <<'NODE'
const port = process.env.PORT ?? "3000";
const res = await fetch(`http://127.0.0.1:${port}/health`);
const body = await res.json();
if (res.status !== 200) {
  console.error(`/health answered ${res.status}, expected 200`);
  process.exit(1);
}
if (body.status !== "ok" || body.database !== "up") {
  console.error("/health body is not ok/up", body);
  process.exit(1);
}
const expected = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
};
for (const [name, value] of Object.entries(expected)) {
  const actual = res.headers.get(name);
  if (actual !== value) {
    console.error(`header ${name}: expected "${value}", got "${actual}"`);
    process.exit(1);
  }
}
if (res.headers.has("strict-transport-security")) {
  console.error("HSTS must not be sent outside NODE_ENV=production");
  process.exit(1);
}
console.log("/health 200 with security headers (no HSTS outside production)");
NODE
docker rm -f "$API_CONTAINER" >/dev/null

echo "==> Build the shipper web site as static files (AC-16.4)"
rm -rf apps/mobile/dist
EXPO_PUBLIC_API_URL=https://api.example.com pnpm --filter @rastreio/mobile build:web
test -f apps/mobile/dist/index.html
grep -R -q -F "https://api.example.com" apps/mobile/dist \
  || fail "the built site does not contain EXPO_PUBLIC_API_URL"
for route in "/history" "/wallet" "loads/new"; do
  grep -R -q -F "$route" apps/mobile/dist \
    || fail "the built site is missing the shipper route reference $route"
done
if grep -R -q -F "$APP_PASSWORD" apps/mobile/dist; then
  fail "the built site contains the database password"
fi
if grep -R -q -E 'postgres(ql)?://[^" ]+:[^" ]+@|DATABASE_URL|THROTTLE_KEY_SECRET|CPF_HASH_SECRET|SMTP_PASSWORD|S3_SECRET_ACCESS_KEY|S3_ACCESS_KEY_ID|MIGRATION_DATABASE_URL|BEGIN (RSA |EC )?PRIVATE KEY' apps/mobile/dist; then
  fail "the built site contains a secret-looking value"
fi
echo "apps/mobile/dist/index.html and shipper routes present, no secret-looking value"

echo "Image smoke passed."
