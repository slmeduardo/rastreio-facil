import { type ReactNode, useState } from "react";
import type { ApiResult } from "@/api/client";
import { messageForError } from "@/api/error-messages";
import { FormAlert } from "@/components/form-alert";
import { TextField } from "@/components/text-field";
import { Dialog } from "@/components/ui/dialog";
import { useSubmit } from "@/hooks/use-submit";

export const REASON_LABEL = "Motivo (fica registrado)";

/** Every sensitive panel action asks for this reason and sends it to the audit log. */
export function ReasonDialog<T>({
  title,
  message,
  confirmLabel,
  busyLabel,
  destructive = false,
  reasonRequired = true,
  validate,
  children,
  onCancel,
  onSubmit,
  onDone,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  busyLabel: string;
  destructive?: boolean;
  /** Optional reason (approve and execute requests) allows an empty field. */
  reasonRequired?: boolean;
  /** Extra fields of the dialog validate themselves; false keeps the dialog open. */
  validate?: () => boolean;
  /** Extra form fields above the reason field (a choice, an amount, a message). */
  children?: ReactNode;
  onCancel(): void;
  onSubmit(reason: string): Promise<ApiResult<T>>;
  onDone(data: T): void;
}) {
  const submit = useSubmit<T>();
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);

  async function confirm(): Promise<void> {
    if (submit.busy || submit.coolingDown) {
      return;
    }
    const extraValid = validate === undefined ? true : validate();
    const trimmed = reason.trim();
    if (reasonRequired && trimmed.length === 0) {
      setFieldError("Digite o motivo.");
      return;
    }
    if (trimmed.length > 500) {
      setFieldError("O motivo pode ter até 500 caracteres.");
      return;
    }
    if (!extraValid) {
      return;
    }
    const result = await submit.submit(() => onSubmit(trimmed));
    if (result?.ok) {
      onDone(result.data);
    }
  }

  return (
    <Dialog
      visible
      title={title}
      message={message}
      confirmLabel={confirmLabel}
      busyLabel={busyLabel}
      destructive={destructive}
      busy={submit.busy}
      confirmDisabled={submit.coolingDown}
      onConfirm={() => void confirm()}
      onCancel={onCancel}
    >
      {children}
      <TextField
        label={REASON_LABEL}
        value={reason}
        onChangeText={(text) => {
          setReason(text);
          setFieldError(undefined);
          submit.clearError();
        }}
        error={fieldError}
        disabled={submit.busy}
        multiline
        autoCapitalize="sentences"
        autoCorrect={false}
      />
      <FormAlert message={submit.error === null ? null : messageForError(submit.error)} />
    </Dialog>
  );
}
