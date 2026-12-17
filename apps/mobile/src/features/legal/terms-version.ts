/** How a terms version is shown: `"draft"` until plan 0023 publishes the text. */
export function termsVersionLabel(version: string): string {
  return version === "draft" ? "provisória (draft)" : version;
}
