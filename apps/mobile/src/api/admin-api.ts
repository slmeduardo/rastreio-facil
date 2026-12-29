import {
  type AdminActionsResponse,
  type AdminBanResponse,
  type AdminCashReconciliationsResponse,
  type AdminFraudFlagKind,
  type AdminFraudFlagsResponse,
  type AdminLoadDetailResponse,
  type AdminLoadPointsResponse,
  type AdminLoginRequest,
  type AdminLoginResponse,
  type AdminLoginVerifyRequest,
  type AdminMe,
  type AdminPasswordResetResponse,
  type AdminReasonRequest,
  type AdminReceiptResponse,
  type AdminRevealRequest,
  type AdminRevealResponse,
  type AdminUnbanDeviceResponse,
  type AdminUserDetailResponse,
  type AdminUserSearchResponse,
  type AdminVerifyResponse,
  adminActionsResponseSchema,
  adminBanResponseSchema,
  adminCashReconciliationsResponseSchema,
  adminFraudFlagsResponseSchema,
  adminLoadDetailResponseSchema,
  adminLoadPointsResponseSchema,
  adminLoginResponseSchema,
  adminMeSchema,
  adminPasswordResetResponseSchema,
  adminReceiptResponseSchema,
  adminRevealResponseSchema,
  adminUnbanDeviceResponseSchema,
  adminUserDetailResponseSchema,
  adminUserSearchResponseSchema,
  adminVerifyResponseSchema,
  type CreateMoneyRequest,
  type DecideMoneyRequest,
  type MoneyRequest,
  type MoneyRequestListResponse,
  moneyRequestListResponseSchema,
  moneyRequestSchema,
  type ReasonRequiredRequest,
} from "@rastreio/shared";
import type { ApiClient, ApiResult } from "./client";

// Support panel routes (part 12): every call is typed by the shared schemas and sends the admin
// token in x-admin-session (except login and verification). A 401 clears the panel session.

const adminSession = (token: string) => ({ auth: false as const, adminToken: token });

export function login(
  api: ApiClient,
  body: AdminLoginRequest,
): Promise<ApiResult<AdminLoginResponse>> {
  return api.request({
    method: "POST",
    path: "/admin/login",
    body,
    response: adminLoginResponseSchema,
    auth: false,
  });
}

export function verifyLogin(
  api: ApiClient,
  body: AdminLoginVerifyRequest,
): Promise<ApiResult<AdminVerifyResponse>> {
  return api.request({
    method: "POST",
    path: "/admin/login/verify",
    body,
    response: adminVerifyResponseSchema,
    auth: false,
  });
}

export function logout(api: ApiClient, token: string): Promise<ApiResult<undefined>> {
  return api.request({
    method: "POST",
    path: "/admin/logout",
    response: null,
    sessionExpiry: "return",
    ...adminSession(token),
  });
}

export function searchUsers(
  api: ApiClient,
  token: string,
  query: string,
): Promise<ApiResult<AdminUserSearchResponse>> {
  return api.request({
    method: "POST",
    path: "/admin/users/search",
    body: { query },
    response: adminUserSearchResponseSchema,
    ...adminSession(token),
  });
}

export function getUser(
  api: ApiClient,
  token: string,
  id: string,
): Promise<ApiResult<AdminUserDetailResponse>> {
  return api.request({
    method: "GET",
    path: `/admin/users/${encodeURIComponent(id)}`,
    response: adminUserDetailResponseSchema,
    ...adminSession(token),
  });
}

export function getLoad(
  api: ApiClient,
  token: string,
  id: string,
): Promise<ApiResult<AdminLoadDetailResponse>> {
  return api.request({
    method: "GET",
    path: `/admin/loads/${encodeURIComponent(id)}`,
    response: adminLoadDetailResponseSchema,
    ...adminSession(token),
  });
}

export function loadPoints(
  api: ApiClient,
  token: string,
  id: string,
  body: AdminReasonRequest,
): Promise<ApiResult<AdminLoadPointsResponse>> {
  return api.request({
    method: "POST",
    path: `/admin/loads/${encodeURIComponent(id)}/points`,
    body,
    response: adminLoadPointsResponseSchema,
    ...adminSession(token),
  });
}

export function loadReceipt(
  api: ApiClient,
  token: string,
  id: string,
  body: AdminReasonRequest,
): Promise<ApiResult<AdminReceiptResponse>> {
  return api.request({
    method: "POST",
    path: `/admin/loads/${encodeURIComponent(id)}/receipt`,
    body,
    response: adminReceiptResponseSchema,
    ...adminSession(token),
  });
}

export function revealField(
  api: ApiClient,
  token: string,
  id: string,
  body: AdminRevealRequest,
): Promise<ApiResult<AdminRevealResponse>> {
  return api.request({
    method: "POST",
    path: `/admin/users/${encodeURIComponent(id)}/reveal`,
    body,
    response: adminRevealResponseSchema,
    ...adminSession(token),
  });
}

