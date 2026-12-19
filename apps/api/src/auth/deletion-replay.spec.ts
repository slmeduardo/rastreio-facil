import { describe, expect, it } from "vitest";
import { DELETION_LOG_PATTERN, extractDeletedIds } from "./deletion-replay.js";

const FIRST = "11111111-1111-4111-8111-111111111111";
const SECOND = "22222222-2222-4222-8222-222222222222";
const REPLAYED = "33333333-3333-4333-8333-333333333333";
const UPPERCASE = "ABCDEF12-3456-4789-8ABC-DEF012345678";

describe("extractDeletedIds (AC-18.1)", () => {
  it("reads only account deleted lowercase uuids, unique and in order (AC-18.1)", () => {
    const log = [
      `[Nest] 1 - 12/19/2026, 10:00:00 AM LOG [AccountDeletionService] account deleted ${FIRST}`,
      JSON.stringify({ level: "log", message: `account deleted ${SECOND}` }),
      `[Nest] 2 - 12/19/2026, 10:00:01 AM LOG [DeletionReplay] account deletion replayed ${REPLAYED}`,
      JSON.stringify({ msg: `account deletion replayed ${REPLAYED}` }),
      `account deleted ${UPPERCASE}`,
      `account deleted ${FIRST}`,
      "account deleted not-a-uuid",
      "account deleted 11111111-1111-4111-8111-11111111111",
      "account deleted_11111111-1111-4111-8111-111111111111",
    ].join("\n");

    expect(extractDeletedIds(log)).toEqual([FIRST, SECOND]);
  });

  it("keeps no state between calls and returns nothing when no line matches (AC-18.1)", () => {
    DELETION_LOG_PATTERN.lastIndex = 10;
    const log = `account deleted ${FIRST}\naccount deletion replayed ${REPLAYED}\n`;

    expect(extractDeletedIds(log)).toEqual([FIRST]);
    expect(extractDeletedIds(`account deletion replayed ${REPLAYED}`)).toEqual([]);
    expect(extractDeletedIds(`account deleted ${UPPERCASE}`)).toEqual([]);
  });

  it("also reads the phrase inside a provider JSON message field (AC-18.1)", () => {
    const log = `{"time":"2026-12-19T10:00:00Z","severity":"INFO","message":"account deleted ${SECOND}"}`;

    expect(extractDeletedIds(log)).toEqual([SECOND]);
  });
});
