import {
  type ExecutionContext,
  ForbiddenException,
  InternalServerErrorException,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { AuthUser } from "@rastreio/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnyRole, Public, Roles } from "./access.decorators.js";
import type { AuthenticatedRequest } from "./current-auth.decorator.js";
import type { DeviceService } from "./device.service.js";
import { SessionGuard } from "./session.guard.js";
import type { FoundSession, SessionService } from "./session.service.js";

class TestController {
  unmarked() {}

  @Public()
  @AnyRole()
  twoMarks() {}

  @Public()
  open() {}

  @AnyRole()
  anyone() {}

  @Roles("shipper")
  shippersOnly() {}
}

const DRIVER: AuthUser = {
  id: "00000000-0000-4000-8000-000000000003",
  name: null,
  email: "driver@example.com",
  role: "driver",
  emailVerified: false,
  notifyByEmail: true,
};
const TOKEN = "A".repeat(43);

function contextFor(
  handler: keyof TestController,
  request: AuthenticatedRequest,
): ExecutionContext {
  return {
    getHandler: () => TestController.prototype[handler],
    getClass: () => TestController,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

function bearer(token = TOKEN): AuthenticatedRequest {
  return { headers: { authorization: `Bearer ${token}` } };
}

let found: FoundSession | null;
let events: string[];
const sessions = {
  find: vi.fn(async (_token: string) => found),
  renew: vi.fn(async (_sessionId: string) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    events.push("renewed");
  }),
};
const devices = { recordOnRequest: vi.fn(async () => {}) };
const guard = new SessionGuard(
  new Reflector(),
  sessions as unknown as SessionService,
  devices as unknown as DeviceService,
);

beforeEach(() => {
  found = { sessionId: "session-1", needsRenewal: false, banned: false, user: DRIVER };
  events = [];
  sessions.find.mockClear();
  sessions.renew.mockClear();
  devices.recordOnRequest.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SessionGuard: access metadata", () => {
  it.each(["unmarked", "twoMarks"] as const)(
    "refuses %s with 500 and logs Controller.handler",
    async (handler) => {
      const errorSpy = vi.spyOn(Logger.prototype, "error").mockImplementation(() => {});

      const attempt = guard.canActivate(contextFor(handler, bearer()));

      await expect(attempt).rejects.toBeInstanceOf(InternalServerErrorException);
      await expect(attempt).rejects.toMatchObject({ response: { code: "internal_error" } });
      expect(errorSpy).toHaveBeenCalledWith(
        `Route without access metadata: TestController.${handler}`,
      );
      expect(sessions.find).not.toHaveBeenCalled();
    },
  );

  it("lets a public route through without a session", async () => {
    await expect(guard.canActivate(contextFor("open", { headers: {} }))).resolves.toBe(true);
    expect(sessions.find).not.toHaveBeenCalled();
  });
});

describe("SessionGuard: session", () => {
  it.each([
    ["no header", { headers: {} }],
    ["another scheme", { headers: { authorization: `Basic ${TOKEN}` } }],
    ["a short token", bearer("A".repeat(42))],
    ["a long token", bearer("A".repeat(44))],
    ["a token with invalid characters", bearer(`${"A".repeat(42)}=`)],
    ["two tokens", { headers: { authorization: `Bearer ${TOKEN} ${TOKEN}` } }],
  ])("answers 401 for %s without going to the database", async (_label, request) => {
    const attempt = guard.canActivate(contextFor("anyone", request));

    await expect(attempt).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(attempt).rejects.toMatchObject({ response: { code: "unauthorized" } });
    expect(sessions.find).not.toHaveBeenCalled();
  });

  it("answers 401 for an unknown session", async () => {
    found = null;

    await expect(guard.canActivate(contextFor("anyone", bearer()))).rejects.toMatchObject({
      response: { code: "unauthorized" },
    });
    expect(sessions.find).toHaveBeenCalledWith(TOKEN);
  });

  it("puts the session and the user on the request", async () => {
    const request = bearer();

    await expect(guard.canActivate(contextFor("anyone", request))).resolves.toBe(true);
    expect(request.auth).toEqual({ sessionId: "session-1", user: DRIVER });
    expect(sessions.renew).not.toHaveBeenCalled();
  });

  it("waits for the renewal before letting the request through", async () => {
    found = { sessionId: "session-1", needsRenewal: true, banned: false, user: DRIVER };

    await guard.canActivate(contextFor("anyone", bearer()));
    events.push("allowed");

    expect(sessions.renew).toHaveBeenCalledWith("session-1");
    expect(events).toEqual(["renewed", "allowed"]);
  });

  it("AC-17.1 records the device headers of an authenticated request", async () => {
    const installationId = "2b3c4d5e-6f7a-4b8c-9d0e-2f3a4b5c6d7e";
    const request: AuthenticatedRequest = {
      headers: {
        authorization: `Bearer ${TOKEN}`,
        "x-installation-id": installationId,
        "x-app-platform": "ios",
        "x-app-version": "1.2.3",
        "x-os-version": "17.4",
      },
    };

    await expect(guard.canActivate(contextFor("anyone", request))).resolves.toBe(true);
    expect(devices.recordOnRequest).toHaveBeenCalledWith(DRIVER.id, {
      installationId,
      platform: "ios",
      appVersion: "1.2.3",
      osVersion: "17.4",
    });
  });

  it("AC-17.1 does not record anything when the headers are absent or invalid", async () => {
    const request: AuthenticatedRequest = {
      headers: { authorization: `Bearer ${TOKEN}`, "x-installation-id": "not-a-uuid" },
    };

    await expect(guard.canActivate(contextFor("anyone", request))).resolves.toBe(true);
    expect(devices.recordOnRequest).toHaveBeenCalledWith(DRIVER.id, null);
  });

  it("answers 403 account_banned for a banned account without renewing", async () => {
    found = { sessionId: "session-1", needsRenewal: true, banned: true, user: DRIVER };

    const attempt = guard.canActivate(contextFor("anyone", bearer()));

    await expect(attempt).rejects.toBeInstanceOf(ForbiddenException);
    await expect(attempt).rejects.toMatchObject({ response: { code: "account_banned" } });
    expect(sessions.renew).not.toHaveBeenCalled();
  });
});

describe("SessionGuard: roles", () => {
  it("answers 403 forbidden to a driver on a shipper route", async () => {
    const attempt = guard.canActivate(contextFor("shippersOnly", bearer()));

    await expect(attempt).rejects.toBeInstanceOf(ForbiddenException);
    await expect(attempt).rejects.toMatchObject({ response: { code: "forbidden" } });
  });

  it("lets a shipper through on a shipper route", async () => {
    found = {
      sessionId: "session-2",
      needsRenewal: false,
      banned: false,
      user: { ...DRIVER, role: "shipper" },
    };

    await expect(guard.canActivate(contextFor("shippersOnly", bearer()))).resolves.toBe(true);
  });
});
