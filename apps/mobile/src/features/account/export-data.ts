import type { AccountExport } from "@rastreio/shared";
import { Share } from "react-native";

/**
 * Shares the account's data through the system share sheet as JSON text (plan 0010, rule 13;
 * AC-10.5): no new dependency and no file, so Android and iOS both offer the app to send it.
 */
export async function saveAccountExport(data: AccountExport): Promise<void> {
  await Share.share({
    title: "Meus dados do Rastreio Fácil",
    message: JSON.stringify(data, null, 2),
  });
}
