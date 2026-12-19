import { formatCents, RULES } from "@rastreio/shared";
import type { NotificationKind } from "../db/schema.js";
import { appHomeLink } from "../mail/app-link.js";
import type { MailMessage } from "../mail/mailer.js";

export interface NotificationLoad {
  name: string | null;
  pickupAddress: string;
  dropoffAddress: string;
}

/** The part after the last " - " without the UF, as the app writes "São Paulo → Curitiba". */
export function cityOf(address: string): string {
  const separator = address.lastIndexOf(" - ");
  if (separator === -1) {
    return address;
  }
  return address
    .slice(separator + 3)
    .replace(/,\s*[A-Z]{2}$/, "")
    .trim();
}

/** The load name, or "Carga de {cidade} para {cidade}" (part 08 content rule). */
export function notificationLoadLabel(load: NotificationLoad): string {
  const name = load.name?.trim() ?? "";
  if (name.length > 0) {
    return name;
  }
  return `Carga de ${cityOf(load.pickupAddress)} para ${cityOf(load.dropoffAddress)}`;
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
    case "address_edited":
      return "O embarcador corrigiu um endereço";
    case "driver_released":
      return "Você foi liberado da carga";
    case "reward_available":
      return `Seus ${reward} já podem ser sacados`;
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
): string {
  const label = notificationLoadLabel(load);
  const link = appHomeLink(appUrl);
  switch (kind) {
    case "driver_linked":
      return [
        `Um motorista pegou a sua carga: ${label}.`,
        "",
        `Acompanhe no Rastreio Fácil: ${link}`,
      ].join("\n");
    case "tracking_started":
      return [
        `O rastreio da sua carga começou: ${label}.`,
        "",
        `Acompanhe no Rastreio Fácil: ${link}`,
      ].join("\n");
    case "load_completed":
      return [
        `Sua carga chegou: ${label}.`,
        "",
        `Veja os detalhes no Rastreio Fácil: ${link}`,
      ].join("\n");
    case "reward_pending":
      return [
        `A carga ${label} foi concluída.`,
        `O prêmio de ${reward} fica disponível para saque depois do período de segurança.`,
        "",
        `Acompanhe no Rastreio Fácil: ${link}`,
      ].join("\n");
    case "load_unproven":
      return [
        `A carga ${label} foi encerrada sem comprovação de entrega.`,
        "",
        `Veja os detalhes no Rastreio Fácil: ${link}`,
      ].join("\n");
    case "address_edited":
      return [
        `O embarcador corrigiu um endereço da carga ${label}.`,
        "",
        `Confira no Rastreio Fácil: ${link}`,
      ].join("\n");
    case "driver_released":
      return [
        `Você foi liberado da carga ${label}.`,
        "",
        `Você já pode pegar outra carga no Rastreio Fácil: ${link}`,
      ].join("\n");
    case "reward_available":
      return [
        `Seus ${reward} já podem ser sacados. O prêmio da carga ${label} passou do período de segurança.`,
        "",
        `Acesse o Rastreio Fácil: ${link}`,
      ].join("\n");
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
): MailMessage {
  return {
    to,
    subject: notificationSubject(kind),
    text: notificationText(kind, load, appUrl),
  };
}
