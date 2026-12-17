import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@rastreio/shared";
import type { FieldMessages } from "@/api/field-errors";

/** The keys of `signupRequestSchema`. */
export type SignupField = "email" | "password" | "role" | "acceptedTermsVersion";

/** Texts under the signup fields (plan 0011, decision 7). */
export const signupFieldMessages: FieldMessages<SignupField> = {
  email: () => "Digite um e-mail válido.",
  password: (issue) => {
    if (issue === null) {
      return "Confira a senha.";
    }
    // An empty password is `too_small` too (minimum 8).
    if (issue.code === "too_big") {
      return `A senha pode ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`;
    }
    return `A senha precisa ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`;
  },
  role: () => "Escolha o tipo de conta.",
  acceptedTermsVersion: () => "Para criar a conta, aceite os termos.",
};
