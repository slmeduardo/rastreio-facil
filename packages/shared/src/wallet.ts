import { z } from "zod";
import { emailSchema, PASSWORD_MAX_LENGTH } from "./auth.ts";
import { RULES } from "./rules.ts";

/** The driver wallet (sections 3, 4.4 and 4.5). CPF and Pix key are personal data: never log them. */

function checkDigit(digits: string): number {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) sum += Number(digits[i]) * (digits.length + 1 - i);
  const rest = (sum * 10) % 11;
  return rest === 10 ? 0 : rest;
}

export function isValidCpf(digits: string): boolean {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false;
  return (
    checkDigit(digits.slice(0, 9)) === Number(digits[9]) &&
    checkDigit(digits.slice(0, 10)) === Number(digits[10])
  );
}

/** Accepts the usual punctuation; the result is the 11 digits. */
export const cpfSchema = z
  .string()
  .max(20)
  .transform((value) => value.replace(/[.\-\s]/g, ""))
  .refine(isValidCpf);

export const PIX_KEY_TYPES = ["cpf", "email", "phone", "random"] as const;
export type PixKeyType = (typeof PIX_KEY_TYPES)[number];

const PIX_KEY_SCHEMAS: Record<PixKeyType, z.ZodType<string, string>> = {
  cpf: cpfSchema,
  email: emailSchema,
  phone: z
    .string()
    .max(30)
    .transform((value) => value.replace(/[()\-\s]/g, ""))
    .transform((value) => (value.startsWith("+") ? value : `+55${value}`))
    .refine((value) => /^\+55\d{10,11}$/.test(value)),
  random: z.string().trim().toLowerCase().pipe(z.uuid()),
};

/** Registers or changes the Pix key. The password is asked again (step-up). */
export const setPixKeyRequestSchema = z
  .object({
    password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
    /** Required the first time only; it never changes afterwards. */
    cpf: cpfSchema.optional(),
    pixKeyType: z.enum(PIX_KEY_TYPES),
    pixKey: z.string().min(1).max(140),
  })
  .transform((body, ctx) => {
    const key = PIX_KEY_SCHEMAS[body.pixKeyType].safeParse(body.pixKey);
    // A CPF key must be the CPF of the account.
    const other = body.pixKeyType === "cpf" && body.cpf !== undefined && key.data !== body.cpf;
    if (!key.success || other) {
      ctx.addIssue({ code: "custom", path: ["pixKey"], message: "invalid" });
      return z.NEVER;
    }
    return { ...body, pixKey: key.data };
  });
export type SetPixKeyRequest = z.input<typeof setPixKeyRequestSchema>;

export const WITHDRAWAL_PURPOSES = ["regular", "account_closing"] as const;
export type WithdrawalPurpose = (typeof WITHDRAWAL_PURPOSES)[number];

export const withdrawalRequestSchema = z
  .object({
    /** One per confirmation; repeating it never pays twice. */
    requestId: z.uuid(),
    amountCents: z.int().positive().max(100_000_000),
    /** The fee shown to the driver: another one now is `409 quote_changed`. */
    feeCents: z.int().nonnegative(),
    /**
     * `account_closing` withdraws the whole balance, even below the minimum (Part 27); the API checks
     * that the amount is the whole balance. A regular withdrawal keeps the minimum (section 4.5).
     */
    purpose: z.enum(WITHDRAWAL_PURPOSES).default("regular"),
  })
  .refine(
    (body) => body.purpose === "account_closing" || body.amountCents >= RULES.MIN_WITHDRAWAL_CENTS,
    {
      path: ["amountCents"],
    },
  );
export type WithdrawalRequest = z.input<typeof withdrawalRequestSchema>;

export const WITHDRAWAL_STATUSES = ["processing", "paid", "failed"] as const;

export const walletEntrySchema = z.object({
  id: z.uuid(),
  kind: z.enum([
    "reward",
    "withdrawal",
    "withdrawal_reversal",
    "account_deleted_forfeit",
    "reward_forfeit",
    "reserve_credit",
    "reward_correction",
  ]),
  amountCents: z.int(),
  createdAt: z.iso.datetime(),
  /** Effective date: when the amount becomes withdrawable. */
  availableAt: z.iso.datetime(),
  /** Release date of a reward under review if nobody decides; null on every other entry (Part 27). */
  heldUntil: z.iso.datetime().nullable(),
  withdrawal: z
    .object({ status: z.enum(WITHDRAWAL_STATUSES), feeCents: z.int().nonnegative() })
    .nullable(),
});
export type WalletEntry = z.infer<typeof walletEntrySchema>;

export const walletSchema = z.object({
  availableCents: z.int().nonnegative(),
  /** Earned, still in the safety period. */
  pendingCents: z.int().nonnegative(),
  /** A promise of the active load, not balance. */
  expectedCents: z.int().nonnegative(),
  emailVerified: z.boolean(),
  /** Masked: the full CPF and key never leave the API. */
  payout: z
    .object({ cpf: z.string(), pixKeyType: z.enum(PIX_KEY_TYPES), pixKey: z.string() })
    .nullable(),
  /** Withdrawals wait until then after a key or password change. */
  blockedUntil: z.iso.datetime().nullable(),
  /** Fee of withdrawing the whole available balance. */
  feeCents: z.int().nonnegative(),
  history: z.array(walletEntrySchema),
});
export type Wallet = z.infer<typeof walletSchema>;
