import { RULES } from "@rastreio/shared";
import { CameraView } from "expo-camera";
import { useEffect } from "react";
import { BackHandler, Linking, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { messageForApiCode } from "@/api/error-messages";
import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import type { ReceiptFlow } from "@/features/tracking/receipt-flow";
import { RECEIPT_NOT_STORED_TEXT } from "@/features/tracking/tracking-texts";
import { colors, radius, spacing, type } from "@/theme";
import { clockTime } from "./date-format";

const FAILED_TEXT = "Não foi possível tirar a foto neste celular. Tente de novo.";
const STILL_QUEUED_TEXT = "Ainda sem internet. O canhoto continua salvo.";
const FAR_TEXT = "A foto precisa ser tirada a até 2 km do destino.";

/** The photo's time, in local time, as "HH:MM". */
export function receiptTime(takenAt: string): string {
  return clockTime(takenAt);
}

const line = [type.body, { color: colors.label }];

export type ReceiptCameraProps = {
  flow: ReceiptFlow;
  /** Straight-line distance from the known phone position to the dropoff, when known. */
  distanceToDropoff?: number | null;
};

/** Native only: the delivery receipt camera and its states (section 6.4). */
export function ReceiptCamera({ flow, distanceToDropoff = null }: ReceiptCameraProps) {
  if (flow.cameraOpen) {
    return <CameraScreen flow={flow} />;
  }
  return <ReceiptStatus flow={flow} distanceToDropoff={distanceToDropoff} />;
}

function ReceiptStatus({
  flow,
  distanceToDropoff,
}: {
  flow: ReceiptFlow;
  distanceToDropoff: number | null;
}) {
  if (flow.queuedAt !== null) {
    return (
      <View style={{ gap: spacing.sm }}>
        <Text accessibilityRole="header" style={[type.headline, { color: colors.label }]}>
          Canhoto salvo no celular
        </Text>
        <Text selectable style={line}>
          {`Ele é enviado quando houver internet, e vale o horário da foto: ${receiptTime(flow.queuedAt)}.`}
        </Text>
        {flow.stillQueued ? <Notice message={STILL_QUEUED_TEXT} /> : null}
        <Button
          label="Enviar agora"
          busyLabel="Enviando…"
          busy={flow.busy}
          onPress={() => void flow.send()}
        />
      </View>
    );
  }
  if (flow.problem === "too_far") {
    return (
      <View style={{ gap: spacing.sm }}>
        <Text accessibilityRole="header" style={[type.headline, { color: colors.label }]}>
          Você está longe do destino
        </Text>
        <Text selectable style={line}>
          {FAR_TEXT}
        </Text>
        <Button label="Tentar de novo" onPress={flow.clearProblem} />
      </View>
    );
  }
  if (flow.problem === "gps") {
    return (
      <View style={{ gap: spacing.sm }}>
        <Text accessibilityRole="header" style={[type.headline, { color: colors.label }]}>
          Sem localização agora
        </Text>
        <Text selectable style={line}>
          Não conseguimos saber onde você está. Vá para um lugar aberto e tente de novo.
        </Text>
        <Button label="Tentar de novo" onPress={flow.clearProblem} />
      </View>
    );
  }
  if (flow.problem === "not_stored") {
    return (
      <View style={{ gap: spacing.sm }}>
        <Text accessibilityRole="header" style={[type.headline, { color: colors.label }]}>
          Foto não guardada
        </Text>
        <Text selectable style={line}>
          {RECEIPT_NOT_STORED_TEXT}
        </Text>
        <Button label="Tentar de novo" onPress={flow.clearProblem} />
      </View>
    );
  }
  if (flow.problem === "no_permission") {
    return (
      <View style={{ gap: spacing.sm }}>
        <Text accessibilityRole="header" style={[type.headline, { color: colors.label }]}>
          Sem acesso à câmera
        </Text>
        <Text selectable style={line}>
          Para enviar o canhoto, permita o uso da câmera nos ajustes do celular.
        </Text>
        <View style={{ gap: spacing.sm }}>
          <Button
            label="Abrir ajustes"
            busyLabel="Abrindo…"
            onPress={() => void Linking.openSettings()}
          />
          <Button label="Voltar" variant="secondary" onPress={flow.clearProblem} />
        </View>
      </View>
    );
  }
  if (flow.problem === "refused") {
    return (
      <View style={{ gap: spacing.sm }}>
        <Text accessibilityRole="header" style={[type.headline, { color: colors.label }]}>
          Foto não aceita
        </Text>
        <Text selectable style={line}>
          A foto não foi aceita. Tire outra.
        </Text>
        <Button
          label="Fotografar de novo"
          busyLabel="Abrindo…"
          busy={flow.opening}
          onPress={() => void flow.openCamera()}
        />
      </View>
    );
  }
  if (distanceToDropoff !== null && distanceToDropoff > RULES.RECEIPT_MAX_DISTANCE_METERS) {
    return (
      <View style={{ gap: spacing.sm }}>
        <Text selectable style={line}>
          {FAR_TEXT}
        </Text>
      </View>
    );
  }
  return (
    <View style={{ gap: spacing.sm }}>
      <Text style={line}>Entregou? Envie o canhoto.</Text>
      <FormAlert
        message={
          flow.problem === "failed"
            ? FAILED_TEXT
            : flow.refusal === null
              ? null
              : messageForApiCode(flow.refusal)
        }
      />
      <Button
        label="Fotografar canhoto"
        busyLabel="Abrindo…"
        busy={flow.opening}
        onPress={() => void flow.openCamera()}
      />
    </View>
  );
}

function CameraScreen({ flow }: { flow: ReceiptFlow }) {
  const insets = useSafeAreaInsets();
  const { cameraRef, busy, closeCamera, takePhoto } = flow;

  useEffect(() => {
    if (process.env.EXPO_OS === "web") return; // no hardware back on the web
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      closeCamera();
      return true;
    });
    return () => subscription.remove();
  }, [closeCamera]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.chrome }}>
      <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} />
      <View
        pointerEvents="none"
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: spacing.lg,
          paddingBottom: insets.bottom + 160,
        }}
      >
        <View
          pointerEvents="none"
          style={{
            width: "100%",
            maxWidth: 360,
            aspectRatio: 3 / 4,
            borderWidth: 2,
            borderColor: colors.chrome,
            borderRadius: radius.lg,
            padding: 2,
          }}
        >
          <View
            style={{
              flex: 1,
              borderWidth: 2,
              borderColor: colors.onChrome,
              borderRadius: radius.lg - 2,
            }}
          />
        </View>
      </View>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: insets.top + spacing.md,
          left: spacing.md,
          right: spacing.md,
          alignItems: "center",
        }}
      >
        <View
          style={{
            backgroundColor: colors.chrome,
            paddingVertical: spacing.sm,
            paddingHorizontal: spacing.md,
            borderRadius: radius.md,
          }}
        >
          <Text
            style={[
              type.headline,
              {
                color: colors.onChrome,
                textAlign: "center",
              },
            ]}
          >
            Enquadre o canhoto inteiro
          </Text>
        </View>
      </View>
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: insets.bottom + spacing.md,
          paddingHorizontal: spacing.md,
          gap: spacing.sm,
        }}
      >
        <Button
          label="Tirar foto e enviar"
          accessibilityLabel="Tirar foto e enviar"
          busyLabel="Enviando…"
          busy={busy}
          onPress={() => void takePhoto()}
        />
        <Button label="Cancelar" variant="secondary" disabled={flow.stored} onPress={closeCamera} />
      </View>
    </View>
  );
}
