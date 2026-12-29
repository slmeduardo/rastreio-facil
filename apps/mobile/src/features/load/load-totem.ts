import { formatCents, type Load, type LoadTimelineEvent, RULES } from "@rastreio/shared";
import { correctedNow } from "@/api/server-clock";
import type { TotemItem } from "@/components/ui/totem";
import { cityOf } from "./load-name";
import { formatClock, formatKm } from "./load-row";
import { trackingExpired } from "./load-status";
import { formatDateTime } from "./load-timeline";

type LoadTotem = {
  title: string;
  aside?: string;
  /** "Motorista: Ana" in `linked` and `tracking` when the driver has a name. */
  driver?: string;
  items: TotemItem[];
  footnote?: string;
  /** Shown in chips by the totem. */
  code?: string;
};

function driverLine(load: Load): { driver?: string } {
  return load.driverFirstName === null ? {} : { driver: `Motorista: ${load.driverFirstName}` };
}

function lastEvent(
  timeline: readonly LoadTimelineEvent[],
  kind: LoadTimelineEvent["kind"],
): LoadTimelineEvent | undefined {
  let found: LoadTimelineEvent | undefined;
  for (const event of timeline) {
    if (event.kind === kind) {
      found = event;
    }
  }
  return found;
}

function coverageItem(coveragePercent: number | undefined, quiet = false): TotemItem[] {
  if (coveragePercent === undefined) {
    return [];
  }
  return [{ value: `${coveragePercent}%`, label: "cobertura", ...(quiet ? { quiet: true } : {}) }];
}

/** What the totem shows in each state of a load (spec 04, "Totem por estado"). */
export function loadTotem(load: Load, now = correctedNow()): LoadTotem | null {
  switch (load.status) {
    case "awaiting_payment":
      return null;
    case "payment_expired":
      return {
        title: "Pix vencido",
        items: [],
        footnote: "Nada foi cobrado. Crie outra carga.",
      };
    case "paid": {
      if (load.pix?.returned === true) {
        return {
          title: "Pix devolvido",
          items: [],
          footnote: "O pagamento desta carga foi devolvido pelo banco. Fale com o suporte.",
        };
      }
      if (load.code === null) {
        return {
          title: "Sem código disponível",
          items: [],
          footnote: `Cancele para receber ${formatCents(load.priceCents)} em crédito.`,
        };
      }
      return {
        title: "Código da carga",
        aside: "uso único · 30 dias",
        items: [],
        code: load.code,
        footnote: "Envie ao motorista. O primeiro que usar fica com a carga.",
      };
    }
    case "linked": {
      const linked = lastEvent(load.timeline, "driver_linked");
      return {
        title: "Aguardando o rastreio",
        ...(linked === undefined ? {} : { aside: `vinculado às ${formatClock(linked.at)}` }),
        ...driverLine(load),
        items: [],
        footnote: "O motorista inicia o rastreio no app ao sair para a coleta.",
      };
    }
    case "tracking": {
      const live = load.live;
      if (trackingExpired(load, now)) {
        const resultBy =
          load.resultBy ??
          (load.trackingEndsAt === undefined
            ? undefined
            : new Date(
                Date.parse(load.trackingEndsAt) + RULES.UNPROVEN_SYNC_HOURS * 3_600_000,
              ).toISOString());
        return {
          title: "Prazo do rastreio encerrado",
          ...driverLine(load),
          items: coverageItem(live?.coveragePercent),
          ...(resultBy === undefined
            ? {}
            : {
                footnote: `Sem foto do canhoto, a carga termina como entrega não comprovada até ${formatDateTime(resultBy)}.`,
              }),
        };
      }
      const coverage = `${live?.coveragePercent ?? 0}%`;
      if (live === null || live.lastSignalAt === null) {
        return {
          title: "Aguardando o primeiro ponto",
          ...driverLine(load),
          items: [
            { value: "—", label: "faltam (aprox.)", quiet: true },
            { value: coverage, label: "cobertura" },
          ],
          footnote: "Endereços travados desde o início do rastreio.",
        };
      }
      const remaining = live.remainingKm === null ? "—" : formatKm(live.remainingKm);
      if (live.quietSince !== null) {
        return {
          title: "Aguardando sinal",
          aside: `último sinal ${formatClock(live.lastSignalAt)}`,
          ...driverLine(load),
          items: [
            { value: remaining, label: "faltam (aprox.)", quiet: true },
            { value: coverage, label: "cobertura", quiet: true },
          ],
          footnote: "Os pontos chegam quando a internet voltar.",
        };
      }
      if (live.stoppedSince !== null) {
        return {
          title: `Parado desde ${formatClock(live.stoppedSince)}`,
          aside: `posição de ${formatClock(live.lastSignalAt)}`,
          ...driverLine(load),
          items: [
            { value: remaining, label: "faltam (aprox.)", quiet: true },
            { value: coverage, label: "cobertura", quiet: true },
          ],
          footnote: "Parar na estrada é normal.",
        };
      }
      return {
        title: `A caminho de ${cityOf(load.dropoff.address)}`,
        aside: `posição de ${formatClock(live.lastSignalAt)}`,
        ...driverLine(load),
        items: [
          { value: remaining, label: "faltam (aprox.)" },
          { value: coverage, label: "cobertura" },
        ],
        footnote: "Endereços travados desde o início do rastreio.",
      };
    }
    case "closed": {
      switch (load.outcome) {
        case null:
          return { title: "Encerrada", items: [] };
        case "completed": {
          if (load.closedBy === "shipper") {
            const closed = lastEvent(load.timeline, "closed");
            const items: TotemItem[] = [];
            if (closed !== undefined) {
              items.push({ value: formatClock(closed.at), label: "encerrada" });
            }
            items.push(...coverageItem(load.coveragePercent));
            return {
              title: "Encerrada por você",
              items,
              footnote: `O motorista recebe ${formatCents(RULES.DRIVER_REWARD_CENTS)}.`,
            };
          }
          const sent =
            lastEvent(load.timeline, "receipt_sent") ?? lastEvent(load.timeline, "closed");
          const items: TotemItem[] = [];
          if (sent !== undefined) {
            items.push({ value: formatClock(sent.at), label: "entregue" });
          }
          items.push(...coverageItem(load.coveragePercent));
          return {
            title: "Entrega comprovada",
            items,
            footnote: `${formatCents(RULES.DRIVER_REWARD_CENTS)} vão para o motorista.`,
          };
        }
        case "cancelled":
          if (load.pix?.returned === true) {
            return {
              title: "Cancelada: o Pix foi devolvido pelo banco.",
              items: [],
            };
          }
          return {
            title: "Cancelada",
            items: [{ value: formatCents(load.priceCents), label: "em crédito" }],
          };
        case "code_expired":
          return {
            title: "Código vencido",
            items: [{ value: formatCents(load.priceCents), label: "em crédito" }],
          };
        case "unproven_delivery":
        case "low_coverage":
          return {
            title:
              load.outcome === "unproven_delivery"
                ? "Entrega não comprovada"
                : "Encerrada sem prêmio (regra anterior)",
            items: coverageItem(load.coveragePercent),
          };
      }
    }
  }
}