export function banUser(
  api: ApiClient,
  token: string,
  id: string,
  body: AdminReasonRequest,
): Promise<ApiResult<AdminBanResponse>> {
  return api.request({
    method: "POST",
    path: `/admin/users/${encodeURIComponent(id)}/ban`,
    body,
    response: adminBanResponseSchema,
    ...adminSession(token),
  });
}

export function releaseCpf(
  api: ApiClient,
  token: string,
  id: string,
  body: AdminReasonRequest,
): Promise<ApiResult<undefined>> {
  return api.request({
    method: "POST",
    path: `/admin/users/${encodeURIComponent(id)}/release-cpf`,
    body,
    response: null,
    ...adminSession(token),
  });
}

export function unbanDevice(
  api: ApiClient,
  token: string,
  id: string,
  shortId: string,
  body: AdminReasonRequest,
): Promise<ApiResult<AdminUnbanDeviceResponse>> {
  return api.request({
    method: "POST",
    path: `/admin/users/${encodeURIComponent(id)}/devices/${encodeURIComponent(shortId)}/unban`,
    body,
    response: adminUnbanDeviceResponseSchema,
    ...adminSession(token),
  });
}

export function passwordReset(
  api: ApiClient,
  token: string,
  id: string,
  body: AdminReasonRequest,
): Promise<ApiResult<AdminPasswordResetResponse>> {
  return api.request({
    method: "POST",
    path: `/admin/users/${encodeURIComponent(id)}/password-reset`,
    body,
    response: adminPasswordResetResponseSchema,
    ...adminSession(token),
  });
}

export function fraudFlags(
  api: ApiClient,
  token: string,
  kind?: AdminFraudFlagKind,
): Promise<ApiResult<AdminFraudFlagsResponse>> {
  const query = kind === undefined ? "" : `?kind=${encodeURIComponent(kind)}`;
  return api.request({
    method: "GET",
    path: `/admin/fraud-flags${query}`,
    response: adminFraudFlagsResponseSchema,
    ...adminSession(token),
  });
}

export function cashReconciliations(
  api: ApiClient,
  token: string,
): Promise<ApiResult<AdminCashReconciliationsResponse>> {
  return api.request({
    method: "GET",
    path: "/admin/cash-reconciliations",
    response: adminCashReconciliationsResponseSchema,
    ...adminSession(token),
  });
}

export function actions(api: ApiClient, token: string): Promise<ApiResult<AdminActionsResponse>> {
  return api.request({
    method: "GET",
    path: "/admin/actions",
    response: adminActionsResponseSchema,
    ...adminSession(token),
  });
}

export function me(api: ApiClient, token: string): Promise<ApiResult<AdminMe>> {
  return api.request({
    method: "GET",
    path: "/admin/me",
    response: adminMeSchema,
    ...adminSession(token),
  });
}

export function moneyRequests(
  api: ApiClient,
  token: string,
): Promise<ApiResult<MoneyRequestListResponse>> {
  return api.request({
    method: "GET",
    path: "/admin/money-requests",
    response: moneyRequestListResponseSchema,
    ...adminSession(token),
  });
}

export function createMoneyRequest(
  api: ApiClient,
  token: string,
  body: CreateMoneyRequest,
): Promise<ApiResult<MoneyRequest>> {
  return api.request({
    method: "POST",
    path: "/admin/money-requests",
    body,
    response: moneyRequestSchema,
    ...adminSession(token),
  });
}

export function approveMoneyRequest(
  api: ApiClient,
  token: string,
  id: string,
  body: DecideMoneyRequest,
): Promise<ApiResult<MoneyRequest>> {
  return api.request({
    method: "POST",
    path: `/admin/money-requests/${encodeURIComponent(id)}/approve`,
    body,
    response: moneyRequestSchema,
    ...adminSession(token),
  });
}

export function rejectMoneyRequest(
  api: ApiClient,
  token: string,
  id: string,
  body: ReasonRequiredRequest,
): Promise<ApiResult<MoneyRequest>> {
  return api.request({
    method: "POST",
    path: `/admin/money-requests/${encodeURIComponent(id)}/reject`,
    body,
    response: moneyRequestSchema,
    ...adminSession(token),
  });
}

export function cancelMoneyRequest(
  api: ApiClient,
  token: string,
  id: string,
  body: ReasonRequiredRequest,
): Promise<ApiResult<MoneyRequest>> {
  return api.request({
    method: "POST",
    path: `/admin/money-requests/${encodeURIComponent(id)}/cancel`,
    body,
    response: moneyRequestSchema,
    ...adminSession(token),
  });
}

export function executeMoneyRequest(
  api: ApiClient,
  token: string,
  id: string,
): Promise<ApiResult<MoneyRequest>> {
  return api.request({
    method: "POST",
    path: `/admin/money-requests/${encodeURIComponent(id)}/execute`,
    response: moneyRequestSchema,
    ...adminSession(token),
  });
}
