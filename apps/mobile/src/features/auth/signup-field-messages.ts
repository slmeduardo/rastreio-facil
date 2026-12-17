import type { FieldMessages } from "@/api/field-errors";
import { newPasswordMessage } from "./password-messages";

/** The keys of `signupRequestSchema`. */
export type SignupField = "email" | "password" | "role" | "acceptedTermsVersion";

/** Texts under the signup fields (plan 0011, decision 7). */
export const signupFieldMessages: FieldMessages<SignupField> = {
  email: () => "Digite um e-mail válido.",
  password: newPasswordMessage,
  role: () => "Escolha o tipo de conta.",
  acceptedTermsVersion: () => "Para criar a conta, aceite os termos.",
};
