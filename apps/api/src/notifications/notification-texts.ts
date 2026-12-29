import { formatCents, RULES } from "@rastreio/shared";
import type { NotificationKind } from "../db/schema.js";
import { appHomeLink } from "../mail/app-link.js";
import type { MailMessage } from "../mail/mailer.js";

export interface NotificationLoad {
  name: string | null;
  pickupAddress: string;
  dropoffAddress: string;
}

export interface NotificationExtra {
  /** Quoted in `reward_held`; absent only outside production/unit calls. */
  supportEmail?: string | undefined;
  /**
   * Effective release date of the reward (`wallet_entry_available_at`) for `reward_held`; null or
   * absent when the load has no reward entry yet (not completed).
   */
  rewardAvailableAt?: Date | string | null | undefined;
  /**
   * Support's message for `reward_forfeited` (Part 28); never logged by the API, except the dev
   * console mailer (MAIL_TRANSPORT=console, local dev only), which prints the whole e-mail by design.
   */
  driverMessage?: string | null | undefined;
}

/** Same fallback as the account deletion email: production requires `SUPPORT_EMAIL`. */
const SUPPORT_FALLBACK = "o endereço de suporte publicado nos termos de uso";

/** `dd/mm` in the São Paulo time zone, as the app shows short dates. */
const REVIEW_DATE = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
});

/**
 * The city of an address: the part after the last " - ", without the UF (", SP"), as the app writes
 * "São Paulo → Curitiba". Returns null when the address cannot be reduced to a city: an address
 * without the " - " separator could be free text or a full street address, and "Ponto no mapa
 * (lat, lng)" carries coordinates. Neither may ever be put in an e-mail.
 */
export function cityOf(address: string): string | null {
  const trimmed = address.trim();
  if (trimmed.toLowerCase().startsWith("ponto no mapa")) {
    return null;
  }
  const separator = trimmed.lastIndexOf(" - ");
  if (separator === -1) {
    return null;
  }
  const city = trimmed
    .slice(separator + 3)
    .replace(/,\s*[A-Z]{2}$/, "")
    .trim();
  return city.length > 0 ? city : null;
}

