import { randomUUID } from "node:crypto";
import { adminActionsResponseSchema } from "@rastreio/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminActions } from "../db/schema.js";
import { assertDefaultInjectIpUnused } from "../db/test-database.js";
import { createAdmin, loginAdmin } from "../test/admin-fixtures.js";
import { expectApiError } from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { AdminActionsService } from "./admin-actions.service.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  try {
    await assertDefaultInjectIpUnused(testApp.db);
  } finally {
    await testApp.app.close();
  }
});

function actionsRequest(token: string) {
  return testApp.app.inject({
    method: "GET",
    url: "/admin/actions",
    headers: { "x-admin-session": token },
  });
}

describe("admin audit log (AC-12.4)", () => {
  it("AC-12.4 records an action and lists it newest first; DB refuses UPDATE, DELETE and TRUNCATE", async () => {
    const created = await createAdmin(testApp.app, "superadmin");
    const session = await loginAdmin(testApp.app, created.admin);
    const actions = testApp.app.get(AdminActionsService);
    const firstAction = `user.view.${randomUUID()}`;
    const secondAction = `user.ban.${randomUUID()}`;
    const targetId = randomUUID();

    await actions.record(testApp.db, {
      adminId: created.admin.id,
      ip: "203.0.113.7",
      action: firstAction,
      targetType: "user",
      targetId,
      reason: "busca no painel",
      before: null,
      after: { found: true },
    });
    await actions.record(testApp.db, {
      adminId: created.admin.id,
      ip: "203.0.113.7",
      action: secondAction,
      targetType: "user",
      targetId,
      reason: "fraude confirmada",
      before: { bannedAt: null },
      after: { bannedAt: "2026-12-18T12:00:00.000Z" },
    });

    const res = await actionsRequest(session.token);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = adminActionsResponseSchema.parse(JSON.parse(res.body));
    expect(body.actions.length).toBeLessThanOrEqual(100);
    for (let index = 1; index < body.actions.length; index++) {
      const previous = body.actions[index - 1];
      const current = body.actions[index];
      if (previous && current) expect(previous.at >= current.at).toBe(true);
    }
    const firstIndex = body.actions.findIndex((row) => row.action === firstAction);
    const secondIndex = body.actions.findIndex((row) => row.action === secondAction);
    expect(firstIndex).toBeGreaterThan(-1);
    expect(secondIndex).toBeGreaterThan(-1);
    expect(secondIndex).toBeLessThan(firstIndex);
    expect(body.actions[secondIndex]).toMatchObject({
      adminId: created.admin.id,
      ip: "203.0.113.7",
      action: secondAction,
      targetType: "user",
      targetId,
      reason: "fraude confirmada",
      before: { bannedAt: null },
      after: { bannedAt: "2026-12-18T12:00:00.000Z" },
    });

    const [stored] = await testApp.db
      .select({ id: adminActions.id })
      .from(adminActions)
      .where(eq(adminActions.action, secondAction));
    if (!stored) throw new Error("action not stored");
    const constraint = (name: string) => ({ cause: { constraint_name: name } });
    await expect(
      testApp.db
        .update(adminActions)
        .set({ action: "changed" })
        .where(eq(adminActions.id, stored.id)),
    ).rejects.toMatchObject(constraint("admin_actions_append_only"));
    await expect(
      testApp.db.delete(adminActions).where(eq(adminActions.id, stored.id)),
    ).rejects.toMatchObject(constraint("admin_actions_append_only"));
    await expect(
      testApp.db.execute(sql`truncate ${sql.identifier("admin_actions")} cascade`),
    ).rejects.toMatchObject(constraint("admin_actions_no_truncate"));
  });

  it("AC-12.4 refuses a mutating action without a reason (400 invalid_body fields reason)", async () => {
    const created = await createAdmin(testApp.app, "superadmin");
    const actions = testApp.app.get(AdminActionsService);
    const base = {
      adminId: created.admin.id,
      ip: "203.0.113.8",
      action: `user.ban.${randomUUID()}`,
    };

    for (const reason of [undefined, null, "", "   "]) {
      await expect(actions.recordMutation(testApp.db, { ...base, reason })).rejects.toMatchObject({
        status: 400,
        response: { code: "invalid_body", fields: ["reason"] },
      });
    }
    await expect(
      actions.recordMutation(testApp.db, { ...base, reason: "x".repeat(501) }),
    ).rejects.toMatchObject({
      status: 400,
      response: { code: "invalid_body", fields: ["reason"] },
    });

    await actions.recordMutation(testApp.db, { ...base, reason: "  motivo  " });
    const [row] = await testApp.db
      .select({ reason: adminActions.reason })
      .from(adminActions)
      .where(eq(adminActions.action, base.action));
    expect(row).toEqual({ reason: "motivo" });
  });

  it("AC-12.4 answers 403 admin_forbidden when a support admin lists the audit log", async () => {
    const created = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, created.admin);

    const res = await actionsRequest(session.token);

    expectApiError(res, 403, "admin_forbidden");
  });
});
