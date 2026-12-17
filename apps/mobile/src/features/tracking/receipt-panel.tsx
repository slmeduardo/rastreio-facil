import { type DriverLoad, distanceMeters, RECEIPT_MAX_BYTES, RULES } from "@rastreio/shared";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useEffect, useRef, useState } from "react";
import { Linking, Text } from "react-native";
import { FormAlert } from "@/components/form-alert";
import { SubmitButton } from "@/components/submit-button";
import { useAuth } from "@/features/auth/auth-context";
import { colors, type } from "@/theme";
import { currentPosition } from "./location-updates";
import { trackingStore } from "./tracking-store";
import { uploadPending } from "./upload-queue";

const TOO_FAR = "A foto precisa ser tirada a até 2 km do destino.";
const FAILED = "Não foi possível tirar a foto neste celular. Tente de novo.";
const REFUSED = "A foto não foi aceita. Tire outra.";
const NO_CAMERA = "Para enviar o canhoto, permita o uso da câmera nos ajustes do celular.";

/** Native only: the delivery receipt photo, which ends the load (section 6.4). */
export function ReceiptPanel({ load, onSent }: { load: DriverLoad; onSent(): void }) {
  const { api, accountScope } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const line = [type.body, { color: colors.label }];

  useEffect(() => {
    void trackingStore.getReceipt().then(
      (receipt) => setWaiting(receipt !== null),
      () => {},
    );
  }, []);

  async function send(): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    setBusy(true);
    // A run already past the points may not carry this photo: it stays for the next one.
    const result = await uploadPending(api, scope).catch(() => "kept" as const);
    setBusy(false);
    if (result === "ended") {
      onSent();
    } else if ((await trackingStore.getReceipt()) === null) {
      // Refused, now or by a background run.
      setWaiting(false);
      setProblem(REFUSED);
    }
  }

  async function openCamera(): Promise<void> {
    setProblem(null);
    const granted = permission?.granted || (await requestPermission()).granted;
    if (granted) {
      setOpen(true);
    } else {
      setProblem(NO_CAMERA);
    }
  }

  async function takePhoto(): Promise<void> {
    setBusy(true);
    setProblem(null);
    try {
      const picture = await camera.current?.takePictureAsync({ base64: true, quality: 0.4 });
      const takenAt = new Date().toISOString();
      const photoBase64 = picture?.base64;
      if (!photoBase64 || photoBase64.length > Math.ceil(RECEIPT_MAX_BYTES / 3) * 4) {
        setProblem(FAILED);
        return;
      }
      const position = await currentPosition();
      if (distanceMeters(position, load.dropoff) > RULES.RECEIPT_MAX_DISTANCE_METERS) {
        setProblem(TOO_FAR);
        return;
      }
      await trackingStore.setReceipt(load.id, { ...position, takenAt, photoBase64 });
      setWaiting(true);
      setOpen(false);
      await send();
    } catch {
      setProblem(FAILED); // never log: the error may carry a position or a file path
    } finally {
      setBusy(false);
    }
  }

  if (waiting) {
    return (
      <>
        <Text style={line}>
          Canhoto guardado no celular. Ele é enviado quando houver internet, e vale o horário da
          foto.
        </Text>
        <SubmitButton
          label="Enviar agora"
          busyLabel="Enviando…"
          busy={busy}
          onPress={() => void send()}
        />
      </>
    );
  }
  return (
    <>
      <Text style={line}>Entregou? Envie o canhoto.</Text>
      <FormAlert message={problem} />
      {problem === NO_CAMERA ? (
        <SubmitButton
          label="Abrir ajustes"
          busyLabel="Abrindo…"
          onPress={() => void Linking.openSettings()}
        />
      ) : null}
      {open ? (
        <>
          <CameraView ref={camera} style={{ aspectRatio: 3 / 4, width: "100%" }} />
          <SubmitButton
            label="Tirar foto e enviar"
            busyLabel="Enviando…"
            busy={busy}
            onPress={() => void takePhoto()}
          />
        </>
      ) : (
        <SubmitButton
          label="Fotografar canhoto"
          busyLabel="Abrindo…"
          onPress={() => void openCamera()}
        />
      )}
    </>
  );
}
