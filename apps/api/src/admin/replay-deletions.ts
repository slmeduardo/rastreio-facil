import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { ConfigService } from "@nestjs/config";
import { eraseAccountLocked, findDeletionBlocker } from "../auth/account-deletion.service.js";
import {
  extractDeletedIds,
  formatReplayLine,
  formatReplayTotals,
  MAX_REPLAY_IDS,
  type ReplayDeps,
  type ReplayResult,
  replayAccount,
  replayExitCode,
} from "../auth/deletion-replay.js";
import { describeError } from "../common/safe-exception.filter.js";
import type { Env } from "../config/env.js";
import { type Database, DatabaseService } from "../db/database.service.js";
import { DriverWalletService } from "../payments/driver-wallet.service.js";
import { ShipperCreditService } from "../payments/shipper-credit.service.js";

/** Errors raised by the command itself: their message is written here and safe to print. */
export class ReplayDeletionsError extends Error {}

/** Safe database label for the output: host and database name only, never user or password. */
export function formatDatabaseLabel(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  return `${url.hostname}/${url.pathname.replace(/^\/+/, "")}`;
}

/**
 * Reads the log line by line from the stream and collects the distinct deleted ids in order.
 * Standard input can be large, so it is never loaded into one string.
 */
export async function readDeletedIds(input: NodeJS.ReadableStream): Promise<Set<string>> {
  const ids = new Set<string>();
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      for (const id of extractDeletedIds(line)) ids.add(id);
    }
  } finally {
    lines.close();
  }
  return ids;
}

/**
 * The real command wiring: the same shared blocker and erase functions the normal deletion uses,
 * with the money services of the database connection.
 */
export function buildReplayDeps(
  db: Database,
  credit: ShipperCreditService,
  wallet: DriverWalletService,
): ReplayDeps {
  return {
    db,
    findBlocker: (executor, user) => findDeletionBlocker(executor, user, wallet),
    balanceCents: async (executor, userId) =>
      (await credit.balance(executor, userId)) + (await wallet.total(executor, userId)),
    eraseLocked: (executor, userId) => eraseAccountLocked(executor, userId, { credit, wallet }),
  };
}

export interface ReplayCommandOptions {
  dryRun: boolean;
  allowEmpty?: boolean;
  /** Safe `<host>/<dbname>` label from `formatDatabaseLabel`. */
  database: string;
  write: (line: string) => void;
}

/**
 * Replays every distinct id, printing first `database=` and `ids=`, then one line per account and
 * the totals line. Returns 1 when any account was blocked or failed, 2 when no ids were read
 * without `allowEmpty`, and 0 otherwise. More than MAX_REPLAY_IDS distinct ids fails before any
 * output or account is touched.
 */
export async function runReplayDeletions(
  deps: ReplayDeps,
  ids: Iterable<string>,
  { dryRun, allowEmpty = false, database, write }: ReplayCommandOptions,
): Promise<number> {
  const distinctIds = new Set(ids);
  if (distinctIds.size > MAX_REPLAY_IDS) {
    throw new ReplayDeletionsError(
      `too many distinct ids in the log: ${distinctIds.size} (max ${MAX_REPLAY_IDS})`,
    );
  }
  write(`database=${database}\n`);
  write(`ids=${distinctIds.size}\n`);
  if (distinctIds.size === 0 && !allowEmpty) {
    write(
      "replay: no account deletion lines found in the log; pass --allow-empty to accept an empty log\n",
    );
    return 2;
  }
  const results: ReplayResult[] = [];
  for (const id of distinctIds) {
    const result = await replayAccount(deps, id, { dryRun });
    write(`${formatReplayLine(id, result)}\n`);
    results.push(result);
  }
  write(`${formatReplayTotals(results, dryRun)}\n`);
  return replayExitCode(results);
}

/**
 * Server-only command to replay account deletions after a backup restore (part 18):
 * `pnpm --filter @rastreio/api deletions:replay [--dry-run] [--allow-empty]`
 * The log enters through standard input, read line by line. It builds only the database
 * connection, the money services and the shared erase step (no AppModule, HTTP, mailer or periodic
 * tasks). Never prints email, name, CPF, database user or password.
 */
async function main(): Promise<void> {
  await import("../load-env.js");
  let dryRun: boolean;
  let allowEmpty: boolean;
  try {
    const { values } = parseArgs({
      options: {
        "dry-run": { type: "boolean" },
        "allow-empty": { type: "boolean" },
      },
      strict: true,
    });
    dryRun = values["dry-run"] ?? false;
    allowEmpty = values["allow-empty"] ?? false;
  } catch {
    throw new ReplayDeletionsError("usage: deletions:replay [--dry-run] [--allow-empty]");
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new ReplayDeletionsError("DATABASE_URL is required");
  let database: string;
  try {
    database = formatDatabaseLabel(databaseUrl);
  } catch {
    throw new ReplayDeletionsError("DATABASE_URL is not a valid URL");
  }
  const ids = await readDeletedIds(process.stdin);

  const databaseService = new DatabaseService(
    new ConfigService<Env, true>({ DATABASE_URL: databaseUrl }),
  );
  try {
    const credit = new ShipperCreditService(databaseService);
    const wallet = new DriverWalletService();
    const exitCode = await runReplayDeletions(
      buildReplayDeps(databaseService.db, credit, wallet),
      ids,
      { dryRun, allowEmpty, database, write: (line) => process.stdout.write(line) },
    );
    process.exitCode = exitCode;
  } finally {
    await databaseService.onApplicationShutdown();
  }
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  main().catch((error: unknown) => {
    const message = error instanceof ReplayDeletionsError ? error.message : describeError(error);
    process.stderr.write(`deletions:replay failed: ${message}\n`);
    process.exitCode = 1;
  });
}
