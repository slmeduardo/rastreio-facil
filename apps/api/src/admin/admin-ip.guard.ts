import { BlockList, isIP } from "node:net";
import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { ApiError } from "@rastreio/shared";
import type { Env } from "../config/env.js";
import type { AdminAuthenticatedRequest } from "./current-admin.decorator.js";

/** Empty outside production allows only this machine's loopback addresses. */
const LOOPBACK = ["127.0.0.1", "::1"] as const;

/**
 * Builds the IP block list from `ADMIN_ALLOWED_IPS` (part 12): IPs and CIDRs, IPv4 or IPv6. An empty
 * list allowed outside production means loopback only. Entries are already validated by env.ts.
 */
export function buildAdminIpBlockList(entries: readonly string[]): BlockList {
  const list = new BlockList();
  for (const item of entries.length > 0 ? entries : LOOPBACK) {
    const slash = item.indexOf("/");
    const address = slash === -1 ? item : item.slice(0, slash);
    const family = isIP(address);
    const type = family === 4 ? "ipv4" : "ipv6";
    if (slash === -1) list.addAddress(address, type);
    else list.addSubnet(address, Number(item.slice(slash + 1)), type);
  }
  return list;
}

function isAllowed(list: BlockList, ip: string): boolean {
  const bare = ip.split("%")[0] ?? "";
  if (isIP(bare) === 4) return list.check(bare, "ipv4");
  if (isIP(bare) !== 6) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(bare)?.[1];
  if (mapped !== undefined && list.check(mapped, "ipv4")) return true;
  return list.check(bare, "ipv6");
}

/**
 * First guard of every `/admin` route: the client IP (`request.ip`, which honors `TRUST_PROXY`) must
 * be in `ADMIN_ALLOWED_IPS`. Outside the list answers the same `404 not_found` as an unknown route,
 * so the panel is invisible from other places.
 */
@Injectable()
export class AdminIpGuard implements CanActivate {
  private list: BlockList | undefined;

  constructor(private readonly config: ConfigService<Env, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AdminAuthenticatedRequest>();
    this.list ??= buildAdminIpBlockList(this.config.get("ADMIN_ALLOWED_IPS", { infer: true }));
    if (isAllowed(this.list, request.ip ?? "")) return true;
    const body: ApiError = { code: "not_found" };
    throw new NotFoundException(body);
  }
}
