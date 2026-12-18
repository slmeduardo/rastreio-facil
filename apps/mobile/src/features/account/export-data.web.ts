import type { AccountExport } from "@rastreio/shared";

/** `rastreio-facil-dados-AAAA-MM-DD.json`, with the local date of the download (plan 0010). */
function exportFileName(now: Date): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `rastreio-facil-dados-${year}-${month}-${day}.json`;
}

/**
 * Downloads the account's data as a JSON file in the browser (plan 0010, rule 13; AC-10.5): a
 * Blob behind a temporary object URL and a link, removed at once and revoked before returning.
 */
export async function saveAccountExport(data: AccountExport): Promise<void> {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = exportFileName(new Date());
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
