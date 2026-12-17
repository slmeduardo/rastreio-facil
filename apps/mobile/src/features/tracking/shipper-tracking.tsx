import type { LoadTracking } from "@rastreio/shared";
import { useCallback } from "react";
import { Text } from "react-native";
import type { ApiClient, RequestScope } from "@/api/client";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { FormAlert } from "@/components/form-alert";
import { useApiQuery } from "@/hooks/use-api-query";
import { colors, type } from "@/theme";
import { TrackingMap } from "./tracking-map";

export const TRACKING_POLL_MS = 30_000;
/** Silence after which the calm "waiting" message shows `[A CONFIRMAR]`. */
const SILENT_AFTER_MS = 10 * 60_000;

const WAITING = "Aguardando sinal do motorista; os dados serão sincronizados depois.";

const poll = () => TRACKING_POLL_MS;

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/** The route and last position of a load in tracking (sections 6.2 and 6.3), never alarming. */
export function ShipperTracking({ loadId }: { loadId: string }) {
  const request = useCallback(
    (client: ApiClient, scope: RequestScope) => loadApi.getLoadTracking(client, scope, loadId),
    [loadId],
  );
  const { data, error } = useApiQuery<LoadTracking>(request, poll);
  const line = [type.body, { color: colors.label }];
  if (data === null) {
    return <FormAlert message={error === null ? null : messageForSignedInAction(error)} />;
  }
  const { lastSignalAt, points } = data;
  // eslint-disable-next-line react-hooks/purity -- recomputed on every poll, which is precise enough
  const silent = lastSignalAt === null || Date.now() - Date.parse(lastSignalAt) > SILENT_AFTER_MS;
  return (
    <>
      {lastSignalAt === null ? null : (
        <Text style={line}>Última posição em {formatTime(lastSignalAt)}</Text>
      )}
      {silent ? <Text style={line}>{WAITING}</Text> : null}
      {points.length === 0 ? null : <TrackingMap points={points} />}
    </>
  );
}
