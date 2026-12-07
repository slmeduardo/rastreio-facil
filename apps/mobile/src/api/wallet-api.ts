import {
  type SetPixKeyRequest,
  type Wallet,
  type WithdrawalRequest,
  walletSchema,
} from "@rastreio/shared";
import type { ApiClient, ApiResult, RequestScope } from "./client";

// The wallet routes of the driver, all in the account scope.

const inScope = (scope: RequestScope) => ({ auth: { token: scope.token }, signal: scope.signal });

export function getWallet(api: ApiClient, scope: RequestScope): Promise<ApiResult<Wallet>> {
  return api.request({
    method: "GET",
    path: "/driver/wallet",
    response: walletSchema,
    ...inScope(scope),
  });
}

export function setPixKey(
  api: ApiClient,
  scope: RequestScope,
  body: SetPixKeyRequest,
): Promise<ApiResult<Wallet>> {
  return api.request({
    method: "POST",
    path: "/driver/wallet/pix-key",
    body,
    response: walletSchema,
    ...inScope(scope),
  });
}

export function withdraw(
  api: ApiClient,
  scope: RequestScope,
  body: WithdrawalRequest,
): Promise<ApiResult<Wallet>> {
  return api.request({
    method: "POST",
    path: "/driver/wallet/withdrawals",
    body,
    response: walletSchema,
    ...inScope(scope),
  });
}
