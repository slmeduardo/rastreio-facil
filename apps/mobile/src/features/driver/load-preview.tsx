import { type DriverActiveLoad, type DriverLoadPreview, formatCents } from "@rastreio/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef } from "react";
import { BackHandler, View } from "react-native";
import type { ClientError } from "@/api/client";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { Card } from "@/components/card";
import { AppBar } from "@/components/ui/app-bar";
import { Button } from "@/components/ui/button";
import { codeGroups } from "@/components/ui/code-chips";
import { DriverMap } from "@/components/ui/driver-map";
import { ListRow } from "@/components/ui/list-row";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { Totem } from "@/components/ui/totem";
import { useAuth } from "@/features/auth/auth-context";
import type { Submit } from "@/hooks/use-submit";
import { useHideTabs } from "@/navigation/tab-chrome";
import { colors, spacing } from "@/theme";

/** A notice with an optional bold title (the code errors of part 05, AC-05.3). */
export type CodeNotice = { title?: string; message: string };

export const INVALID_CODE_NOTICE: CodeNotice = {
  title: "Código não encontrado ou já usado",
  message:
    "Confira as letras e os números. Depois de muitos erros seguidos, o app pausa por um tempo.",
};
export const ACTIVE_LOAD_NOTICE: CodeNotice = {
  title: "Você já tem uma carga ativa",
  message: "Conclua ou desista dela para pegar outra.",
};
export const RATE_LIMITED_NOTICE: CodeNotice = {
  title: "Muitos códigos errados",
  message: "Tente de novo mais tarde.",
};

export function formatApproxKm(meters: number): string {
  const km = Math.round(meters / 1000);
  return `≈ ${new Intl.NumberFormat("pt-BR").format(km)} km`;
}

export function isRateLimited(error: ClientError): boolean {
  return error.kind === "api" && (error.status === 429 || error.error.code === "too_many_attempts");
}

export function isActiveLoadConflict(error: ClientError): boolean {
  return error.kind === "api" && error.error.code === "driver_has_active_load";
}

/**
 * The wait comes from the client's `retryAfterSeconds`, already parsed from `Retry-After` by
 * `parseRetryAfter`. The target clock time is fixed once, when the answer arrives.
 */
export function rateLimitedNotice(error: ClientError, nowMs: number): CodeNotice {
  if (error.kind !== "api" || error.retryAfterSeconds === null) {
    return RATE_LIMITED_NOTICE;
  }
  const at = new Date(nowMs + error.retryAfterSeconds * 1000);
  const hh = String(at.getHours()).padStart(2, "0");
  const mm = String(at.getMinutes()).padStart(2, "0");
  return { title: "Muitos códigos errados", message: `Tente de novo às ${hh}:${mm}.` };
}

/** The error notices of previewing/linking a code (part 05, AC-05.3). */
export function codeActionNotice(error: ClientError, nowMs = Date.now()): CodeNotice {
  if (isRateLimited(error)) {
    return rateLimitedNotice(error, nowMs);
  }
  if (error.kind === "api") {
    switch (error.error.code) {
      case "invalid_code":
        return INVALID_CODE_NOTICE;
      case "driver_has_active_load":
        return ACTIVE_LOAD_NOTICE;
      default:
        break;
    }
  }
  return { message: messageForSignedInAction(error) };
}

export type LoadPreviewProps = {
  code: string;
  preview: DriverLoadPreview;
  action: Submit<DriverLoadPreview | DriverActiveLoad>;
  rateLimitNotice: CodeNotice | null;
  onRateLimitNotice(notice: CodeNotice | null): void;
  onCancel(): void;
  onLinked(load: DriverActiveLoad): void;
  onReload(): void;
};

/** "Ver carga" before linking: pickup, dropoff, distance and reward, without taking the load. */
export function LoadPreview({
  code,
  preview,
  action,
  rateLimitNotice,
  onRateLimitNotice,
  onCancel,
  onLinked,
  onReload,
}: LoadPreviewProps) {
  useHideTabs(true);
  const { api, accountScope } = useAuth();
  const busy = useRef(action.busy);
  const cancel = useRef(onCancel);

  useEffect(() => {
    busy.current = action.busy;
    cancel.current = onCancel;
  });

  useFocusEffect(
    useCallback(() => {
      if (process.env.EXPO_OS === "web") return; // no hardware back on the web
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        if (!busy.current) {
          cancel.current();
        }
        return true;
      });
      return () => subscription.remove();
    }, []),
  );

  async function take(): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    onRateLimitNotice(null);
    const result = await action.submit(() => loadApi.linkLoad(api, scope, code));
    if (result === null) {
      return;
    }
    if (result.ok) {
      if ("load" in result.data) {
        onLinked(result.data);
      }
      return;
    }
    if (isRateLimited(result.error)) {
      onRateLimitNotice(rateLimitedNotice(result.error, Date.now()));
    }
    if (isActiveLoadConflict(result.error)) {
      onReload();
    }
  }

  const failedLink = action.error;
  const notice =
    failedLink === null
      ? null
      : isRateLimited(failedLink)
        ? (rateLimitNotice ?? RATE_LIMITED_NOTICE)
        : codeActionNotice(failedLink);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppBar
        title="Carga encontrada"
        subtitle={codeGroups(code).join(" ")}
        onBack={() => {
          if (!action.busy) {
            onCancel();
          }
        }}
      />
      <View style={{ flex: 1 }}>
        <DriverMap pickup={preview.pickup} dropoff={preview.dropoff} />
        <Panel
          maxHeight="55%"
          header={
            <Totem
              title="Você ganha se concluir"
              items={[
                { value: formatCents(preview.rewardCents), label: "prêmio" },
                { value: formatApproxKm(preview.distanceMeters), label: "em linha reta" },
              ]}
              footnote="Agora nenhum dinheiro se move."
            />
          }
        >
          <Card padded={false}>
            <ListRow title="Coleta" detail={preview.pickup.address} />
            <ListRow title="Entrega" detail={preview.dropoff.address} selectable divided />
            {preview.name === null ? null : (
              <ListRow title="Nome da carga" detail={preview.name} divided />
            )}
          </Card>
          {notice === null ? null : (
            <Notice title={notice.title} message={notice.message} tone="error" />
          )}
          <View style={{ gap: spacing.sm }}>
            <Button
              label="Pegar esta carga"
              busyLabel="Pegando…"
              busy={action.busy}
              disabled={action.coolingDown}
              onPress={() => void take()}
            />
            <Button
              label="Agora não"
              variant="secondary"
              disabled={action.busy}
              onPress={onCancel}
            />
          </View>
        </Panel>
      </View>
    </View>
  );
}
