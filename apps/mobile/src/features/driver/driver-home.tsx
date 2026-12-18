import {
  type DriverActiveLoad,
  type DriverLoadPreview,
  formatCents,
  loadCodeSchema,
  RULES,
  type Wallet,
} from "@rastreio/shared";
import { useScrollToTop } from "expo-router";
import { useCallback, useRef, useState } from "react";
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
import { useApiQuery } from "@/hooks/use-api-query";
import { type Submit, useSubmit } from "@/hooks/use-submit";
import { colors, spacing, type } from "@/theme";
import { ActiveLoad } from "./active-load";
import {
  codeActionErrorMessage,
  isActiveLoadConflict,
  isRateLimited,
  LoadPreview,
  RATE_LIMITED_LATER_TEXT,
  rateLimitedMessage,
} from "./load-preview";
import { LoadResult } from "./load-result";

export const BAD_CODE_FORMAT = `O código tem ${RULES.CODE_LENGTH} letras e números.`;

/** While tracked: notices the end of the load and sends what is queued. */
const pollWhileTracking = ({ load }: DriverActiveLoad) =>
  load?.status === "tracking" ? 60_000 : null;

type CodeAction = Submit<DriverLoadPreview | DriverActiveLoad>;

/** The driver's Início: active load, preview of a code, or the code field, wallet and last result. */
export function DriverHome() {
  const { state } = useAuth();
  const { data, error, reload, replace } = useApiQuery(loadApi.getDriverLoad, pollWhileTracking);
  const wallet = useApiQuery(walletApi.getWallet);
  const tracking = useTrackingSync(data);
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<DriverLoadPreview | null>(null);
  const [rateLimitNotice, setRateLimitNotice] = useState<string | null>(null);
  const action = useSubmit<DriverLoadPreview | DriverActiveLoad>();
  const cancelPreview = useCallback(() => setPreview(null), []);

  if (preview !== null) {
    return (
      <LoadPreview
        code={code}
        preview={preview}
        action={action}
        rateLimitNotice={rateLimitNotice}
        onRateLimitNotice={setRateLimitNotice}
        onCancel={cancelPreview}
        onLinked={() => {
          setPreview(null);
          setCode("");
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
      />
    );
  }
  const email = state.status === "signedIn" ? state.user.email : null;
  return (
    <HomeWithoutLoad
      email={email}
      data={data}
      error={error}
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
  email,
  data,
  error,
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
  email: string | null;
  data: DriverActiveLoad | null;
  error: ClientError | null;
  reload(): void;
  reloadWallet(): void;
  wallet: Wallet | null;
  code: string;
  onChangeCode(code: string): void;
  action: CodeAction;
  rateLimitNotice: string | null;
  onRateLimitNotice(notice: string | null): void;
  onPreview(preview: DriverLoadPreview): void;
}) {
  const { api, accountScope } = useAuth();
  const scrollRef = useRef<ScrollViewInstance>(null);
  useScrollToTop(scrollRef);
  const [fieldError, setFieldError] = useState<string>();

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
      onRateLimitNotice(rateLimitedMessage(result.error, Date.now()));
    }
    if (isActiveLoadConflict(result.error)) {
      reload();
    }
  }

  const failedRequest = action.error;
  const notice =
    failedRequest === null
      ? null
      : isRateLimited(failedRequest)
        ? (rateLimitNotice ?? RATE_LIMITED_LATER_TEXT)
        : codeActionErrorMessage(failedRequest);
  const loadError = data === null && error !== null ? messageForSignedInAction(error) : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppBar title="Início" subtitle="Tem um código de carga?">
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
        {notice === null ? null : <Notice message={notice} tone="error" />}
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
