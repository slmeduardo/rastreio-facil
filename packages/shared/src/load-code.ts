import { z } from "zod";
import { RULES } from "./rules";

/** No 0/O, 1/I/L: characters that are easy to confuse when typing (section 5.2). */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** Normalizes user input: case-insensitive, ignores spaces and dashes. */
export function normalizeLoadCode(input: string): string {
  return input.replace(/[\s-]/g, "").toUpperCase();
}

export const loadCodeSchema = z
  .string()
  .transform(normalizeLoadCode)
  .refine(
    (code) =>
      code.length === RULES.CODE_LENGTH &&
      [...code].every((char) => CODE_ALPHABET.includes(char)),
    { message: "Invalid load code" },
  );
