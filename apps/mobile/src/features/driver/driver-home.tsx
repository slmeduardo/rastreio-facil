import {
  type DriverActiveLoad,
  type DriverLoadPreview,
  formatCents,
  loadCodeSchema,
  type Wallet,
} from "@rastreio/shared";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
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
import { useApiQuery } from "@/hooks/use-api-query";
import { useSubmit } from "@/hooks/use-submit";
import { colors, spacing, type } from "@/theme";
import { ActiveLoad } from "./active-load";
import { LastResult } from "./last-result";
import {
  codeActionErrorMessage,
  isActiveLoadConflict,
  isRateLimited,
  LoadPreview,
  RATE_LIMITED_LATER_TEXT,
  rateLimitedMessage,
} from "./load-preview";

export const BAD_CODE_FORMAT = "O código tem 12 letras e números.";

/** While tracked: notices the end of the load and sends what is queued. */
const pollWhileTracking = ({ load }: DriverActiveLoad) =>
  load?.status === "tracking" ? 60_000 : null;

type PreviewState = { code: string; preview: DriverLoadPreview };

/** The driver's Início: active load, preview of a code, or the code field, wallet and last result. */
export function DriverHome() {
  const { state } = useAuth();
  const { data, error, reload } = useApiQuery(loadApi.getDriverLoad, pollWhileTracking);
  const wallet = useApiQuery(walletApi.getWallet);
  const [preview, setPreview] = useState<PreviewState | null>(null);

  if (preview !== null) {
    return (
      <LoadPreview
        code={preview.code}
        preview={preview.preview}
        onCancel={() => setPreview(null)}
        onLinked={() => {
          setPreview(null);
          reload();
        }}
        onReload={reload}
      />
    );
  }
  if (data?.load) {
    return <ActiveLoad answer={data} load={data.load} reload={reload} />;
  }
  const email = state.status === "signedIn" ? state.user.email : null;
  return (
    <HomeWithoutLoad
      email={email}
      data={data}
      error={error}
      reload={reload}
      wallet={wallet.data}
      onPreview={setPreview}
    />
  );
}

function HomeWithoutLoad({
  email,
  data,
  error,
  reload,
  wallet,
  onPreview,
}: {
  email: string | null;
  data: DriverActiveLoad | null;
  error: ClientError | null;
  reload(): void;
  wallet: Wallet | null;
  onPreview(next: PreviewState): void;
}) {
  const { api, accountScope } = useAuth();
  const [code, setCode] = useState("");
  const [fieldError, setFieldError] = useState<string>();
  const [rateLimitNotice, setRateLimitNotice] = useState<string | null>(null);
  const previewing = useSubmit<DriverLoadPreview>();

  async function send(): Promise<void> {
    const parsed = loadCodeSchema.safeParse(code);
    if (!parsed.success) {
      setFieldError(BAD_CODE_FORMAT); // checked on the device: spends no attempt
      if (!previewing.coolingDown) {
        previewing.clearError();
      }
      return;
    }
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    setRateLimitNotice(null);
    const result = await previewing.submit(() => loadApi.previewLoad(api, scope, parsed.data));
    if (result === null) {
      return;
    }
    if (result.ok) {
      onPreview({ code: parsed.data, preview: result.data });
      return;
    }
    if (isRateLimited(result.error)) {
      setRateLimitNotice(rateLimitedMessage(result.error, Date.now()));
    }
    if (isActiveLoadConflict(result.error)) {
      reload();
    }
  }

  const failedRequest = previewing.error;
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
            setCode(text);
            setFieldError(undefined);
            if (!previewing.coolingDown) {
              previewing.clearError();
            }
          }}
          onSubmit={() => void send()}
          buttonLabel="Ver carga"
          busy={previewing.busy}
          disabled={previewing.coolingDown}
          error={fieldError}
        />
      </AppBar>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}
      >
        {notice === null ? null : <Notice message={notice} tone="error" />}
        {loadError === null ? null : <Notice message={loadError} tone="error" />}
        {data === null && error === null ? <Loading /> : null}
        {data === null && error !== null ? (
          <Button label="Tentar de novo" busyLabel="Carregando…" onPress={reload} />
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
        <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
          Maiúsculas ou minúsculas, tanto faz. Uma carga ativa por vez.
        </Text>
        {data?.lastResult === undefined ? null : <LastResult result={data.lastResult} />}
      </ScrollView>
    </View>
  );
}
