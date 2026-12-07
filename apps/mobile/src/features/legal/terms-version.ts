/** How a terms version is shown: `"draft"` until the reviewed text is published. */
export function termsVersionLabel(version: string): string {
  return version === "draft" ? "provisória (draft)" : version;
}
