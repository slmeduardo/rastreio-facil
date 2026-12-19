import { type DriverLoad, distanceMeters, RECEIPT_MAX_BYTES, RULES } from "@rastreio/shared";
import { type CameraView, useCameraPermissions } from "expo-camera";
import { File } from "expo-file-system";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { correctedNow } from "@/api/server-clock";
import { useAuth } from "@/features/auth/auth-context";
import { currentPosition, requestForegroundLocationPermission } from "./location-updates";
import { trackingStore } from "./tracking-store";
import type { ReceiptRefusalCode } from "./tracking-types";
import { uploadPending } from "./upload-queue";

export type ReceiptProblem =
  | "too_far"
  | "no_permission"
  | "refused"
  | "failed"
  | "gps"
  | "not_stored";

export type ReceiptFlow = {
  cameraRef: RefObject<CameraView | null>;
  cameraOpen: boolean;
  queuedAt: string | null;
  /** The photo was stored on the device; "Cancelar" no longer discards it. */
  stored: boolean;
  busy: boolean;
  opening: boolean;
  problem: ReceiptProblem | null;
  /** The API code of a receipt refused in background, shown until a new photo is taken. */
  refusal: ReceiptRefusalCode | null;
  /** The last "Enviar agora" kept the photo queued (still without internet). */
  stillQueued: boolean;
  openCamera(): Promise<void>;
  closeCamera(): void;
  takePhoto(): Promise<void>;
  send(): Promise<void>;
  refreshStored(): Promise<void>;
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
  const [stored, setStored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<ReceiptProblem | null>(null);
  const [refusal, setRefusal] = useState<ReceiptRefusalCode | null>(null);
  const [stillQueued, setStillQueued] = useState(false);
  const attemptRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const refreshStored = useCallback(async (): Promise<void> => {
    try {
      const [receipt, refusalCode] = await Promise.all([
        trackingStore.getReceipt(),
        trackingStore.getReceiptRefusal(),
      ]);
      setQueuedAt(receipt?.takenAt ?? null);
      setStored(receipt !== null);
      setRefusal(receipt === null ? refusalCode : null);
    } catch {
      // Keep the last stored state.
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([trackingStore.getReceipt(), trackingStore.getReceiptRefusal()]).then(
      ([receipt, refusalCode]) => {
        if (active) {
          setQueuedAt(receipt?.takenAt ?? null);
          setStored(receipt !== null);
          setRefusal(receipt === null ? refusalCode : null);
        }
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, []);

  // Cancelar and the hardware back always work, even while the photo waits for the GPS.
  const closeCamera = useCallback(() => {
    attemptRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setCameraOpen(false);
    setBusy(false);
  }, []);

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
      setStored(false);
      const code = await trackingStore.getReceiptRefusal().catch(() => null);
      if (code !== null) {
        setRefusal(code);
        setProblem(null);
      } else {
        setProblem("refused");
      }
    } else {
      setStillQueued(true);
    }
  }

  async function openCamera(): Promise<void> {
    if (opening || busy) {
      return;
    }
    setProblem(null);
    setStored(false);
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
    const attempt = ++attemptRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setProblem(null);
    try {
      const picture = await cameraRef.current?.takePictureAsync({ base64: true, quality: 0.4 });
      deleteCachedPhoto(picture?.uri);
      if (attemptRef.current !== attempt) {
        return;
      }
      const takenAt = new Date(correctedNow()).toISOString();
      const photoBase64 = picture?.base64;
      if (!photoBase64 || photoBase64.length > Math.ceil(RECEIPT_MAX_BYTES / 3) * 4) {
        setCameraOpen(false);
        setProblem("failed");
        return;
      }
      let position: { lat: number; lng: number; isMocked: boolean };
      try {
        if (!(await requestForegroundLocationPermission())) {
          if (attemptRef.current === attempt) {
            setCameraOpen(false);
            setProblem("gps");
          }
          return;
        }
        position = await currentPosition(controller.signal);
      } catch {
        if (attemptRef.current === attempt) {
          setCameraOpen(false);
          setProblem("gps");
        }
        return;
      }
      if (attemptRef.current !== attempt) {
        return;
      }
      if (distanceMeters(position, load.dropoff) > RULES.RECEIPT_MAX_DISTANCE_METERS) {
        setCameraOpen(false);
        setProblem("too_far");
        return;
      }
      const stored = await trackingStore.setReceipt(load.id, {
        lat: position.lat,
        lng: position.lng,
        isMocked: position.isMocked,
        takenAt,
        photoBase64,
      });
      if (attemptRef.current !== attempt) {
        return;
      }
      if (!stored) {
        setStored(false);
        setCameraOpen(false);
        setProblem("not_stored");
        return;
      }
      setStored(true);
      setQueuedAt(takenAt);
      setRefusal(null);
      setCameraOpen(false);
      await send();
    } catch {
      if (attemptRef.current === attempt) {
        // Never log: the error may carry a position or a file path.
        setCameraOpen(false);
        setProblem("failed");
      }
    } finally {
      if (attemptRef.current === attempt) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  }

  return {
    cameraRef,
    cameraOpen,
    queuedAt,
    stored,
    busy,
    opening,
    problem,
    refusal,
    stillQueued,
    openCamera,
    closeCamera,
    takePhoto,
    send,
    refreshStored,
    clearProblem: () => setProblem(null),
  };
}
