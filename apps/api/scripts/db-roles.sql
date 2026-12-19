-- Create or update the API database role `rastreio_app` and grant only what the API needs.
--
-- Run it as the table owner (the same user as `MIGRATION_DATABASE_URL`), against the target
-- database, and keep passwords out of argv (pgpass/PGPASSWORD for the owner connection, and
-- `\set` from stdin for `app_password`):
--
--   read -rs app_password
--   { printf "\\set app_password '%s'\n" "$app_password"; cat apps/api/scripts/db-roles.sql; } |
--     psql "postgres://owner@host:5432/database?sslmode=require"
--
-- Generate `app_password` once with `openssl rand -hex 32` (hex never breaks the URL) and keep it
-- in the provider's secret manager. Passing `-v app_password=...` puts it in the process list.
--
-- The role gets LOGIN, CONNECT on the current database, USAGE on schema public, SELECT, INSERT,
-- UPDATE and DELETE on all tables, USAGE and SELECT on all sequences, EXECUTE on all functions,
-- and ALTER DEFAULT PRIVILEGES for future tables, sequences and functions created by this owner.
-- It is never made owner of anything and gets no TRUNCATE, CREATE, ALTER, DROP or trigger rights,
-- and TEMP/CREATE on the database/schema `public` are revoked from PUBLIC and verified: it cannot
-- disable a trigger, alter a table, create temporary objects or bypass the append-only ledger
-- `admin_actions`. Safe to run again: it updates the password and re-applies every grant.

\set ON_ERROR_STOP on

\if :{?app_password}
\else
  \echo 'db-roles.sql error: app_password is required (read it from stdin; see the header)'
  -- psql ignores an exit-code argument to \quit; ON_ERROR_STOP turns this error into exit 3.
  DO $$ BEGIN RAISE EXCEPTION 'db-roles.sql: app_password is required'; END $$;
\endif

SELECT :'app_password' = '' AS app_password_empty \gset
\if :app_password_empty
  \echo 'db-roles.sql error: app_password must not be empty'
  DO $$ BEGIN RAISE EXCEPTION 'db-roles.sql: app_password must not be empty'; END $$;
\endif

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rastreio_app') THEN
    CREATE ROLE rastreio_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END
$$;

-- Only LOGIN and the password change on later runs: a non-superuser owner cannot alter the NO*
-- attributes of an existing role (managed Postgres often forbids it).
ALTER ROLE rastreio_app WITH LOGIN PASSWORD :'app_password';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_roles
    WHERE rolname = 'rastreio_app'
      AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION
      'rastreio_app must not have superuser, createrole, createdb, replication or bypassrls';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_auth_members m
    JOIN pg_roles member ON member.oid = m.member
    WHERE member.rolname = 'rastreio_app'
  ) THEN
    RAISE EXCEPTION 'rastreio_app must not be a member of any role';
  END IF;
END
$$;

DO $$
BEGIN
  EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
END
$$;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- A REVOKE by a non-owner only warns; fail unless the privileges are really gone.
DO $$
BEGIN
  IF has_database_privilege('rastreio_app', current_database(), 'TEMP') THEN
    RAISE EXCEPTION
      'rastreio_app still has TEMP on the database: run as the database owner so REVOKE applies';
  END IF;
  IF has_schema_privilege('rastreio_app', 'public', 'CREATE') THEN
    RAISE EXCEPTION
      'rastreio_app still has CREATE on schema public: run as the schema owner so REVOKE applies';
  END IF;
END
$$;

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
