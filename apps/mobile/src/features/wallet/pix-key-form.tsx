import {
  PIX_KEY_TYPES,
  type PixKeyType,
  setPixKeyRequestSchema,
  type Wallet,
} from "@rastreio/shared";
import { useRef, useState } from "react";
import { Pressable, Text, type TextInputInstance, View } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import * as walletApi from "@/api/wallet-api";
import { FormAlert } from "@/components/form-alert";
import { PasswordField } from "@/components/password-field";
import { SubmitButton } from "@/components/submit-button";
import { TextField } from "@/components/text-field";
import { useAuth } from "@/features/auth/auth-context";
import { useSubmit } from "@/hooks/use-submit";
import { colors, radius, spacing, type } from "@/theme";

export const PIX_KEY_LABEL: Record<PixKeyType, string> = {
  cpf: "CPF",
  email: "E-mail",
  phone: "Celular",
  random: "Chave aleatória",
};

/**
 * Registers or changes the Pix key, with the password again. CPF, key and password live only in this
 * state and in the request body.
 */
export function PixKeyForm({ askCpf, onSaved }: { askCpf: boolean; onSaved(): void }) {
  const { api, accountScope } = useAuth();
  const [cpf, setCpf] = useState("");
  const [pixKeyType, setPixKeyType] = useState<PixKeyType>("cpf");
  const [pixKey, setPixKey] = useState("");
  const [password, setPassword] = useState("");
  const [invalid, setInvalid] = useState<string | null>(null);
  const submit = useSubmit<Wallet>();
  const passwordRef = useRef<TextInputInstance>(null);

  async function send(): Promise<void> {
    const body = { password, cpf: askCpf ? cpf : undefined, pixKeyType, pixKey };
    if (!setPixKeyRequestSchema.safeParse(body).success) {
      setInvalid("Confira o CPF, a chave Pix e a senha.");
      return;
    }
    setInvalid(null);
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result = await submit.submit(() => walletApi.setPixKey(api, scope, body));
    if (result?.ok) {
      onSaved();
    }
  }

  const failure =
    submit.error === null
      ? null
      : messageForSignedInAction(submit.error, { invalid_credentials: "Senha incorreta." });

  return (
    <View style={{ gap: spacing.md }}>
      <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
        A chave precisa ser do seu próprio CPF. Depois de salvar, o saque fica bloqueado por um
        tempo, por segurança.
      </Text>
      {askCpf ? (
        <TextField
          label="CPF"
          value={cpf}
          onChangeText={setCpf}
          disabled={submit.busy}
          keyboardType="number-pad"
          autoCorrect={false}
        />
      ) : null}
      <View
        accessibilityRole="radiogroup"
        style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}
      >
        {PIX_KEY_TYPES.map((option) => (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ checked: option === pixKeyType }}
            onPress={() => setPixKeyType(option)}
            style={{
              minHeight: 44,
              justifyContent: "center",
              paddingHorizontal: spacing.md,
              borderRadius: radius.md,
              // Thickness and weight mark the choice, not only the color.
              borderWidth: option === pixKeyType ? 3 : 1,
              borderColor: option === pixKeyType ? colors.tint : colors.fieldBorder,
            }}
          >
            <Text
              style={[
                type.body,
                {
                  color: colors.label,
                  fontWeight: option === pixKeyType ? "700" : "400",
                },
              ]}
            >
              {PIX_KEY_LABEL[option]}
            </Text>
          </Pressable>
        ))}
      </View>
      <TextField
        label="Chave Pix"
        value={pixKey}
        onChangeText={setPixKey}
        disabled={submit.busy}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <PasswordField
        ref={passwordRef}
        label="Senha"
        value={password}
        onChangeText={setPassword}
        disabled={submit.busy}
        autoComplete="current-password"
        textContentType="password"
      />
      <FormAlert message={invalid ?? failure} />
      <SubmitButton
        label="Salvar chave Pix"
        busyLabel="Salvando…"
        busy={submit.busy}
        disabled={submit.coolingDown}
        onPress={() => void send()}
      />
    </View>
  );
}
