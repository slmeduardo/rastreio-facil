import { formatCents, type Load } from "@rastreio/shared";
import { Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, ScrollView, Text, useWindowDimensions, View } from "react-native";
import type { ApiClient, RequestScope } from "@/api/client";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { Card } from "@/components/card";
import { ContentPage } from "@/components/content-page";
import { FormAlert } from "@/components/form-alert";
import { LinkButton } from "@/components/link-button";
import { Loading } from "@/components/loading";
import { SubmitButton } from "@/components/submit-button";
import { codeGroups } from "@/components/ui/code-chips";
import { StepBar } from "@/components/ui/step-bar";
import { Totem } from "@/components/ui/totem";
import { useAuth } from "@/features/auth/auth-context";
import { useApiQuery } from "@/hooks/use-api-query";
import { useSubmit } from "@/hooks/use-submit";
import { useWideWeb } from "@/navigation/use-wide-web";
import { colors, PAGE_MAX_WIDTH, spacing, type } from "@/theme";
import { LoadActions } from "./load-actions";
import { LOAD_TRACKING_POLL_MS, LoadMap } from "./load-map";
import { loadTitle, routeLabel } from "./load-name";
import { LoadTimeline } from "./load-timeline";
import { loadTotem } from "./load-totem";
import { PixPayment } from "./pix-payment";
import { ReceiptView } from "./receipt-view";

export { LOAD_TRACKING_POLL_MS };

export const LOAD_POLL_MS = 5_000;

const DETAIL_TITLE = "Carga";
const COPIED_MS = 2_000;

/** While the shipper watches, a load changes by its Pix or by what its driver does. */
const pollWhileChanging = (load: Load) => {
  if (load.status === "awaiting_payment") {
    return LOAD_POLL_MS;
  }
  return ["paid", "linked", "tracking"].includes(load.status) ? LOAD_TRACKING_POLL_MS : null;
};

/** One load of the shipper: its situation and, while unpaid, the Pix (rule 4.2). */
export function LoadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const wideWeb = useWideWeb();
  if (wideWeb) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <Stack.Title>{DETAIL_TITLE}</Stack.Title>
        <ScrollView
          contentContainerStyle={{
            padding: spacing.lg,
            gap: spacing.md,
            width: "100%",
            maxWidth: PAGE_MAX_WIDTH,
            alignSelf: "center",
          }}
        >
          <LoadDetail id={id} />
        </ScrollView>
      </View>
    );
  }
  return (
    <ContentPage title={DETAIL_TITLE}>
      <LoadDetail id={id} />
    </ContentPage>
  );
}

function loadSteps(load: Load): { done: number; running: boolean } | null {
  switch (load.status) {
    case "awaiting_payment":
      return { done: 0, running: true };
    case "payment_expired":
      return null;
    case "paid":
      return { done: 1, running: true };
    case "linked":
      return { done: 2, running: true };
    case "tracking":
      return { done: 3, running: load.shipperClosedAt === undefined };
    case "closed":
      return load.outcome === "completed" ? { done: 4, running: false } : null;
  }
}

/** Below this width a long address beside its label becomes a wall of text: label above. */
const SUMMARY_STACK_MAX_WIDTH = 480;

