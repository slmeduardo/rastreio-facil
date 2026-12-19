import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
import { DatabaseService } from "../db/database.service.js";
import { DriverWalletService } from "../payments/driver-wallet.service.js";
import { ShipperCreditService } from "../payments/shipper-credit.service.js";

/** Errors raised by the command itself: their message is written here and safe to print. */
export class ReplayDeletionsError extends Error {}

export interface ReplayCommandOptions {
  dryRun: boolean;
  write: (line: string) => void;
}

/**
 * Replays every distinct id read from stdin, printing one line per account and the totals line.
 * Returns 1 when any account was blocked or failed, 0 otherwise. More than MAX_REPLAY_IDS distinct
 * ids fails before any account (or write) is touched.
 */
export async function runReplayDeletions(
  deps: ReplayDeps,
  logText: string,
  { dryRun, write }: ReplayCommandOptions,
): Promise<number> {
  const ids = extractDeletedIds(logText);
  if (ids.length > MAX_REPLAY_IDS) {
    throw new ReplayDeletionsError(
      `too many distinct ids in the log: ${ids.length} (max ${MAX_REPLAY_IDS})`,
    );
  }
  const results: ReplayResult[] = [];
  for (const id of ids) {
    const result = await replayAccount(deps, id, { dryRun });
    write(`${formatReplayLine(id, result)}\n`);
    results.push(result);
  }
  write(`${formatReplayTotals(results, dryRun)}\n`);
  return replayExitCode(results);
}

/**
 * Server-only command to replay account deletions after a backup restore (part 18):
 * `pnpm --filter @rastreio/api deletions:replay [--dry-run]`
 * The log enters through standard input. It builds only the database connection, the money services
 * and the shared erase step (no AppModule, HTTP, mailer or periodic tasks). Never prints email,
 * name or CPF.
 */
async function main(): Promise<void> {
  await import("../load-env.js");
  let dryRun: boolean;
  try {
    const { values } = parseArgs({
      options: { "dry-run": { type: "boolean" } },
      strict: true,
    });
    dryRun = values["dry-run"] ?? false;
  } catch {
    throw new ReplayDeletionsError("usage: deletions:replay [--dry-run]");
  }
  const logText = readFileSync(0, "utf8");
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new ReplayDeletionsError("DATABASE_URL is required");

  const database = new DatabaseService(new ConfigService<Env, true>({ DATABASE_URL: databaseUrl }));
  try {
    const credit = new ShipperCreditService(database);
    const wallet = new DriverWalletService();
    const exitCode = await runReplayDeletions(
      {
        db: database.db,
        findBlocker: (executor, user) => findDeletionBlocker(executor, user, wallet),
        eraseLocked: (executor, userId) => eraseAccountLocked(executor, userId, { credit, wallet }),
      },
      logText,
      { dryRun, write: (line) => process.stdout.write(line) },
    );
    process.exitCode = exitCode;
  } finally {
    await database.onApplicationShutdown();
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
