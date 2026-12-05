import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { THROTTLE_RULES, type ThrottleScope } from "./auth.constants.js";

/**
 * Keys of the attempt counters (decision 2 of plan 0004). No Nest here: the test globalSetup imports
 * this file.
 */

/** Shared (and so restrictive) bucket for a client address that is not an IP. */
export const INVALID_IP_KEY = "invalid";

/** Who an attempt comes from. `email` is already normalized by `emailSchema`. */
export interface ThrottleSubject {
  email: string;
  ip: string;
}

/**
 * The IP part of a key: IPv4 as is; an IPv4-mapped IPv6 (`::ffff:1.2.3.4`) as its IPv4; any other
 * IPv6 as its /64 prefix (whoever has one IPv6 address usually controls the whole /64), in lowercase
 * hex without leading zeros, e.g. `2001:db8:a:b::/64`. Anything else is `INVALID_IP_KEY`.
 */
export function ipThrottleKey(ip: string): string {
  if (isIP(ip) === 4) return ip;
  if (isIP(ip) !== 6) return INVALID_IP_KEY;
  const groups = ipv6Groups(ip.toLowerCase().split("%")[0] ?? "");
  if (groups === undefined) return INVALID_IP_KEY;
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    const [high = 0, low = 0] = groups.slice(6);
    return [high >> 8, high & 0xff, low >> 8, low & 0xff].join(".");
  }
  return `${groups
    .slice(0, 4)
    .map((group) => group.toString(16))
    .join(":")}::/64`;
}

/** The eight 16-bit groups of a valid IPv6 address (`::` expanded, a dotted IPv4 tail split). */
function ipv6Groups(address: string): number[] | undefined {
  const [head = "", tail, ...rest] = address.split("::");
  if (rest.length > 0) return undefined;
  const headGroups = parseGroups(head);
  const tailGroups = tail === undefined ? [] : parseGroups(tail);
  if (headGroups === undefined || tailGroups === undefined) return undefined;
  const missing = 8 - headGroups.length - tailGroups.length;
  if (tail === undefined ? missing !== 0 : missing < 1) return undefined;
  return [...headGroups, ...Array<number>(missing).fill(0), ...tailGroups];
}

function parseGroups(part: string): number[] | undefined {
  if (part === "") return [];
  const groups: number[] = [];
  for (const piece of part.split(":")) {
    if (isIP(piece) === 4) {
      const [a = 0, b = 0, c = 0, d = 0] = piece.split(".").map(Number);
      groups.push((a << 8) | b, (c << 8) | d);
    } else if (/^[0-9a-f]{1,4}$/.test(piece)) {
      groups.push(Number.parseInt(piece, 16));
    } else {
      return undefined;
    }
  }
  return groups;
}

/** The normalized value a scope counts: the IP part, the email, or both. */
export function throttleSubjectValue(scope: ThrottleScope, subject: ThrottleSubject): string {
  switch (THROTTLE_RULES[scope].kind) {
    case "ip":
      return ipThrottleKey(subject.ip);
    case "email":
      return subject.email;
    case "email_ip":
      return `${subject.email}\0${ipThrottleKey(subject.ip)}`;
  }
}

/**
 * `HMAC-SHA256(secret, scope + "\0" + value)` in lowercase hex. With the secret, neither the email
 * nor the IP can be recovered by brute force (2^32 IPv4 addresses would take seconds with a plain
 * sha256), and the scope inside the HMAC keeps the rows of different scopes from being linked.
 */
export function throttleKeyHash(
  secret: string,
  scope: ThrottleScope,
  subject: ThrottleSubject,
): string {
  return createHmac("sha256", secret)
    .update(`${scope}\0${throttleSubjectValue(scope, subject)}`)
    .digest("hex");
}
