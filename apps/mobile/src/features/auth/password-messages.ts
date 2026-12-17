import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@rastreio/shared";
import type { FieldIssue } from "@/api/field-errors";

/** The text under a new password (signup, the new password of plan 0015); `null`: the API said so. */
export function newPasswordMessage(issue: FieldIssue | null): string {
  if (issue === null) {
    return "Confira a senha.";
  }
  // An empty password is `too_small` too (minimum 8).
  if (issue.code === "too_big") {
    return `A senha pode ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`;
  }
  return `A senha precisa ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`;
}
