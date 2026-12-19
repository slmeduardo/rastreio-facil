-- Create or update the API database role `rastreio_app` and grant only what the API needs.
--
-- Run it as the table owner (the role that applies the migrations), against the target database:
--
--   psql "$OWNER_URL" -v app_password="$(openssl rand -base64 32)" -f apps/api/scripts/db-roles.sql
--
-- The role gets LOGIN, CONNECT on the current database, USAGE on schema public, SELECT, INSERT,
-- UPDATE and DELETE on all tables, USAGE and SELECT on all sequences, EXECUTE on all functions, and
-- ALTER DEFAULT PRIVILEGES for future tables, sequences and functions created by this owner.
-- It is never made owner of anything and gets no TRUNCATE, CREATE, ALTER, DROP or trigger rights:
-- it cannot disable a trigger, alter a table or bypass the append-only ledger `admin_actions`.
-- Safe to run again: it updates the password and re-applies every grant.

\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rastreio_app') THEN
    CREATE ROLE rastreio_app;
  END IF;
END
$$;

ALTER ROLE rastreio_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  PASSWORD :'app_password';

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO rastreio_app', current_database());
END
$$;

GRANT USAGE ON SCHEMA public TO rastreio_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO rastreio_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO rastreio_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO rastreio_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO rastreio_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO rastreio_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO rastreio_app;
