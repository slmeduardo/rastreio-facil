import { NAME_MAX_LENGTH, type UserRole } from "@rastreio/shared";
import type { FieldIssue, FieldMessages } from "@/api/field-errors";
import { newPasswordMessage } from "./password-messages";

/** The keys of `signupRequestSchema`. */
export type SignupField = "name" | "email" | "password" | "role" | "acceptedTermsVersion";

export function nameMessage(role: UserRole | null, issue: FieldIssue | null = null): string {
  if (issue?.code === "too_big") {
    return `O nome pode ter até ${NAME_MAX_LENGTH} caracteres.`;
  }
  return role === "shipper" ? "Digite o nome da empresa." : "Digite o seu primeiro nome.";
}

/** Texts under the signup fields (plan 0011, decision 7). */
export const signupFieldMessages: FieldMessages<SignupField> = {
  name: (issue) => nameMessage(null, issue),
  email: () => "Digite um e-mail válido.",
  password: newPasswordMessage,
  role: () => "Escolha o tipo de conta.",
  acceptedTermsVersion: () => "Para criar a conta, aceite os termos.",
};

/** The signup texts with the name hint of the chosen account type. */
export function signupFieldMessagesFor(role: UserRole | null): FieldMessages<SignupField> {
  return { ...signupFieldMessages, name: (issue) => nameMessage(role, issue) };
}
