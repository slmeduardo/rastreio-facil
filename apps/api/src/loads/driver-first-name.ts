const TITLES = new Set(["sr", "sra", "dr", "dra", "srta"]);
/** A name word: letters (Unicode), apostrophes and hyphens, with at least one letter. */
const NAME_WORD = /^(?=.*\p{L})[\p{L}'’-]+$/u;

/**
 * First name of the driver's account name (ADR 0029): the first whitespace-separated word made
 * only of letters, apostrophes and hyphens, skipping common titles with or without a dot.
 * Returns null when there is none.
 */
export function driverFirstName(name: string | null): string | null {
  if (name === null) return null;
  for (const word of name.trim().split(/\s+/)) {
    if (word === "") continue;
    const bare = word.endsWith(".") ? word.slice(0, -1) : word;
    if (TITLES.has(bare.toLowerCase())) continue;
    if (NAME_WORD.test(word)) return word;
  }
  return null;
}