/** Shipper free text: control characters, line breaks and runs of whitespace become single spaces. */
function cleanedLoadName(name: string | null): string {
  if (name === null) {
    return "";
  }
  return name
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The load label: `Carga “{name}”` when the shipper named it, otherwise
 * `Carga de {cidade} para {cidade}` when both addresses give a city, or "Sua carga" when either
 * city is unavailable (part 08 content rule). Never a full address or coordinates.
 */
export function notificationLoadLabel(load: NotificationLoad): string {
  const name = cleanedLoadName(load.name);
  if (name.length > 0) {
    return `Carga “${name}”`;
  }
  const pickup = cityOf(load.pickupAddress);
  const dropoff = cityOf(load.dropoffAddress);
  if (pickup === null || dropoff === null) {
    return "Sua carga";
  }
  return `Carga de ${pickup} para ${dropoff}`;
}

/** Lowercases only the first letter so the label fits after an article mid-sentence. */
function inlineLabel(label: string): string {
  return label.charAt(0).toLowerCase() + label.slice(1);
}

/** Intl puts a non-breaking space after R$; plain text uses a normal one. */
const reward = formatCents(RULES.DRIVER_REWARD_CENTS).replace(/\u00a0/g, " ");

/** The exact subject of each notification kind (spec 08). */
export function notificationSubject(kind: NotificationKind): string {
  switch (kind) {
    case "driver_linked":
      return "Um motorista pegou a sua carga";
    case "tracking_started":
      return "O rastreio da sua carga começou";
    case "load_completed":
      return "Sua carga chegou";
    case "reward_pending":
      return `Carga concluída: ${reward} a caminho`;
    case "load_unproven":
      return "Sua carga foi encerrada sem comprovação";
    case "load_cancelled":
      return "A carga foi cancelada pelo embarcador";
    case "address_edited":
      return "O embarcador corrigiu um endereço";
    case "driver_released":
      return "Você foi liberado da carga";
    case "reward_available":
      return `Seus ${reward} já podem ser sacados`;
    case "reward_held":
      return "Prêmio em análise";
    case "reward_released":
      return "Prêmio liberado";
    case "reward_forfeited":
      return "Prêmio retido";
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

/**
 * Plain-text body: pt-BR, the load label (never a full address), the R$ amount from RULES where it
 * applies, and the app link. No codes or another person's data.
 */
export function notificationText(
  kind: NotificationKind,
  load: NotificationLoad,
  appUrl: string,
  extra: NotificationExtra = {},
): string {
  const label = notificationLoadLabel(load);
  const inline = inlineLabel(label);
  const link = appHomeLink(appUrl);
  switch (kind) {
    case "driver_linked":
      return [`Um motorista pegou a ${inline}.`, "", `Acompanhe no Rastreio Fácil: ${link}`].join(
        "\n",
      );
    case "tracking_started":
      return [`O rastreio da ${inline} começou.`, "", `Acompanhe no Rastreio Fácil: ${link}`].join(
        "\n",
      );
    case "load_completed":
      return [`${label} chegou.`, "", `Veja os detalhes no Rastreio Fácil: ${link}`].join("\n");
    case "reward_pending":
      return [
        `${label} foi concluída.`,
        `O prêmio de ${reward} fica disponível para saque depois do período de segurança.`,
        "",
        `Acompanhe no Rastreio Fácil: ${link}`,
      ].join("\n");
    case "load_unproven":
      return [
        `${label} foi encerrada sem comprovação de entrega.`,
        "",
        `Veja os detalhes no Rastreio Fácil: ${link}`,
      ].join("\n");
    case "load_cancelled":
      return [
        `${label} foi cancelada pelo embarcador.`,
        "O código desta carga não funciona mais.",
        "",
        `Você já pode pegar outra carga no Rastreio Fácil: ${link}`,
      ].join("\n");
    case "address_edited":
      return [
        `O embarcador corrigiu um endereço da ${inline}.`,
        "",
        `Confira no Rastreio Fácil: ${link}`,
      ].join("\n");
    case "driver_released":
      return [
        `Você foi liberado da ${inline}.`,
        "",
        `Você já pode pegar outra carga no Rastreio Fácil: ${link}`,
      ].join("\n");
    case "reward_available":
      return [
        `Seus ${reward} já podem ser sacados. O prêmio da ${inline} passou do período de segurança.`,
        "",
        `Acesse o Rastreio Fácil: ${link}`,
      ].join("\n");
    case "reward_held": {
      const support = extra.supportEmail ?? SUPPORT_FALLBACK;
      const supportLine = `Se discordar, responda este e-mail ou escreva para ${support}.`;
      if (extra.rewardAvailableAt != null) {
        const availableAt =
          extra.rewardAvailableAt instanceof Date
            ? extra.rewardAvailableAt
            : new Date(extra.rewardAvailableAt);
        const until = REVIEW_DATE.format(availableAt);
        return [
          `${label} está com o prêmio em análise até ${until}.`,
          "O prêmio é liberado nessa data se não houver decisão.",
          supportLine,
          "",
          `Acompanhe no Rastreio Fácil: ${link}`,
        ].join("\n");
      }
      const reviewDays = RULES.REWARD_REVIEW_HOURS / 24;
      return [
        `${label} está com o prêmio em análise.`,
        `Se a carga for concluída, o prêmio fica em análise e é liberado ${reviewDays} dias depois da conclusão se não houver decisão.`,
        supportLine,
        "",
        `Acompanhe no Rastreio Fácil: ${link}`,
      ].join("\n");
    }
    case "reward_released":
      return [
        `${label}: o prêmio de ${reward} foi liberado e já está disponível para saque.`,
        "",
        `Acesse o Rastreio Fácil: ${link}`,
      ].join("\n");
    case "reward_forfeited": {
      const message = extra.driverMessage?.trim() ?? "";
      const lines = [`${label}: o prêmio de ${reward} foi retido pelo suporte.`];
      if (message.length > 0) lines.push("", message);
      lines.push(
        "",
        `Acompanhe no Rastreio Fácil: ${link}`,
        "",
        "Se discordar, responda este e-mail.",
      );
      return lines.join("\n");
    }
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

export function notificationMail(
  to: string,
  kind: NotificationKind,
  load: NotificationLoad,
  appUrl: string,
  extra: NotificationExtra = {},
): MailMessage {
  return {
    to,
    subject: notificationSubject(kind),
    text: notificationText(kind, load, appUrl, extra),
  };
}
