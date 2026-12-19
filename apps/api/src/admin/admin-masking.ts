import type { PixKeyType } from "@rastreio/shared";

/**
 * Masking of personal data in the support panel (part 12; rule 12). The panel shows emails, CPFs
 * and Pix keys masked; revealing the clear value is a separate, reason-gated and logged action:
 * `ed***@gm***.com` keeps two characters of the local part and of the first domain label plus the
 * TLD. Never log the clear value.
 */
export function maskAdminEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  const at = normalized.lastIndexOf("@");
  if (at <= 0 || at === normalized.length - 1) return "***";
  const local = normalized.slice(0, at);
  const domain = normalized.slice(at + 1);
  const labels = domain.split(".").filter((label) => label.length > 0);
  const localMasked = `${local.slice(0, 2)}***`;
  const first = labels[0];
  if (first === undefined) return `${localMasked}@***`;
  if (labels.length === 1) return `${localMasked}@${first.slice(0, 2)}***`;
  const tld = labels.at(-1) ?? "";
  return `${localMasked}@${first.slice(0, 2)}***.${tld}`;
}

/** Keeps the middle of the CPF, as on bank receipts: `***.456.789-**`. */
export function maskAdminCpf(cpf: string): string {
  const digits = cpf.replace(/\D/g, "");
  return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
}

/** The Pix key masked by its type; an e-mail key follows the same rule as an account e-mail. */
export function maskAdminPixKey(type: PixKeyType, key: string): string {
  switch (type) {
    case "cpf":
      return maskAdminCpf(key);
    case "email":
      return maskAdminEmail(key);
    case "phone":
    case "random":
      return `***${key.slice(-4)}`;
  }
}
