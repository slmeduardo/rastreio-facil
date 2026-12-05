import { argon2, randomBytes, timingSafeEqual } from "node:crypto";
import { ConcurrencyLimiter } from "../common/concurrency-limiter.js";
import {
  ARGON2_LIMITS,
  ARGON2_PARAMS,
  ARGON2_SALT_BYTES,
  HASH_MAX_CONCURRENCY,
  HASH_MAX_QUEUE,
} from "./auth.constants.js";

/**
 * Password hashing with the Argon2id built into node:crypto (section 12: only the hash exists).
 * Stored in the standard PHC format, so the parameters travel with each hash:
 * `$argon2id$v=19$m=19456,t=2,p=1$<salt base64>$<hash base64>` (base64 without padding).
 */

const ARGON2_VERSION = 19;
const PHC_PATTERN =
  /^\$argon2id\$v=(\d+)\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

interface Argon2Cost {
  memory: number;
  passes: number;
  parallelism: number;
}

/**
 * Caps the hashes computed at once in this process (signup, login, the dummy hash and later plans):
 * memory and libuv threads stay bounded, and a full queue throws `CapacityExceededError` (503).
 */
export const hashLimiter = new ConcurrencyLimiter(HASH_MAX_CONCURRENCY, HASH_MAX_QUEUE);

function derive(password: string, salt: Buffer, cost: Argon2Cost, tagLength: number) {
  // Called through the exported object (never destructured or bound), so tests can spy on it.
  return hashLimiter.run(() => computeArgon2(password, salt, cost, tagLength));
}

function computeArgon2(password: string, salt: Buffer, cost: Argon2Cost, tagLength: number) {
  return new Promise<Buffer>((resolve, reject) => {
    argon2(
      "argon2id",
      {
        // NFKC: the same "ç" typed on different keyboards gives the same hash.
        message: password.normalize("NFKC"),
        nonce: salt,
        memory: cost.memory,
        passes: cost.passes,
        parallelism: cost.parallelism,
        tagLength,
      },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

function toBase64(buffer: Buffer): string {
  return buffer.toString("base64").replace(/=+$/, "");
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(ARGON2_SALT_BYTES);
  const hash = await derive(password, salt, ARGON2_PARAMS, ARGON2_PARAMS.tagLength);
  const { memory: m, passes: t, parallelism: p } = ARGON2_PARAMS;
  return `$argon2id$v=${ARGON2_VERSION}$m=${m},t=${t},p=${p}$${toBase64(salt)}$${toBase64(hash)}`;
}

/**
 * Checks `password` against a stored PHC hash, with the parameters read from the hash itself.
 * Anything that is not a sane Argon2id v19 hash returns `false` without computing anything.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const match = PHC_PATTERN.exec(stored);
  if (!match) return false;
  const [, version = "", m = "", t = "", p = "", saltB64 = "", hashB64 = ""] = match;
  const cost: Argon2Cost = { memory: Number(m), passes: Number(t), parallelism: Number(p) };
  if (
    Number(version) !== ARGON2_VERSION ||
    !withinLimits(cost.memory, 8 * cost.parallelism, ARGON2_LIMITS.memory) ||
    !withinLimits(cost.passes, 1, ARGON2_LIMITS.passes) ||
    !withinLimits(cost.parallelism, 1, ARGON2_LIMITS.parallelism)
  ) {
    return false;
  }
  const salt = Buffer.from(saltB64, "base64");
  const expected = Buffer.from(hashB64, "base64");
  if (salt.length < 8 || expected.length < 4) return false;
  const actual = await derive(password, salt, cost, expected.length);
  return timingSafeEqual(actual, expected);
}

function withinLimits(value: number, min: number, max: number): boolean {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

let dummyHash: Promise<string> | undefined;

/**
 * Hash of random bytes with the current parameters, created on first use and kept in memory.
 * Login checks unknown emails against it, so the response time does not reveal whether an email
 * exists, and it never drifts from the current cost.
 */
export function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(32).toString("base64")).catch((error: unknown) => {
    dummyHash = undefined;
    throw error;
  });
  return dummyHash;
}
