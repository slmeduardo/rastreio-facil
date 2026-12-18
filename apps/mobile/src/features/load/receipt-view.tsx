import type { LoadReceipt } from "@rastreio/shared";
import { useState } from "react";
import { Image, Text, View } from "react-native";
import type { ClientError } from "@/api/client";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { FormAlert } from "@/components/form-alert";
import { SubmitButton } from "@/components/submit-button";
import { useAuth } from "@/features/auth/auth-context";
import { useSubmit } from "@/hooks/use-submit";
import { colors, spacing, type } from "@/theme";

/** The `410 receipt_expired` of a receipt whose photo was deleted after the retention period. */
function isReceiptExpired(error: ClientError | null): boolean {
  return error?.kind === "api" && error.error.code === "receipt_expired";
}

/** The proof of delivery (rule 6.4), downloaded with the session: it has no link of its own. */
export function ReceiptView({ loadId, takenAt }: { loadId: string; takenAt: string }) {
  const { api, accountScope } = useAuth();
  const submit = useSubmit<LoadReceipt>();
  const [photo, setPhoto] = useState<string | null>(null);

  async function show(): Promise<void> {
    const scope = accountScope();
    if (scope !== null) {
      const result = await submit.submit(() => loadApi.getReceipt(api, scope, loadId));
      if (result?.ok) {
        setPhoto(result.data.photoBase64);
      }
    }
  }

  const expired = isReceiptExpired(submit.error);

  return (
    <View style={{ gap: spacing.sm }}>
      <Text style={[type.body, { color: colors.label }]}>
        Canhoto fotografado em {new Date(takenAt).toLocaleString("pt-BR")}
      </Text>
      {photo !== null ? (
        <Image
          accessibilityLabel="Foto do canhoto"
          source={{ uri: `data:image/jpeg;base64,${photo}` }}
          resizeMode="contain"
          style={{ width: "100%", aspectRatio: 3 / 4 }}
        />
      ) : expired ? null : (
        <SubmitButton
          label="Ver canhoto"
          busyLabel="Baixando…"
          busy={submit.busy}
          disabled={submit.coolingDown}
          onPress={() => void show()}
        />
      )}
      <FormAlert message={submit.error === null ? null : messageForSignedInAction(submit.error)} />
    </View>
  );
}
