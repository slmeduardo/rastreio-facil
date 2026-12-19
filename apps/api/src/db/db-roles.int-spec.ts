import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runMigrations } from "./migrate.js";
import { resolveTestDatabaseUrl } from "./test-database.js";

/**
 * The API role created by `apps/api/scripts/db-roles.sql` (part 16, AC-16.2): it reads and writes
 * like the API needs, but cannot disable triggers, truncate `admin_actions`, bypass replication
 * role checks, create temporary objects or create in schema public. The script runs here as a
 * throwaway NON-superuser database owner (with CREATEROLE), on a throwaway database owned by it, so
 * a managed Postgres without superuser support is covered too. The role and database names are
 * unique per run: an existing developer `rastreio_app` is never dropped or altered.
 */

const SUFFIX = randomBytes(6).toString("hex");
const ROLE_NAME = `rastreio_app_test_${SUFFIX}`;
const OWNER_ROLE = `rastreio_owner_${SUFFIX}`;
const DATABASE_NAME = `rastreio_roles_${SUFFIX}`;
const SCRIPT = readFileSync(new URL("../../scripts/db-roles.sql", import.meta.url), "utf8");
const appPassword = randomBytes(32).toString("hex");
const ownerPassword = randomBytes(32).toString("hex");

/**
 * Turns the psql script into plain SQL for the Node driver: drops the psql guard blocks, strips
 * meta-commands, substitutes `:'app_password'` and swaps the fixed `rastreio_app` name for the
 * unique role of this run. The guard is psql-only (`\if`, `\echo`, `\gset`); here the password is
 * always supplied and non-empty.
 */
function sqlForNode(script: string, password: string, roleName: string): string {
  const literal = `'${password.replaceAll("'", "''")}'`;
  const kept: string[] = [];
  let guardDepth = 0;
  for (const line of script.split("\n")) {
    if (/^\s*\\if\b/.test(line)) {
      guardDepth += 1;
      continue;
    }
    if (guardDepth > 0) {
      if (/^\s*\\endif\b/.test(line)) guardDepth -= 1;
      continue;
    }
    if (/^\s*\\/.test(line)) continue;
    if (/\\gset\s*$/.test(line)) continue;
    kept.push(line);
  }
  return kept
    .join("\n")
    .replaceAll(":'app_password'", literal)
    .replaceAll("rastreio_app", roleName);
}

function sqlLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function databaseUrl(base: string, username: string, password: string): string {
  const url = new URL(base);
  url.username = username;
  url.password = password;
  url.pathname = `/${DATABASE_NAME}`;
  return url.href;
}

async function permissionDenied(query: Promise<unknown>): Promise<unknown> {
  let caught: unknown;
  try {
    await query;
  } catch (error) {
    caught = error;
  }
  expect(caught).toMatchObject({ code: "42501" });
  return caught;
}

let admin: postgres.Sql;
let owner: postgres.Sql;
let app: postgres.Sql;

beforeAll(async () => {
  const baseUrl = resolveTestDatabaseUrl();
  admin = postgres(baseUrl, { max: 1, onnotice: () => {} });
  await admin.unsafe(
    `CREATE ROLE ${OWNER_ROLE} LOGIN NOSUPERUSER NOCREATEDB CREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD ${sqlLiteral(ownerPassword)}`,
  );
  await admin.unsafe(`CREATE DATABASE ${DATABASE_NAME} OWNER ${OWNER_ROLE}`);

  const ownerUrl = databaseUrl(baseUrl, OWNER_ROLE, ownerPassword);
  await runMigrations(ownerUrl);
  owner = postgres(ownerUrl, { max: 1, onnotice: () => {} });
  await owner.unsafe(sqlForNode(SCRIPT, appPassword, ROLE_NAME));

  app = postgres(databaseUrl(baseUrl, ROLE_NAME, appPassword), { max: 1, onnotice: () => {} });
});

afterAll(async () => {
  try {
    await app?.end();
  } finally {
    try {
      await owner?.end();
    } finally {
      if (admin) {
        try {
          await admin.unsafe(`DROP DATABASE IF EXISTS ${DATABASE_NAME} WITH (FORCE)`);
          await admin.unsafe(`DROP ROLE IF EXISTS ${ROLE_NAME}`);
          await admin.unsafe(`DROP ROLE IF EXISTS ${OWNER_ROLE}`);
        } finally {
          await admin.end();
        }
      }
    }
  }
});

