import {
  type DriverActiveLoad,
  type DriverLoad,
  type DriverLoadPreview,
  formatCents,
  loadCodeSchema,
  RULES,
  type Wallet,
} from "@rastreio/shared";
import { useScrollToTop } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, type ScrollViewInstance, Text, View } from "react-native";
import type { ClientError } from "@/api/client";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import * as walletApi from "@/api/wallet-api";
import { Loading } from "@/components/loading";
import { AppBar } from "@/components/ui/app-bar";
import { Button } from "@/components/ui/button";
import { CodeInput } from "@/components/ui/code-input";
import { Notice } from "@/components/ui/notice";
import { Totem } from "@/components/ui/totem";
import { useAuth } from "@/features/auth/auth-context";
import { useTrackingSync } from "@/features/tracking/tracking-panel";
import { trackingStore } from "@/features/tracking/tracking-store";
import { useApiQuery } from "@/hooks/use-api-query";
import { type Submit, useSubmit } from "@/hooks/use-submit";
import { colors, spacing, type } from "@/theme";
import { ActiveLoad } from "./active-load";
import {
  type CodeNotice,
  codeActionNotice,
  isActiveLoadConflict,
  isRateLimited,
  LoadPreview,
  RATE_LIMITED_NOTICE,
  rateLimitedNotice,
} from "./load-preview";
import { LoadResult } from "./load-result";

export const BAD_CODE_FORMAT = `O código tem ${RULES.CODE_LENGTH} letras e números.`;

const OFFLINE_RETRY_MS = 30_000;

/** While linked or tracked: sees corrections, release and the start or end of tracking. */
const pollWhileActive = ({ load }: DriverActiveLoad) =>
  load?.status === "linked" || load?.status === "tracking" ? 60_000 : null;

type CodeAction = Submit<DriverLoadPreview | DriverActiveLoad>;

/** The driver's Início: active load, preview of a code, or the code field, wallet and last result. */
export function DriverHome() {
  const { state } = useAuth();
  const userId = state.status === "signedIn" ? state.user.id : null;
  const { data, error, reload, replace } = useApiQuery(loadApi.getDriverLoad, pollWhileActive);
  const wallet = useApiQuery(walletApi.getWallet);
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<DriverLoadPreview | null>(null);
  const [rateLimitNotice, setRateLimitNotice] = useState<CodeNotice | null>(null);
  const [offlineTracking, setOfflineTracking] = useState<{
    userId: string;
    active: boolean;
    load: DriverLoad | null;
  } | null>(null);
  const action = useSubmit<DriverLoadPreview | DriverActiveLoad>();
  const cancelPreview = useCallback(() => setPreview(null), []);

  const needsOfflineCheck =
    data === null &&
    error !== null &&
    !(error.kind === "api" && (error.status === 401 || error.status === 404)) &&
    userId !== null;
  const offlineSnapshot =
    needsOfflineCheck && offlineTracking?.userId === userId ? offlineTracking.load : null;
  const offlineAnswer = useMemo<DriverActiveLoad | null>(
    () => (offlineSnapshot === null ? null : { load: offlineSnapshot }),
    [offlineSnapshot],
  );
  const tracking = useTrackingSync(data ?? offlineAnswer, offlineAnswer !== null);
  const clearOfflineLoad = useCallback(() => {
    setOfflineTracking((current) =>
      current === null ? null : { ...current, active: false, load: null },
    );
  }, []);

  useEffect(() => {
    if (!needsOfflineCheck || userId === null) {
      return;
    }
    let active = true;
    void Promise.all([
      trackingStore.getActive().catch(() => null),
      trackingStore.getLoadSnapshot(userId).catch(() => null),
    ]).then(([stored, snapshot]) => {
      if (active) {
        setOfflineTracking({
          userId,
          active: stored !== null && stored.userId === userId,
          load: snapshot,
        });
      }
    });
    return () => {
      active = false;
    };
  }, [needsOfflineCheck, userId]);

  useEffect(() => {
    if (userId === null || data === null) {
      return;
    }
    const persisted =
      data.load === null
        ? trackingStore.removeLoadSnapshot()
        : trackingStore.setLoadSnapshot(userId, data.load);
    void persisted.catch(() => {});
  }, [data, userId]);

  useEffect(() => {
    if (error?.kind === "api" && error.status === 404) {
      void trackingStore.removeLoadSnapshot().catch(() => {});
    }
  }, [error]);

  useEffect(() => {
    if (!needsOfflineCheck) {
      return;
    }
    const timer = setInterval(reload, OFFLINE_RETRY_MS);
    return () => clearInterval(timer);
  }, [needsOfflineCheck, reload]);

  if (needsOfflineCheck && offlineTracking?.userId !== userId) {
    return <Loading />;
  }
  if (data === null && offlineSnapshot !== null) {
    return (
      <ActiveLoad
        load={offlineSnapshot}
        offline
        reload={reload}
        onStarted={(load) => {
          replace({ load });
          reload();
        }}
        trackingState={tracking.state}
        onTrackingRecheck={tracking.recheck}
        onTripEnded={clearOfflineLoad}
      />
    );
  }
  if (preview !== null) {
    return (
      <LoadPreview
        code={code}
        preview={preview}
        action={action}
        rateLimitNotice={rateLimitNotice}
        onRateLimitNotice={setRateLimitNotice}
        onCancel={cancelPreview}
        onLinked={(linked) => {
          setPreview(null);
          setCode("");
          replace(linked);
          reload();
        }}
        onReload={reload}
      />
    );
  }
  if (data !== null && data.load !== null) {
    const current = data;
    const activeLoad = data.load;
    return (
      <ActiveLoad
        load={activeLoad}
        reload={reload}
        onStarted={(load) => {
          replace({ ...current, load });
          reload();
        }}
        trackingState={tracking.state}
        onTrackingRecheck={tracking.recheck}
        onTripEnded={clearOfflineLoad}
      />
    );
  }
  const email = state.status === "signedIn" ? state.user.email : null;
  const name = state.status === "signedIn" ? state.user.name : null;
  return (
    <HomeWithoutLoad
      name={name}
      email={email}
      data={data}
      error={error}
      offlineTracking={
        needsOfflineCheck &&
        offlineTracking?.userId === userId &&
        offlineTracking.active &&
        offlineSnapshot === null
      }
      reload={reload}
      reloadWallet={wallet.reload}
      wallet={wallet.data}
      code={code}
      onChangeCode={setCode}
      action={action}
      rateLimitNotice={rateLimitNotice}
      onRateLimitNotice={setRateLimitNotice}
      onPreview={setPreview}
    />
  );
}

