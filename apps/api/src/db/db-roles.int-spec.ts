import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveTestDatabaseUrl } from "./test-database.js";

/**
 * The API role created by `apps/api/scripts/db-roles.sql` (part 16, AC-16.2): it reads and writes
 * like the API needs, but cannot disable triggers, truncate `admin_actions` or bypass replication
 * role checks. The script stays a psql script; here its psql meta-command is stripped and the
 * `:'app_password'` variable is substituted, because psql is not guaranteed in CI.
 */

const ROLE_NAME = "rastreio_app";
const SCRIPT = readFileSync(new URL("../../scripts/db-roles.sql", import.meta.url), "utf8");

/** Turns the psql script into plain SQL for the Node driver. */
function sqlForNode(script: string, password: string): string {
  const literal = `'${password.replaceAll("'", "''")}'`;
  return script
    .split("\n")
    .filter((line) => !/^\s*\\/.test(line))
    .join("\n")
    .replaceAll(":'app_password'", literal);
}

async function dropAppRole(owner: postgres.Sql): Promise<void> {
  const [role] = await owner<{ exists: boolean }[]>`
    select exists(select 1 from pg_roles where rolname = ${ROLE_NAME}) as exists
  `;
  if (!role?.exists) return;
  await owner.unsafe(`DROP OWNED BY ${ROLE_NAME}`);
  await owner.unsafe(`DROP ROLE ${ROLE_NAME}`);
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

let owner: postgres.Sql;
let app: postgres.Sql;
const appPassword = randomBytes(24).toString("base64url");

beforeAll(async () => {
  const ownerUrl = resolveTestDatabaseUrl();
  owner = postgres(ownerUrl, { max: 1, onnotice: () => {} });
  await dropAppRole(owner);
  await owner.unsafe(sqlForNode(SCRIPT, appPassword));

  const appUrl = new URL(ownerUrl);
  appUrl.username = ROLE_NAME;
  appUrl.password = appPassword;
  app = postgres(appUrl.href, { max: 1, onnotice: () => {} });
});

afterAll(async () => {
  try {
    await app?.end();
  } finally {
    if (owner) {
      await dropAppRole(owner);
      await owner.end();
    }
  }
});

describe("rastreio_app (AC-16.2)", () => {
  it("is a plain non-owner login role (AC-16.2)", async () => {
    const [role] = await owner<
      {
        rolname: string;
        rolsuper: boolean;
        rolcreatedb: boolean;
        rolcreaterole: boolean;
        rolbypassrls: boolean;
      }[]
    >`
      select rolname, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls
      from pg_roles where rolname = ${ROLE_NAME}
    `;
    expect(role).toEqual({
      rolname: ROLE_NAME,
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: false,
      rolbypassrls: false,
    });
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
