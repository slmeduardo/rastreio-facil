import type { DriverLoad } from "@rastreio/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Linking, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { messageForSignedInAction } from "@/api/error-messages";
import { AppBar } from "@/components/ui/app-bar";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useAuth } from "@/features/auth/auth-context";
import { startTracking } from "@/features/tracking/tracking-control";
import {
  CONSENT,
  DEVICE_FAILED_TEXT,
  PERMISSION_DENIED_TEXT,
} from "@/features/tracking/tracking-texts";
import { useHideTabs } from "@/navigation/tab-chrome";
import { colors, spacing, type } from "@/theme";

const ALL_TIME_TITLE = 'Permita a localização "o tempo todo"';
const ALL_TIME_TEXT =
  'Assim o rastreio continua com a tela apagada ou usando outro app. No próximo passo o celular pergunta: escolha "Permitir o tempo todo" (ou "Sempre").';

export type ConsentStepsProps = {
  load: DriverLoad;
  onStarted(load: DriverLoad | null): void;
  onCancel(): void;
};

export type ConsentViewProps = {
  step: 1 | 2 | 3;
  denied: boolean;
  busy: boolean;
  problem: string | null;
  onBack(): void;
  onContinue(): void;
  onCancel(): void;
  onStart(fromDenied?: boolean): void;
  onBackToFirst(): void;
};

/** The consent screen content, without the starting/permission logic (shared with the dev gallery). */
export function ConsentView({
  step,
  denied,
  busy,
  problem,
  onBack,
  onContinue,
  onCancel,
  onStart,
  onBackToFirst,
}: ConsentViewProps) {
  const insets = useSafeAreaInsets();
  const line = [type.body, { color: colors.label }];

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppBar title="Antes do rastreio" subtitle={`Passo ${step} de 3`} onBack={onBack} />
      <ScrollView
        contentContainerStyle={{
          padding: spacing.md,
          paddingBottom: insets.bottom + spacing.md,
          gap: spacing.md,
        }}
      >
        {denied ? (
          <>
            <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>
              Localização não permitida
            </Text>
            <Text style={line}>{PERMISSION_DENIED_TEXT}</Text>
            {problem === null ? null : <Notice message={problem} tone="error" />}
            <View style={{ gap: spacing.sm }}>
              <Button
                label="Abrir ajustes"
                busyLabel="Abrindo…"
                onPress={() => void Linking.openSettings()}
              />
              <Button
                label="Já permiti"
                variant="secondary"
                busyLabel="Iniciando…"
                busy={busy}
                onPress={() => onStart(true)}
              />
            </View>
          </>
        ) : step === 1 ? (
          <>
            <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>
              O que o app coleta
            </Text>
            <Text style={line}>Só durante esta carga.</Text>
            <View style={{ gap: spacing.sm }}>
              {CONSENT.map((text) => (
                <Text key={text} style={[type.callout, { color: colors.label }]}>
                  {text}
                </Text>
              ))}
            </View>
            <View style={{ gap: spacing.sm }}>
              <Button label="Continuar" onPress={onContinue} />
              <Button label="Agora não" variant="secondary" onPress={onCancel} />
            </View>
          </>
        ) : (
          <>
            <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>
              {ALL_TIME_TITLE}
            </Text>
            <Text style={line}>{ALL_TIME_TEXT}</Text>
            {problem === null ? null : <Notice message={problem} tone="error" />}
            <View style={{ gap: spacing.sm }}>
              <Button
                label="Permitir e iniciar"
                busyLabel="Iniciando…"
                busy={busy}
                onPress={() => onStart()}
              />
              <Button label="Voltar" variant="secondary" disabled={busy} onPress={onBackToFirst} />
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

/** The consent in steps (rule 6.3): what is collected → "all the time" → the system request. */
export function ConsentSteps({ load, onStarted, onCancel }: ConsentStepsProps) {
  useHideTabs(true);
  const { api, accountScope } = useAuth();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const hardwareBack = useRef<() => void>(() => undefined);
  const starting = useRef(false);

  async function start(fromDenied = false): Promise<void> {
    if (starting.current) {
      return;
    }
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    starting.current = true;
    setBusy(true);
    setProblem(null);
    if (!fromDenied) {
      setStep(3);
    }
    const result = await startTracking(api, scope, load.id);
    starting.current = false;
    setBusy(false);
    if (result.kind === "started") {
      onStarted(result.load ?? null);
      return;
    }
    if (result.kind === "permission") {
      setDenied(true);
      setStep(3);
      if (fromDenied) {
        setProblem("A localização ainda não está permitida.");
      }
      return;
    }
    if (result.kind === "api") {
      setDenied(false);
      setStep(2);
      setProblem(messageForSignedInAction(result.error));
      return;
    }
    if (result.kind === "device") {
      setDenied(false);
      setStep(2);
      setProblem(DEVICE_FAILED_TEXT);
      return;
    }
    setDenied(false);
    setStep(2);
  }

  function goBack(): void {
    if (busy) {
      return;
    }
    if (denied) {
      setDenied(false);
      setStep(2);
      setProblem(null);
      return;
    }
    if (step === 2) {
      setStep(1);
      setProblem(null);
      return;
    }
    if (step === 1) {
      onCancel();
      return;
    }
    setStep(2);
    setProblem(null);
  }

  useEffect(() => {
    hardwareBack.current = goBack;
  });

  useFocusEffect(
    useCallback(() => {
      if (process.env.EXPO_OS === "web") return; // no hardware back on the web
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        hardwareBack.current();
        return true;
      });
      return () => subscription.remove();
    }, []),
  );

  return (
    <ConsentView
      step={step}
      denied={denied}
      busy={busy}
      problem={problem}
      onBack={goBack}
      onContinue={() => setStep(2)}
      onCancel={onCancel}
      onStart={(fromDenied) => void start(fromDenied)}
      onBackToFirst={() => {
        setStep(1);
        setProblem(null);
      }}
    />
  );
}
