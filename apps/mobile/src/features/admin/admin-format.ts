import type {
  AdminFraudFlag,
  AdminFraudFlagKind,
  AdminLoadOutcome,
  AdminLoadStatus,
  AdminLoadSummary,
  AdminPix,
  AdminPixCharge,
  AdminRole,
  AdminUserDevice,
  AdminWallet,
  AppPlatform,
  LoadTimelineEvent,
  MoneyRequestKind,
  MoneyRequestStatus,
  ShipperCredits,
  UserRole,
} from "@rastreio/shared";

export const DEVICE_PLATFORM_LABEL: Record<AppPlatform, string> = {
  ios: "iOS",
  android: "Android",
  web: "Web",
};

export function devicePlatformLabel(platform: AdminUserDevice["platform"]): string {
  return platform === null ? "Plataforma desconhecida" : DEVICE_PLATFORM_LABEL[platform];
}

export function fraudFlagTitle(flag: Pick<AdminFraudFlag, "kind" | "details">): string {
  if (flag.kind === "shared_device") {
    const accounts = typeof flag.details.accounts === "number" ? flag.details.accounts : 0;
    return `Mesmo aparelho em ${accounts} contas`;
  }
  return FRAUD_KIND_LABEL[flag.kind];
}

export const ADMIN_ROLE_LABEL: Record<AdminRole, string> = {
  superadmin: "Superadmin",
  support: "Suporte",
};

export const USER_ROLE_LABEL: Record<UserRole, string> = {
  driver: "Motorista",
  shipper: "Embarcador",
};

export const FRAUD_KIND_LABEL: Record<AdminFraudFlagKind, string> = {
  mocked_location: "Localização simulada",
  fast_receipt: "Canhoto rápido demais",
  short_trip: "Viagem curta demais",
  repeated_pair: "Par repetido",
  many_releases: "Muitas liberações",
  shared_device: "Mesmo aparelho",
};

const LOAD_STATUS_LABEL: Record<Exclude<AdminLoadStatus, "closed">, string> = {
  awaiting_payment: "Aguardando pagamento",
  payment_expired: "Pix vencido",
  paid: "Paga",
  linked: "Motorista vinculado",
  tracking: "Em rastreio",
};

const LOAD_OUTCOME_LABEL: Record<AdminLoadOutcome, string> = {
  completed: "Concluída",
  cancelled: "Cancelada",
  code_expired: "Código vencido",
  low_coverage: "Cobertura baixa",
  unproven_delivery: "Entrega não comprovada",
};

export const TIMELINE_LABEL: Record<Exclude<LoadTimelineEvent["kind"], "closed">, string> = {
  created: "Carga criada",
  paid: "Pagamento confirmado",
  driver_linked: "Motorista vinculado",
  driver_released: "Motorista saiu da carga",
  address_edited: "Endereço corrigido",
  tracking_started: "Rastreio iniciado",
  shipper_closed: "Encerrada pelo embarcador",
  receipt_sent: "Canhoto enviado",
  outcome_corrected: "Entrega confirmada pelo suporte",
};

export const WALLET_ENTRY_LABEL: Record<AdminWallet["entries"][number]["kind"], string> = {
  reward: "Prêmio",
  withdrawal: "Saque",
  withdrawal_reversal: "Estorno de saque",
  account_deleted_forfeit: "Saldo perdido na exclusão",
  reward_forfeit: "Prêmio retido pelo suporte",
  reserve_credit: "Crédito do fundo de reserva",
  reward_correction: "Prêmio da entrega confirmada",
};

export const WITHDRAWAL_STATUS_LABEL: Record<AdminWallet["withdrawals"][number]["status"], string> =
  {
    processing: "Em processamento",
    paid: "Pago",
    failed: "Falhou",
  };

export const CREDIT_ENTRY_LABEL: Record<ShipperCredits["entries"][number]["kind"], string> = {
  cancelled: "Carga cancelada",
  code_expired: "Código vencido",
  applied_to_load: "Usado em carga",
  released_from_load: "Devolvido da carga",
  account_deleted_forfeit: "Perdido na exclusão",
  refunded: "Devolvido por Pix",
  reserve_credit: "Crédito do fundo de reserva",
};

export const MONEY_REQUEST_KIND_LABEL: Record<MoneyRequestKind, string> = {
  reward_hold_decision: "Decidir análise do prêmio",
  pix_refund: "Devolver Pix",
  credit_refund: "Devolver crédito por Pix",
  reserve_payout: "Pagar do fundo de reserva",
  outcome_correction: "Corrigir: entrega comprovada",
};

export const MONEY_REQUEST_STATUS_LABEL: Record<MoneyRequestStatus, string> = {
  pending: "Aguardando aprovação",
  executed: "Executado",
  rejected: "Recusado",
  cancelled: "Cancelado",
  failed: "Falhou no provedor",
  expired: "Venceu",
};

export const PIX_CHARGE_STATUS_LABEL: Record<AdminPixCharge["status"], string> = {
  creating: "Criando",
  pending: "Aguardando pagamento",
  paid: "Paga",
  expired: "Vencida",
  failed: "Falhou",
};

export const PIX_PAYMENT_DISPOSITION_LABEL: Record<
  AdminPix["payments"][number]["disposition"],
  string
> = {
  applied: "Aplicado à carga",
  late: "Chegou depois do prazo",
  duplicate: "Pagamento repetido",
  amount_mismatch: "Valor diferente da cobrança",
};

export const PIX_REVERSAL_REASON_LABEL: Record<AdminPix["reversals"][number]["reason"], string> = {
  med: "MED (contestação no banco)",
  refund: "Devolução",
};

export const PIX_REVERSAL_ORIGIN_LABEL: Record<AdminPix["reversals"][number]["origin"], string> = {
  webhook: "Aviso do provedor",
  support: "Suporte",
};

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function adminLoadStatusLabel(load: {
  status: AdminLoadStatus;
  outcome: AdminLoadOutcome | null;
}): string {
  if (load.status !== "closed") {
    return LOAD_STATUS_LABEL[load.status];
  }
  return load.outcome === null ? "Encerrada" : LOAD_OUTCOME_LABEL[load.outcome];
}

export function adminLoadTitle(load: AdminLoadSummary): string {
  const name = load.name?.trim() ?? "";
  return name.length > 0 ? name : `${load.pickup.address} → ${load.dropoff.address}`;
}
