import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import {
  type AdminRole,
  adminLoginResponseSchema,
  adminVerifyResponseSchema,
} from "@rastreio/shared";
import { hashPassword } from "../auth/password.js";
import { DatabaseService } from "../db/database.service.js";
import { admins } from "../db/schema.js";
import { inject, mailsTo, uniqueEmail } from "./auth-fixtures.js";

/** Test-only: never import from production code. */

export const ADMIN_FIXTURE_PASSWORD = "admin fixture password";
let fixtureHash: Promise<string> | undefined;

/** An admin account straight in the table, with the fixture password. */
export async function createAdmin(app: NestFastifyApplication, role: AdminRole = "superadmin") {
  fixtureHash ??= hashPassword(ADMIN_FIXTURE_PASSWORD);
  const email = uniqueEmail();
  const { db } = app.get(DatabaseService);
  const [admin] = await db
    .insert(admins)
    .values({ email, passwordHash: await fixtureHash, role })
    .returning();
  if (!admin) throw new Error("insert returned no row");
  return {
    admin: { ...admin, password: ADMIN_FIXTURE_PASSWORD },
    email,
    password: ADMIN_FIXTURE_PASSWORD,
    role,
  };
}

export function adminLoginRequest(
  app: NestFastifyApplication,
  email: string,
  password: string,
  remoteAddress?: string,
) {
  return inject(app, {
    method: "POST",
    url: "/admin/login",
    payload: { email, password },
    ...(remoteAddress === undefined ? {} : { remoteAddress }),
  });
}

export function adminVerifyRequest(
  app: NestFastifyApplication,
  challengeId: string,
  code: string,
  remoteAddress?: string,
) {
  return inject(app, {
    method: "POST",
    url: "/admin/login/verify",
    payload: { challengeId, code },
    ...(remoteAddress === undefined ? {} : { remoteAddress }),
  });
}

export function challengeIdOf(res: { body: string }): string {
  return adminLoginResponseSchema.parse(JSON.parse(res.body)).challengeId;
}

/** The newest email to `email`, with the 6-digit panel code from its body. */
export function lastAdminCode(
  app: NestFastifyApplication,
  email: string,
): { subject: string; text: string; code: string } {
  const mails = mailsTo(app, email);
  const mail = mails[mails.length - 1];
  if (!mail) throw new Error("no admin email was sent");
  const match = /\b(\d{6})\b/.exec(mail.text);
  if (!match?.[1]) throw new Error("no code in the admin email");
  return { subject: mail.subject, text: mail.text, code: match[1] };
}

export interface AdminSessionFixture {
  admin: { id: string; email: string; role: AdminRole };
  token: string;
  challengeId: string;
  code: string;
}

/** Signs an admin in through the real HTTP flow and returns the token and challenge details. */
export async function loginAdmin(
  app: NestFastifyApplication,
  admin: { id: string; email: string; password: string; role: AdminRole },
  ips: { login?: string; verify?: string } = {},
): Promise<AdminSessionFixture> {
  const login = await adminLoginRequest(app, admin.email, admin.password, ips.login);
  if (login.statusCode !== 200) {
    throw new Error(`admin login answered ${login.statusCode}`);
  }
  const challengeId = challengeIdOf(login);
  const { code } = lastAdminCode(app, admin.email);
  const verify = await adminVerifyRequest(app, challengeId, code, ips.verify);
  if (verify.statusCode !== 200) {
    throw new Error(`admin verify answered ${verify.statusCode}`);
  }
  const body = adminVerifyResponseSchema.parse(JSON.parse(verify.body));
  return {
    admin: { id: admin.id, email: body.admin.email, role: body.admin.role },
    token: body.token,
    challengeId,
    code,
  };
}
