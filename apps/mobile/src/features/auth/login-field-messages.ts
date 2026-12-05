import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@rastreio/shared";
import type { FieldMessages } from "@/api/field-errors";

export type LoginField = "email" | "password";

/** Texts under the login fields (plan 0010, decision 2). */
export const loginFieldMessages: FieldMessages<LoginField> = {
  email: () => "Digite um e-mail válido.",
  password: (issue) => {
    if (issue === null) {
      return "Confira a senha.";
    }
    if (issue.code === "too_small" && issue.minimum === 1) {
      return "Digite a senha.";
    }
    // At login the only too_big is going past the maximum; the text holds either way.
    return `A senha precisa ter de ${PASSWORD_MIN_LENGTH} a ${PASSWORD_MAX_LENGTH} caracteres.`;
  },
};