export function HomeWithoutLoad({
  name = null,
  email,
  data,
  error,
  offlineTracking = false,
  reload,
  reloadWallet,
  wallet,
  code,
  onChangeCode,
  action,
  rateLimitNotice,
  onRateLimitNotice,
  onPreview,
}: {
  /** The account name (AC-03.2): the header greets the driver by it; without one, "Início". */
  name?: string | null;
  email: string | null;
  data: DriverActiveLoad | null;
  error: ClientError | null;
  /** Network failure with an active tracking for this account on the phone. */
  offlineTracking?: boolean;
  reload(): void;
  reloadWallet(): void;
  wallet: Wallet | null;
  code: string;
  onChangeCode(code: string): void;
  action: CodeAction;
  rateLimitNotice: CodeNotice | null;
  onRateLimitNotice(notice: CodeNotice | null): void;
  onPreview(preview: DriverLoadPreview): void;
}) {
  const { api, accountScope } = useAuth();
  const scrollRef = useRef<ScrollViewInstance>(null);
  useScrollToTop(scrollRef);
  const [fieldError, setFieldError] = useState<string>();

  if (offlineTracking) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <AppBar title="Sua carga continua" />
        <ScrollView contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}>
          <Text style={[type.body, { color: colors.label }]}>
            Sem internet agora. O rastreio segue neste celular e envia os pontos depois.
          </Text>
          <Button
            label="Tentar de novo"
            variant="secondary"
            busyLabel="Carregando…"
            onPress={reload}
          />
        </ScrollView>
      </View>
    );
  }

  async function send(): Promise<void> {
    const parsed = loadCodeSchema.safeParse(code);
    if (!parsed.success) {
      setFieldError(BAD_CODE_FORMAT); // checked on the device: spends no attempt
      if (!action.coolingDown) {
        action.clearError();
      }
      return;
    }
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    onRateLimitNotice(null);
    const result = await action.submit(() => loadApi.previewLoad(api, scope, parsed.data));
    if (result === null) {
      return;
    }
    if (result.ok) {
      if ("pickup" in result.data) {
        onPreview(result.data);
      }
      return;
    }
    if (isRateLimited(result.error)) {
      onRateLimitNotice(rateLimitedNotice(result.error, Date.now()));
    }
    if (isActiveLoadConflict(result.error)) {
      reload();
    }
  }

  const failedRequest = action.error;
  const notice: CodeNotice | null =
    failedRequest === null
      ? null
      : isRateLimited(failedRequest)
        ? (rateLimitNotice ?? RATE_LIMITED_NOTICE)
        : codeActionNotice(failedRequest);
  const loadError = data === null && error !== null ? messageForSignedInAction(error) : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppBar title={name === null ? "Início" : `Olá, ${name}`} subtitle="Tem um código de carga?">
        <CodeInput
          value={code}
          onChangeText={(text) => {
            onChangeCode(text);
            setFieldError(undefined);
            if (!action.coolingDown) {
              action.clearError();
            }
          }}
          onSubmit={() => void send()}
          buttonLabel="Ver carga"
          busy={action.busy}
          disabled={action.coolingDown}
          error={fieldError}
        />
      </AppBar>
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}
      >
        {notice === null ? null : (
          <Notice title={notice.title} message={notice.message} tone="error" />
        )}
        {loadError === null ? null : <Notice message={loadError} tone="error" />}
        {data === null && error === null ? <Loading /> : null}
        {data === null && error !== null ? (
          <Button
            label="Tentar de novo"
            variant="secondary"
            busyLabel="Carregando…"
            onPress={() => {
              reload();
              reloadWallet();
            }}
          />
        ) : null}
        {email === null ? null : (
          <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
            Você entrou como {email}
          </Text>
        )}
        {wallet === null ? null : (
          <Totem
            title="Carteira"
            placement="standalone"
            items={[
              { value: formatCents(wallet.availableCents), label: "disponível" },
              { value: formatCents(wallet.pendingCents), label: "em espera" },
            ]}
          />
        )}
        {data?.lastResult === undefined ? null : <LoadResult result={data.lastResult} />}
      </ScrollView>
    </View>
  );
}
