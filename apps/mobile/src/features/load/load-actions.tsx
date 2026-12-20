import { formatCents, type Load, RULES } from "@rastreio/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { FormAlert } from "@/components/form-alert";
import { SubmitButton } from "@/components/submit-button";
import { Dialog } from "@/components/ui/dialog";
import { useAuth } from "@/features/auth/auth-context";
import { useSubmit } from "@/hooks/use-submit";
import { colors, spacing, type } from "@/theme";
import { trackingExpired } from "./load-status";

type OpenDialog = "cancel" | "release" | "close" | null;

/** What the actions depend on: after one runs, they stay hidden until the load comes back changed. */
const actionState = (load: Load): string => `${load.status}|${load.canReleaseDriver === true}`;

function editsLeftCaption(left: number): string {
  return left === 1
    ? "1 correção restante, antes do rastreio"
    : `${left} correções restantes, antes do rastreio`;
}

function Action({
  label,
  caption,
  destructive = false,
  onPress,
}: {
  label: string;
  caption: string;
  destructive?: boolean;
  onPress(): void;
}) {
  return (
    <View style={{ gap: spacing.xs }}>
      <SubmitButton
        label={label}
        busyLabel={label}
        variant="secondary"
        destructive={destructive}
        onPress={onPress}
      />
      <Text style={[type.footnote, { color: colors.secondaryLabel }]}>{caption}</Text>
    </View>
  );
}

/** The actions of a load, each behind a confirmation with its consequences (spec 04, "Ações"). */
export function LoadActions({ load, onChanged }: { load: Load; onChanged: () => void }) {
  const { api, accountScope } = useAuth();
  const router = useRouter();
  const cancelling = useSubmit<Load>();
  const releasing = useSubmit<Load>();
  const closing = useSubmit<Load>();
  const [open, setOpen] = useState<OpenDialog>(null);
  // A second confirmation before the reload would cancel or release twice: the credit is money.
  const [ranOn, setRanOn] = useState<string | null>(null);
  const settled = ranOn !== actionState(load);

  const canEditAddresses =
    settled &&
    (load.status === "paid" || load.status === "linked") &&
    (load.addressEditsLeft ?? 0) > 0;
  const canCancel =
    settled && (load.status === "paid" || load.status === "linked") && load.pix?.returned !== true;
  const canRelease = settled && load.canReleaseDriver === true;
  const canClose = settled && load.status === "tracking" && !trackingExpired(load);
  const failure = cancelling.error ?? releasing.error ?? closing.error;

  async function run(action: "cancel" | "release" | "close"): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result =
      action === "cancel"
        ? await cancelling.submit(() => loadApi.cancelLoad(api, scope, load.id))
        : action === "release"
          ? await releasing.submit(() => loadApi.releaseDriver(api, scope, load.id))
          : await closing.submit(() => loadApi.closeLoad(api, scope, load.id));
    // Accepted or refused, the load may have changed: reload it and show the answer on the page.
    if (result !== null) {
      if (result.ok) {
        setRanOn(actionState(load));
      }
      setOpen(null);
      onChanged();
    }
  }

  if (!canEditAddresses && !canCancel && !canRelease && !canClose && failure === null) {
    return null;
  }

  return (
    <>
      <View style={{ gap: spacing.md }}>
        {canEditAddresses ? (
          <Action
            label="Corrigir endereços"
            caption={editsLeftCaption(load.addressEditsLeft ?? 0)}
            onPress={() =>
              router.push({
                pathname: "/loads/[id]/edit-addresses",
                params: { id: load.id },
              })
            }
          />
        ) : null}
        {canCancel ? (
          <Action
            label="Cancelar carga"
            caption={`Os ${formatCents(load.priceCents)} voltam como crédito`}
            destructive
            onPress={() => setOpen("cancel")}
          />
        ) : null}
        {canRelease ? (
          <Action
            label="Liberar motorista"
            caption="1 troca por carga"
            onPress={() => setOpen("release")}
          />
        ) : null}
        {canClose ? (
          <Action
            label="Encerrar carga"
            caption="Confirma que você recebeu, mesmo sem canhoto"
            onPress={() => setOpen("close")}
          />
        ) : null}
        <FormAlert message={failure === null ? null : messageForSignedInAction(failure)} />
      </View>
      {canCancel ? (
        <Dialog
          visible={open === "cancel"}
          title="Cancelar a carga?"
          message={`${formatCents(load.priceCents)} viram crédito para outra carga. A taxa do Pix não volta, e o crédito não pode ser sacado.`}
          confirmLabel="Confirmar cancelamento"
          busyLabel="Cancelando…"
          busy={cancelling.busy}
          confirmDisabled={cancelling.coolingDown}
          destructive
          onConfirm={() => void run("cancel")}
          onCancel={() => setOpen(null)}
        />
      ) : null}
      {canRelease ? (
        <Dialog
          visible={open === "release"}
          title="Liberar o motorista?"
          message="O motorista sai da carga e um novo código é gerado. Só há uma troca por carga."
          confirmLabel="Confirmar liberação"
          busyLabel="Liberando…"
          busy={releasing.busy}
          confirmDisabled={releasing.coolingDown}
          onConfirm={() => void run("release")}
          onCancel={() => setOpen(null)}
        />
      ) : null}
      {canClose ? (
        <Dialog
          visible={open === "close"}
          title="Encerrar a carga?"
          message={`Confirma que a carga chegou? O motorista recebe ${formatCents(RULES.DRIVER_REWARD_CENTS)} e o rastreio termina agora.`}
          confirmLabel="Confirmar encerramento"
          busyLabel="Encerrando…"
          busy={closing.busy}
          confirmDisabled={closing.coolingDown}
          // It cannot be undone: red, like cancelling (DESIGN.md).
          destructive
          onConfirm={() => void run("close")}
          onCancel={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}