describe("rastreio_app (AC-16.2)", () => {
  it("is created by a non-superuser database owner with CREATEROLE (AC-16.2)", async () => {
    const [ownerRow] = await admin<{ rolsuper: boolean; rolcreaterole: boolean; datdba: string }[]>`
      select r.rolsuper, r.rolcreaterole, pg_get_userbyid(d.datdba) as datdba
      from pg_roles r
      join pg_database d on d.datname = ${DATABASE_NAME}
      where r.rolname = ${OWNER_ROLE}
    `;
    expect(ownerRow).toEqual({
      rolsuper: false,
      rolcreaterole: true,
      datdba: OWNER_ROLE,
    });
  });

  it("is a plain non-owner login role and belongs to no other role (AC-16.2)", async () => {
    const [role] = await owner<
      {
        rolname: string;
        rolcanlogin: boolean;
        rolsuper: boolean;
        rolcreatedb: boolean;
        rolcreaterole: boolean;
        rolreplication: boolean;
        rolbypassrls: boolean;
      }[]
    >`
      select rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication,
             rolbypassrls
      from pg_roles where rolname = ${ROLE_NAME}
    `;
    expect(role).toEqual({
      rolname: ROLE_NAME,
      rolcanlogin: true,
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: false,
      rolreplication: false,
      rolbypassrls: false,
    });
    const memberships = await owner`
      select 1
      from pg_auth_members m
      join pg_roles member on member.oid = m.member
      where member.rolname = ${ROLE_NAME}
    `;
    expect(memberships).toHaveLength(0);
  });

  it("can be run again by the non-superuser owner, updating the existing role (AC-16.2)", async () => {
    await expect(owner.unsafe(sqlForNode(SCRIPT, appPassword, ROLE_NAME))).resolves.toBeDefined();
    const [role] = await owner<{ rolcanlogin: boolean }[]>`
      select rolcanlogin from pg_roles where rolname = ${ROLE_NAME}
    `;
    expect(role?.rolcanlogin).toBe(true);
  });

  it("has neither TEMP on the database nor CREATE on schema public (AC-16.2)", async () => {
    const [row] = await owner<{ temp_ok: boolean; create_ok: boolean }[]>`
      select
        has_database_privilege(${ROLE_NAME}, current_database(), 'TEMP') as temp_ok,
        has_schema_privilege(${ROLE_NAME}, 'public', 'CREATE') as create_ok
    `;
    expect(row).toEqual({ temp_ok: false, create_ok: false });
  });

  it("reads and writes a normal table inside a transaction that rolls back (AC-16.2)", async () => {
    const rollback = new Error("rollback");
    const keyHash = randomBytes(32).toString("hex");
    const run = app.begin(async (tx) => {
      const [before] = await tx<{ count: number }[]>`select count(*)::int as count from users`;
      expect(before?.count).toBeGreaterThanOrEqual(0);

      await tx`
        insert into auth_throttles (scope, key_hash, attempts, expires_at)
        values ('login_ip', ${keyHash}, 1, now() + interval '1 minute')
      `;
      const [inserted] = await tx<{ attempts: number }[]>`
        select attempts from auth_throttles
        where scope = 'login_ip' and key_hash = ${keyHash}
      `;
      expect(inserted?.attempts).toBe(1);

      await tx`
        update auth_throttles set attempts = 2
        where scope = 'login_ip' and key_hash = ${keyHash}
      `;
      const [updated] = await tx<{ attempts: number }[]>`
        select attempts from auth_throttles
        where scope = 'login_ip' and key_hash = ${keyHash}
      `;
      expect(updated?.attempts).toBe(2);

      await tx`
        delete from auth_throttles
        where scope = 'login_ip' and key_hash = ${keyHash}
      `;
      const deleted = await tx`
        select 1 from auth_throttles
        where scope = 'login_ip' and key_hash = ${keyHash}
      `;
      expect(deleted).toHaveLength(0);
      throw rollback;
    });
    await expect(run).rejects.toBe(rollback);
  });

  it("refuses ALTER TABLE admin_actions DISABLE TRIGGER ALL (AC-16.2)", async () => {
    await permissionDenied(app.unsafe("ALTER TABLE admin_actions DISABLE TRIGGER ALL"));
  });

  it("refuses TRUNCATE admin_actions (AC-16.2)", async () => {
    await permissionDenied(app.unsafe("TRUNCATE admin_actions"));
  });

  it("refuses SET session_replication_role = replica (AC-16.2)", async () => {
    await permissionDenied(app.unsafe("SET session_replication_role = replica"));
  });

  it("refuses CREATE TEMP TABLE (AC-16.2)", async () => {
    await permissionDenied(app.unsafe("CREATE TEMP TABLE role_probe_temp (id integer)"));
  });

  it("refuses CREATE FUNCTION in pg_temp (AC-16.2)", async () => {
    await permissionDenied(
      app.unsafe(
        "CREATE FUNCTION pg_temp.role_probe_fn() RETURNS integer LANGUAGE sql AS 'select 1'",
      ),
    );
  });

  it("refuses CREATE TABLE in schema public (AC-16.2)", async () => {
    await permissionDenied(app.unsafe("CREATE TABLE public.role_probe_public (id integer)"));
  });

  it("gets DELETE refused by the admin_actions append-only trigger (AC-16.2)", async () => {
    const adminId = randomUUID();
    const actionId = randomUUID();
    const email = `db-roles-${SUFFIX}@example.com`;
    await owner`
      insert into admins (id, email, password_hash, role)
      values (${adminId}, ${email}, ${sqlLiteral("hash")}, 'superadmin')
    `;
    await owner`
      insert into admin_actions (id, admin_id, ip, action)
      values (${actionId}, ${adminId}, ${"203.0.113.10"}, ${"probe"})
    `;

    let caught: unknown;
    try {
      await app`delete from admin_actions`;
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({ code: "23514" });
    expect(String((caught as { message?: unknown }).message)).toContain(
      "admin_actions_append_only",
    );
    const [row] = await app<{ count: number }[]>`select count(*)::int as count from admin_actions`;
    expect(row?.count).toBeGreaterThanOrEqual(1);
  });

  // Launch checklist: the money guards are triggers, so they bind rastreio_app only
  // because it does not own the tables. These prove the API cannot write money around them.
  const MONEY_TABLES = [
    "shipper_credit_entries",
    "shipper_credit_balances",
    "pix_charges",
    "driver_wallet_entries",
    "withdrawals",
    "reserve_fund_entries",
    "cash_reconciliations",
    "loads",
  ] as const;

  it.each(MONEY_TABLES)("cannot disable the triggers or truncate %s (AC-16.2)", async (table) => {
    await permissionDenied(app.unsafe(`ALTER TABLE ${table} DISABLE TRIGGER ALL`));
    await permissionDenied(app.unsafe(`TRUNCATE ${table}`));
  });

  async function checkViolation(query: Promise<unknown>, trigger: string): Promise<void> {
    let caught: unknown;
    try {
      await query;
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({ code: "23514" });
    expect(String((caught as { message?: unknown }).message)).toContain(trigger);
  }

  it("cannot write a shipper credit balance except through a ledger entry (AC-16.2)", async () => {
    await checkViolation(
      app`
        insert into shipper_credit_balances (shipper_id, balance_cents)
        values (${randomUUID()}, 1500)
      `,
      "shipper_credit_balances_via_entries",
    );
  });

  it("cannot credit a driver wallet without a completed load (AC-16.2)", async () => {
    await checkViolation(
      app`
        insert into driver_wallet_entries (driver_id, kind, amount_cents, load_id)
        values (${randomUUID()}, 'reward', 700, ${randomUUID()})
      `,
      "driver_wallet_entries_guard",
    );
  });

  it("pins search_path on every plpgsql function in schema public (AC-16.2)", async () => {
    const rows = await owner<{ name: string; proconfig: string[] | null }[]>`
      select p.proname as name, p.proconfig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      join pg_language l on l.oid = p.prolang
      where n.nspname = 'public' and l.lanname = 'plpgsql' and p.prokind = 'f'
    `;
    expect(rows.length).toBeGreaterThan(0);
    const unpinned = rows.filter(
      (row) => !(row.proconfig ?? []).includes("search_path=pg_catalog, public, pg_temp"),
    );
    expect(unpinned).toEqual([]);
  });

  it("gets privileges on tables, sequences and functions created later by the owner (AC-16.2)", async () => {
    const suffix = randomBytes(4).toString("hex");
    const table = `db_roles_probe_${suffix}`;
    const sequence = `db_roles_probe_${suffix}_seq`;
    const fn = `db_roles_probe_${suffix}_fn`;
    try {
      await owner.unsafe(`create table ${table} (id integer primary key, note text)`);
      await owner.unsafe(`create sequence ${sequence}`);
      await owner.unsafe(`create function ${fn}() returns integer language sql as $$ select 1 $$`);
      const [row] = await owner<
        {
          table_select: boolean;
          table_insert: boolean;
          table_truncate: boolean;
          sequence_usage: boolean;
          function_execute: boolean;
        }[]
      >`
        select
          has_table_privilege(${ROLE_NAME}, ${table}, 'SELECT') as table_select,
          has_table_privilege(${ROLE_NAME}, ${table}, 'INSERT') as table_insert,
          has_table_privilege(${ROLE_NAME}, ${table}, 'TRUNCATE') as table_truncate,
          has_sequence_privilege(${ROLE_NAME}, ${sequence}, 'USAGE') as sequence_usage,
          has_function_privilege(${ROLE_NAME}, ${`${fn}()`}, 'EXECUTE') as function_execute
      `;
      expect(row).toEqual({
        table_select: true,
        table_insert: true,
        table_truncate: false,
        sequence_usage: true,
        function_execute: true,
      });
    } finally {
      await owner.unsafe(`drop function if exists ${fn}()`);
      await owner.unsafe(`drop sequence if exists ${sequence}`);
      await owner.unsafe(`drop table if exists ${table}`);
    }
  });
});
