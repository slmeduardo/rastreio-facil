import { formatCents, type Load } from "@rastreio/shared";
import { codeGroups } from "@/components/ui/code-chips";
import { loadTitle, routeLabel } from "./load-name";
import { loadStatusLabel } from "./load-status";

export function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/** "152 km" from 10; "3,2 km" below 10. */
export function formatKm(km: number): string {
  if (km >= 10) {
    return `${Math.round(km)} km`;
  }
  return `${km.toFixed(1).replace(".", ",")} km`;
}

export type LoadRowView = {
  code: string | null;
  title: string;
  detail: string;
  figure: string | null;
  figureNote: string | null;
  quiet: boolean;
};

/** What one row of the shipper's list shows in each state (spec 04, "Linha da lista"). */
export function loadRowView(load: Load): LoadRowView {
  const code = load.code === null ? null : codeGroups(load.code).join(" ");
  const title = loadTitle(load);
  const hasName = load.name !== null && load.name !== "";
  const detail = (text: string) => (hasName ? `${routeLabel(load)} · ${text}` : text);

  switch (load.status) {
    case "awaiting_payment": {
      const text = detail("Aguardando Pix");
      if (load.pix === null) {
        return { code, title, detail: text, figure: null, figureNote: null, quiet: false };
      }
      return {
        code,
        title,
        detail: text,
        figure: formatCents(load.pix.totalCents),
        figureNote: `vence ${formatClock(load.pix.expiresAt)}`,
        quiet: false,
      };
    }
    case "payment_expired":
      return {
        code,
        title,
        detail: detail("Pix vencido"),
        figure: "—",
        figureNote: null,
        quiet: true,
      };
    case "paid":
      return load.code === null
        ? {
            code,
            title,
            detail: detail("Sem código disponível"),
            figure: "—",
            figureNote: null,
            quiet: true,
          }
        : {
            code,
            title,
            detail: detail("Esperando motorista"),
            figure: "—",
            figureNote: "sem motorista",
            quiet: true,
          };
    case "linked":
      return {
        code,
        title,
        detail: detail("Motorista vinculado"),
        figure: "—",
        figureNote: "aguardando rastreio",
        quiet: true,
      };
    case "tracking": {
      if (load.shipperClosedAt !== undefined) {
        return {
          code,
          title,
          detail: detail("Encerrada por você"),
          figure: "—",
          figureNote: null,
          quiet: true,
        };
      }
      const live = load.live;
      if (live === null || live.lastSignalAt === null) {
        return {
          code,
          title,
          detail: detail("Em rastreio · aguardando o primeiro ponto"),
          figure: "—",
          figureNote: "sem sinal",
          quiet: true,
        };
      }
      const figure = live.remainingKm === null ? "—" : formatKm(live.remainingKm);
      if (live.quietSince !== null) {
        return {
          code,
          title,
          detail: detail(`Aguardando sinal desde ${formatClock(live.quietSince)}`),
          figure,
          figureNote: "sem sinal",
          quiet: true,
        };
      }
      if (live.stoppedSince !== null) {
        return {
          code,
          title,
          detail: detail(`Parado desde ${formatClock(live.stoppedSince)}`),
          figure,
          figureNote: "parado",
          quiet: true,
        };
      }
      return {
        code,
        title,
        detail: detail(`Em rastreio · posição de ${formatClock(live.lastSignalAt)}`),
        figure,
        figureNote: "aprox.",
        quiet: false,
      };
    }
    case "closed":
      return {
        code,
        title,
        detail: detail(loadStatusLabel(load)),
        figure: null,
        figureNote: null,
        quiet: false,
      };
  }
}
