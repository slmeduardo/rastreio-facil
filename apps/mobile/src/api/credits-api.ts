import { type ShipperCredits, shipperCreditsSchema } from "@rastreio/shared";
import type { ApiClient, ApiResult, RequestScope } from "./client";

// The shipper's credits, in the account scope.

const inScope = (scope: RequestScope) => ({ auth: { token: scope.token }, signal: scope.signal });

export function getCredits(
  api: ApiClient,
  scope: RequestScope,
): Promise<ApiResult<ShipperCredits>> {
  return api.request({
    method: "GET",
    path: "/credits",
    response: shipperCreditsSchema,
    ...inScope(scope),
  });
}
