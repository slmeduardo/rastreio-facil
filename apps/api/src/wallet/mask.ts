import type { PixKeyType } from "@rastreio/shared";

/** Only the middle of the CPF, as on bank receipts. */
export const maskCpf = (cpf: string) => `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`;

/** Enough for the owner to recognize the key, never the key itself. */
export function maskPixKey(type: PixKeyType, key: string): string {
  switch (type) {
    case "cpf":
      return maskCpf(key);
    case "email": {
      const [local = "", domain = ""] = key.split("@");
      return `${local.slice(0, 1)}***@${domain}`;
    }
    case "phone":
      return `***${key.slice(-4)}`;
    case "random":
      return `***${key.slice(-4)}`;
  }
}