function SummaryLine({ label, value }: { label: string; value: string }) {
  const { width } = useWindowDimensions();
  const stacked = width < SUMMARY_STACK_MAX_WIDTH;
  return (
    <View
      style={
        stacked
          ? { gap: spacing.xxs }
          : {
              flexDirection: "row",
              alignItems: "baseline",
              justifyContent: "space-between",
              gap: spacing.sm,
            }
      }
    >
      <Text style={[stacked ? type.footnote : type.body, { color: colors.secondaryLabel }]}>
        {label}
      </Text>
      <Text
        style={[
          type.body,
          stacked
            ? { color: colors.label }
            : { flex: 1, color: colors.label, fontWeight: "700", textAlign: "right" },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

/** The content of one load, without the page scroll. */
export function LoadDetail({ id }: { id: string }) {
  const { api, accountScope } = useAuth();
  const request = useCallback(
    (client: ApiClient, scope: RequestScope) => loadApi.getLoad(client, scope, id),
    [id],
  );
  const { data: load, error, reload } = useApiQuery(request, pollWhileChanging);
  const simulation = useSubmit<undefined>();

  async function simulate(): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result = await simulation.submit(() => loadApi.simulatePayment(api, scope, id));
    if (result?.ok) {
      reload();
    }
  }

  const failure = simulation.error ?? error;
  const totem = load === null ? null : loadTotem(load);
  const steps = load === null ? null : loadSteps(load);
  const hasName = load !== null && load.name !== null && load.name !== "";

  return (
    <>
      {load === null && error === null ? <Loading /> : null}
      {load === null ? null : (
        <>
          <View style={{ gap: spacing.xxs }}>
            {/* The page title is the h1; the load name and the timeline are below it. */}
            <Text
              accessibilityRole="header"
              aria-level={2}
              style={[type.title, { color: colors.label }]}
            >
              {loadTitle(load)}
            </Text>
            {hasName ? (
              <Text style={[type.callout, { color: colors.secondaryLabel }]}>
                {routeLabel(load)}
              </Text>
            ) : null}
          </View>
          <LoadMap load={load} />
          {totem !== null ? (
            <Totem placement="standalone" {...totem} />
          ) : load.status === "awaiting_payment" && load.pix !== null ? (
            <PixPayment pix={load.pix} />
          ) : null}
          {steps === null ? null : <StepBar done={steps.done} running={steps.running} />}
          {load.code === null ? null : <LoadCode code={load.code} />}
          <Card>
            <SummaryLine label="Coleta" value={load.pickup.address} />
            <SummaryLine label="Entrega" value={load.dropoff.address} />
            <SummaryLine label="Preço da carga" value={formatCents(load.priceCents)} />
          </Card>
          {load.receiptTakenAt === undefined ? null : (
            <ReceiptView loadId={load.id} takenAt={load.receiptTakenAt} />
          )}
          <LoadTimeline load={load} />
          <LoadActions load={load} onChanged={reload} />
          {load.status === "closed" || load.status === "payment_expired" ? (
            <LinkButton href="/loads/new" label="Nova carga" />
          ) : null}
        </>
      )}
      <FormAlert message={failure === null ? null : messageForSignedInAction(failure)} />
      {load === null && error !== null ? (
        <SubmitButton label="Tentar de novo" busyLabel="Carregando…" onPress={reload} />
      ) : null}
      {__DEV__ && load?.status === "awaiting_payment" ? (
        <SubmitButton
          label="Simular pagamento"
          variant="secondary"
          busyLabel="Pagando…"
          busy={simulation.busy}
          disabled={simulation.coolingDown}
          onPress={() => void simulate()}
        />
      ) : null}
    </>
  );
}

/** Copies on the web; elsewhere, and if refused, the text stays selectable. */
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  // "Código copiado" for a moment only: later the clipboard may hold something else.
  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const clipboard = process.env.EXPO_OS === "web" ? globalThis.navigator?.clipboard : undefined;
  return clipboard === undefined ? null : (
    <SubmitButton
      label={copied ? "Código copiado" : "Copiar código"}
      variant="secondary"
      busyLabel="Copiando…"
      onPress={() =>
        void clipboard.writeText(text).then(
          () => setCopied(true),
          () => setCopied(false),
        )
      }
    />
  );
}

/** The code for the driver, to copy or send (rule 5.2). */
function LoadCode({ code }: { code: string }) {
  const shown = codeGroups(code).join("-");
  const message = `Código da carga no Rastreio Fácil: ${shown}`;
  return (
    <>
      <SubmitButton
        label="Enviar pelo WhatsApp"
        busyLabel="Abrindo…"
        onPress={() =>
          // No WhatsApp to open: the code stays on the screen to copy; the URL is never logged.
          void Linking.openURL(`https://wa.me/?text=${encodeURIComponent(message)}`).catch(
            () => undefined,
          )
        }
      />
      <CopyButton text={shown} />
    </>
  );
}
