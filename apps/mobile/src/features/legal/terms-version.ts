/** How a terms version is shown: `"draft"` until plan 0026 publishes the text. */
export function termsVersionLabel(version: string): string {
  return version === "draft" ? "provisória (draft)" : version;
}
