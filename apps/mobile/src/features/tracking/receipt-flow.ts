import { type DriverLoad, distanceMeters, RECEIPT_MAX_BYTES, RULES } from "@rastreio/shared";
import { type CameraView, useCameraPermissions } from "expo-camera";
import { File } from "expo-file-system";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { correctedNow } from "@/api/server-clock";
import { useAuth } from "@/features/auth/auth-context";
import { currentPosition } from "./location-updates";
import { trackingStore } from "./tracking-store";
import { uploadPending } from "./upload-queue";

export type ReceiptProblem = "too_far" | "no_permission" | "refused" | "failed" | "gps";

export type ReceiptFlow = {
  cameraRef: RefObject<CameraView | null>;
  cameraOpen: boolean;
  queuedAt: string | null;
  busy: boolean;
  opening: boolean;
  problem: ReceiptProblem | null;
  /** The last "Enviar agora" kept the photo queued (still without internet). */
  stillQueued: boolean;
  openCamera(): Promise<void>;
  closeCamera(): void;
  takePhoto(): Promise<void>;
  send(): Promise<void>;
  clearProblem(): void;
};

function deleteCachedPhoto(uri: string | undefined): void {
  if (uri === undefined) {
    return;
  }
  try {
    new File(uri).delete();
  } catch {
    // Best effort: never log a file path.
  }
}

/** Native only: permission, photo, distance check, queue and upload of the delivery receipt. */
export function useReceipt(load: DriverLoad, onSent: () => void): ReceiptFlow {
  const { api, accountScope } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [queuedAt, setQueuedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<ReceiptProblem | null>(null);
  const [stillQueued, setStillQueued] = useState(false);

  useEffect(() => {
    let active = true;
    void trackingStore.getReceipt().then(
      (receipt) => {
        if (active) {
          setQueuedAt(receipt?.takenAt ?? null);
        }
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, []);

  const closeCamera = useCallback(() => {
    if (!busy) {
      setCameraOpen(false);
    }
  }, [busy]);

  async function send(): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    setBusy(true);
    setStillQueued(false);
    // A run already past the points may not carry this photo: it stays for the next one.
    const result = await uploadPending(api, scope).catch(() => "kept" as const);
    setBusy(false);
    if (result === "ended") {
      onSent();
    } else if ((await trackingStore.getReceipt()) === null) {
      // Refused, now or by a background run.
      setQueuedAt(null);
      setProblem("refused");
    } else {
      setStillQueued(true);
    }
  }

  async function openCamera(): Promise<void> {
    if (opening || busy) {
      return;
    }
    setProblem(null);
    setOpening(true);
    try {
      const granted = permission?.granted || (await requestPermission()).granted;
      if (granted) {
        setCameraOpen(true);
      } else {
        setProblem("no_permission");
      }
    } catch {
      setProblem("no_permission");
    } finally {
      setOpening(false);
    }
  }

  async function takePhoto(): Promise<void> {
    if (busy) {
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const picture = await cameraRef.current?.takePictureAsync({ base64: true, quality: 0.4 });
      const takenAt = new Date(correctedNow()).toISOString();
      const photoBase64 = picture?.base64;
      deleteCachedPhoto(picture?.uri);
      if (!photoBase64 || photoBase64.length > Math.ceil(RECEIPT_MAX_BYTES / 3) * 4) {
        setCameraOpen(false);
        setProblem("failed");
        return;
      }
      let position: { lat: number; lng: number; isMocked: boolean };
      try {
        position = await currentPosition();
      } catch {
        setCameraOpen(false);
        setProblem("gps");
        return;
      }
      if (distanceMeters(position, load.dropoff) > RULES.RECEIPT_MAX_DISTANCE_METERS) {
        setCameraOpen(false);
        setProblem("too_far");
        return;
      }
      await trackingStore.setReceipt(load.id, { ...position, takenAt, photoBase64 });
      setQueuedAt(takenAt);
      setCameraOpen(false);
      await send();
    } catch {
      // Never log: the error may carry a position or a file path.
      setCameraOpen(false);
      setProblem("failed");
    } finally {
      setBusy(false);
    }
  }

  return {
    cameraRef,
    cameraOpen,
    queuedAt,
    busy,
    opening,
    problem,
    stillQueued,
    openCamera,
    closeCamera,
    takePhoto,
    send,
    clearProblem: () => setProblem(null),
  };
}
