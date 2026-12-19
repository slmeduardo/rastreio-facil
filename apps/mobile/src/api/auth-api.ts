import {
  type AccountDeletionRequest,
  type AccountExport,
  type AuthResponse,
  type AuthUser,
  accountExportSchema,
  authResponseSchema,
  authUserSchema,
  type EmailVerificationConfirm,
  type LoginRequest,
  type MeResponse,
  meResponseSchema,
  type PasswordResetConfirm,
  type PasswordResetRequest,
  type SignupRequest,
  type UpdateNameRequest,
  type UpdateNotificationPreferenceRequest,
} from "@rastreio/shared";
import type { ApiClient, ApiResult, RequestScope } from "./client";

// One function per route, typed by the shared schemas. Plans 0010-0018 append theirs.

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

/** Asks for a new password link (plan 0016): always a `202` without a body, account or not. */
export function requestPasswordReset(
  api: ApiClient,
  body: PasswordResetRequest,
): Promise<ApiResult<undefined>> {
  return api.request({
    method: "POST",
    path: "/auth/password-reset/request",
    body,
    response: null,
    auth: false,
  });
}

/**
 * Asks for an email verification link (plan 0017; driver only): a `202` without a body, also when
 * the account is already verified. In the account scope; a `401` goes through the store's
 * "session expired" path, which adopts a newer session of another tab or ends this one.
 */
export function requestEmailVerification(
  api: ApiClient,
  scope: RequestScope,
): Promise<ApiResult<undefined>> {
  return api.request({
    method: "POST",
    path: "/auth/email-verification/request",
    response: null,
    auth: { token: scope.token },
    signal: scope.signal,
  });
}

/**
 * Confirms the email of a link (plan 0017): a `204`. Public: the link's token is the credential, so
 * it never goes with `Authorization`, also signed in.
 */
export function confirmEmailVerification(
  api: ApiClient,
  body: EmailVerificationConfirm,
): Promise<ApiResult<undefined>> {
  return api.request({
    method: "POST",
    path: "/auth/email-verification/confirm",
    body,
    response: null,
    auth: false,
  });
}

/**
 * Deletes the signed-in account (plan 0018): a `204`, and every session of the account is gone.
 * Irreversible, so it is never cancelled midway: no `signal` (the screen checks the account after).
 * The client's 15 s timeout still applies. A `401` goes through the store's "session expired" path.
 */
export function deleteAccount(
  api: ApiClient,
  token: string,
  body: AccountDeletionRequest,
): Promise<ApiResult<undefined>> {
  return api.request({
    method: "POST",
    path: "/auth/account/delete",
    body,
    response: null,
    auth: { token },
  });
}

export function me(api: ApiClient): Promise<ApiResult<MeResponse>> {
  return api.request({ method: "GET", path: "/auth/me", response: meResponseSchema, auth: true });
}

/** `PATCH /auth/me` (AC-03.3, ADR 0056): the new name of the account, in its scope. */
export function updateName(
  api: ApiClient,
  scope: RequestScope,
  body: UpdateNameRequest,
): Promise<ApiResult<MeResponse>> {
  return api.request({
    method: "PATCH",
    path: "/auth/me",
    body,
    response: meResponseSchema,
    auth: { token: scope.token },
    signal: scope.signal,
  });
}

/** `PATCH /auth/account/notifications` (part 08; AC-08.5): e-mail notifications preference. */
export function updateNotifications(
  api: ApiClient,
  scope: RequestScope,
  body: UpdateNotificationPreferenceRequest,
): Promise<ApiResult<AuthUser>> {
  return api.request({
    method: "PATCH",
    path: "/auth/account/notifications",
    body,
    response: authUserSchema,
    auth: { token: scope.token },
    signal: scope.signal,
  });
}

/** `GET /auth/account/export` (plan 0010, rule 13; AC-10.5): everything the account holds about itself. */
export function exportAccount(
  api: ApiClient,
  scope: RequestScope,
): Promise<ApiResult<AccountExport>> {
  return api.request({
    method: "GET",
    path: "/auth/account/export",
    response: accountExportSchema,
    auth: { token: scope.token },
    signal: scope.signal,
  });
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
