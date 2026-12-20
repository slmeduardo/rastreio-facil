import { formatCents, type Load } from "@rastreio/shared";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { SubmitButton } from "@/components/submit-button";
import { Notice } from "@/components/ui/notice";
import { Totem } from "@/components/ui/totem";
import { colors, type } from "@/theme";
import { PixQr } from "./pix-qr";

const PIX_EXPIRED = "Pix vencido. Nada foi cobrado. Crie outra carga.";
export const PIX_CLOCK_ENDED = "Prazo do Pix acabou. Se você pagou agora, aguarde a confirmação.";

/** "29:41" from milliseconds left; never negative. */
export function formatCountdown(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

/** Copies on the web; elsewhere, and if refused, the text stays selectable. */
function CopyPixButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const clipboard = process.env.EXPO_OS === "web" ? globalThis.navigator?.clipboard : undefined;
  return clipboard === undefined ? null : (
    <SubmitButton
      label={copied ? "Pix copiado" : "Copiar Pix copia e cola"}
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

/** The Pix of a load awaiting payment: QR, copy-and-paste code and countdown (rule 4.2). */
export function PixPayment({ pix }: { pix: NonNullable<Load["pix"]> }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const remaining = new Date(pix.expiresAt).getTime() - now;
  const code = pix.copyPasteCode;
  const line = [type.body, { color: colors.label }];

  if (pix.status === "expired") {
    return <Notice message={PIX_EXPIRED} />;
  }
  if (remaining <= 0) {
    return <Notice message={PIX_CLOCK_ENDED} />;
  }
  if (code === null) {
    return <Text style={line}>Gerando o Pix…</Text>;
  }
  return (
    <>
      <Totem
        placement="standalone"
        title="Aguardando o Pix"
        items={[
          { value: formatCents(pix.totalCents), label: "valor" },
          { value: formatCountdown(remaining), label: "vence em" },
        ]}
      />
      <View style={{ alignItems: "center" }}>
        <PixQr value={code} />
      </View>
      <Text style={line}>Pix copia e cola:</Text>
      <Text selectable style={[type.footnote, { color: colors.label }]}>
        {code}
      </Text>
      <CopyPixButton text={code} />
    </>
  );
}
