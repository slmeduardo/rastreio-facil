import { describe, expect, it } from "vitest";
import { DELETION_LOG_PATTERN, extractDeletedIds } from "./deletion-replay.js";

const COLORED = "bacd8b20-3855-44ec-a911-9e8d483838af";
const FIRST = "11111111-1111-4111-8111-111111111111";
const SECOND = "22222222-2222-4222-8222-222222222222";
const REPLAYED = "33333333-3333-4333-8333-333333333333";
const UPPERCASE = "ABCDEF12-3456-4789-8ABC-DEF012345678";

const COLORED_NEST_LINE =
  "\x1b[32m[Nest] 12044  - \x1b[39m12/19/2026, 4:46:32 AM \x1b[32m    LOG\x1b[39m " +
  `\x1b[33m[AccountDeletionService] \x1b[39m\x1b[32maccount deleted ${COLORED}\x1b[39m`;

describe("extractDeletedIds (AC-18.1)", () => {
  it("reads ANSI-colored Nest lines, plain lines and JSON message strings, unique and in order (AC-18.1)", () => {
    const log = [
      COLORED_NEST_LINE,
      `[Nest] 1 - 12/19/2026, 10:00:00 AM LOG [AccountDeletionService] account deleted ${FIRST}`,
      JSON.stringify({
        level: "info",
        message: `[AccountDeletionService] account deleted ${SECOND}`,
      }),
      `[Nest] 1 - 12/19/2026, 10:00:01 AM LOG [AccountDeletionService] account deleted ${FIRST}`,
    ].join("\n");

    expect(extractDeletedIds(log)).toEqual([COLORED, FIRST, SECOND]);
  });

  it("ignores missing or different context, replayed phrases, uppercase and extended uuids (AC-18.1)", () => {
    const log = [
      `account deleted ${SECOND}`,
      `[AccountDeletion] account deleted ${SECOND}`,
      `[AccountDeletionService]  account deleted ${SECOND}`,
      `[Nest] 2 - 12/19/2026, 10:00:01 AM LOG [DeletionReplay] account deletion replayed ${REPLAYED}`,
      JSON.stringify({
        level: "info",
        message: `[AccountDeletionService] account deletion replayed ${REPLAYED}`,
      }),
      `[AccountDeletionService] account deleted ${UPPERCASE}`,
      `[AccountDeletionService] account deleted ${FIRST}a`,
      `[AccountDeletionService] account deleted ${FIRST}0`,
      `[AccountDeletionService] account deleted ${FIRST}-1`,
      `[AccountDeletionService] account deleted not-a-uuid`,
      `[AccountDeletionService] account deleted 11111111-1111-4111-8111-11111111111`,
      `[AccountDeletionService] account deleted_11111111-1111-4111-8111-111111111111`,
    ].join("\n");

    expect(extractDeletedIds(log)).toEqual([]);
  });

  it("keeps no state between calls and returns nothing when no line matches (AC-18.1)", () => {
    DELETION_LOG_PATTERN.lastIndex = 10;
    const log = `[AccountDeletionService] account deleted ${FIRST}\n[AccountDeletionService] account deletion replayed ${REPLAYED}\n`;

    expect(extractDeletedIds(log)).toEqual([FIRST]);
    expect(
      extractDeletedIds(`[AccountDeletionService] account deletion replayed ${REPLAYED}`),
    ).toEqual([]);
    expect(extractDeletedIds(`[AccountDeletionService] account deleted ${UPPERCASE}`)).toEqual([]);
  });
});
