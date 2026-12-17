import {
  type AuthResponse,
  authResponseSchema,
  type LoginRequest,
  type MeResponse,
  meResponseSchema,
  type PasswordResetConfirm,
  type SignupRequest,
} from "@rastreio/shared";
import type { ApiClient, ApiResult } from "./client";

// One function per route, typed by the shared schemas. Plans 0010-0016 append theirs.

export function login(api: ApiClient, body: LoginRequest): Promise<ApiResult<AuthResponse>> {
  return api.request({
    method: "POST",
    path: "/auth/login",
    body,
    response: authResponseSchema,
    auth: false,
  });
}

export function signup(api: ApiClient, body: SignupRequest): Promise<ApiResult<AuthResponse>> {
  return api.request({
    method: "POST",
    path: "/auth/signup",
    body,
    response: authResponseSchema,
    auth: false,
  });
}

/** The new password of an email link (plan 0015); signs in like the login. */
export function confirmPasswordReset(
  api: ApiClient,
  body: PasswordResetConfirm,
): Promise<ApiResult<AuthResponse>> {
  return api.request({
    method: "POST",
    path: "/auth/password-reset/confirm",
    body,
    response: authResponseSchema,
    auth: false,
  });
}

export function me(api: ApiClient): Promise<ApiResult<MeResponse>> {
  return api.request({ method: "GET", path: "/auth/me", response: meResponseSchema, auth: true });
}

/** Sent after the device is cleared, with the captured token; a `401` here never ends anything. */
export function logout(api: ApiClient, token: string): Promise<ApiResult<undefined>> {
  return api.request({
    method: "POST",
    path: "/auth/logout",
    response: null,
    auth: { token },
    sessionExpiry: "return",
  });
}
