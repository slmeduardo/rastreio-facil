import { RULES } from "@rastreio/shared";

/**
 * What deleting the account does, shared by the terms and the public account deletion page
 * (part 19) so both always say the same. The terms join `erased`, `kept` and `pix` into one
 * paragraph, in that order, with a space between them.
 */
export const ACCOUNT_DELETION_TEXT = {
  requirements:
    "Você pode excluir a conta no app ou no site. Uma carga ativa ou um saque em andamento precisam terminar antes. O motorista saca todo o saldo da carteira antes de excluir, sem valor mínimo. O crédito do embarcador pode ser devolvido por Pix a pedido pelo suporte antes da exclusão; o crédito que restar é perdido, com a sua confirmação.",
  erased: "Na exclusão, apagamos nome, e-mail e senha.",
  kept: "Cargas, rastreio, canhoto e registros financeiros continuam guardados, ligados a um identificador sem seu e-mail.",
  pix: "A chave Pix é apagada; o CPF só continua se já houve um saque pago.",
  exportData:
    "Você pode baixar os seus dados em Conta → Baixar meus dados, no app ou no site: um arquivo JSON com tudo o que guardamos sobre a sua conta.",
} as const;

export const TERMS_DELETION_SECTION_TITLE = "Excluir a conta e pedir seus dados";

const ACCOUNT_DELETION_PARAGRAPH = [
  ACCOUNT_DELETION_TEXT.erased,
  ACCOUNT_DELETION_TEXT.kept,
  ACCOUNT_DELETION_TEXT.pix,
].join(" ");

/**
 * Draft of the terms of use and privacy policy (rule 13), not reviewed by a lawyer. It describes only
 * what the code does today: change it together with the behavior, and see docs/product/launch-checklist.md.
 */
export const TERMS_SECTIONS: readonly { title: string; paragraphs: readonly string[] }[] = [
  {
    title: "Quem somos",
    paragraphs: [
      "Rastreio Fácil. Empresa responsável (razão social, CNPJ e endereço): [A CONFIRMAR].",
      "Contato para suporte e para pedidos sobre seus dados: [A CONFIRMAR].",
    ],
  },
  {
    title: "O serviço",
    paragraphs: [
      "O embarcador cria a carga, paga e envia um código ao motorista. O motorista usa o código e liga o rastreio pelo celular. Cada conta tem um só papel.",
      "A garantia é de tentativa de rastreio, não de resultado. Cobertura baixa não dá reembolso nem tira o prêmio do motorista.",
    ],
  },
  {
    title: "Preço, crédito e destino dos R$ 15",
    paragraphs: [
      `Cada carga custa R$ 15, mais a taxa do Pix, mostrada antes do pagamento e não reembolsável. O Pix vale por ${RULES.PIX_VALID_MINUTES} minutos.`,
      "Concluída (canhoto aceito ou embarcador confirmou, com qualquer cobertura): R$ 7 para o motorista e R$ 8 para a plataforma.",
      "Cancelada pelo embarcador antes de o rastreio começar: R$ 15 em crédito ao embarcador.",
      `Código sem uso por ${RULES.CODE_VALID_DAYS} dias: R$ 15 em crédito ao embarcador.`,
      `Entrega não comprovada (sem canhoto nem confirmação do embarcador em ${RULES.TRACKING_MAX_HOURS} horas de rastreio, ou o motorista interrompeu a viagem): os R$ 15 ficam com a plataforma [A CONFIRMAR].`,
      "O crédito não expira, não pode ser sacado e só paga outras cargas. Antes de excluir a conta, o crédito do embarcador pode ser devolvido por Pix a pedido pelo suporte.",
    ],
  },
  {
    title: "Para o motorista",
    paragraphs: [
      "Usar o código não gera dinheiro. Os R$ 7 só são pagos se a carga chegar: com a foto do canhoto aceita ou a confirmação do embarcador.",
      `O prêmio fica disponível para saque ${RULES.REWARD_HOLD_HOURS / 24} dias depois da conclusão da carga. O saque é por Pix, com e-mail confirmado e CPF, e não tem taxa para o motorista. Mínimo de R$ ${RULES.MIN_WITHDRAWAL_CENTS / 100}, e bloqueado por ${RULES.WITHDRAWAL_BLOCK_HOURS} horas após trocar a senha ou a chave Pix [A CONFIRMAR].`,
      `Um prêmio pode ficar em análise por até ${RULES.REWARD_REVIEW_HOURS / 24} dias em caso de suspeita de localização falsa (GPS falso) ou de devolução do Pix do embarcador pelo banco. O motorista recebe um aviso por e-mail quando isso acontece. Se ninguém decidir até o prazo, o prêmio é liberado automaticamente.`,
      "Para excluir a conta, o motorista saca todo o saldo da carteira antes; esse saque não tem valor mínimo.",
    ],
  },
  {
    title: "Seu nome",
    paragraphs: [
      "Guardamos o primeiro nome do motorista e o nome da empresa do embarcador. O embarcador vê só o primeiro nome de quem leva a carga dele.",
    ],
  },
  {
    title: "Privacidade: o que coletamos",
    paragraphs: [
      "Conta: nome, e-mail, senha (guardada apenas como código irreversível), papel e o aceite destes termos.",
      "Carga: endereços e coordenadas de coleta e entrega, situação, pagamentos e créditos.",
      "Rastreio (motorista): posição do GPS, precisão, horário e se a posição é simulada. Só depois de você tocar para iniciar e concordar, até o fim da carga, inclusive com a tela bloqueada. Sem internet, os pontos ficam no celular até o envio.",
      `Canhoto: a foto, o horário, o local em que foi tirada, o tamanho do arquivo e se a posição é simulada. A foto é apagada ${RULES.RECEIPT_PHOTO_RETENTION_DAYS} dias depois do fim da carga; ficam guardados o horário, o local e o tamanho da foto, que provam a entrega e o pagamento.`,
      "Saque: CPF e chave Pix.",
      "Segurança: contadores de tentativas ligados ao e-mail e ao endereço IP, guardados de forma embaralhada.",
      "Aparelho: plataforma (iOS, Android ou web), versão do sistema e versão do app, junto com um id de instalação sorteado no aparelho, guardados por 90 dias, para suporte e antifraude. Se a conta for bloqueada, o id do aparelho fica guardado enquanto o bloqueio durar. Não guardamos o modelo nem o nome do aparelho.",
    ],
  },
  {
    title: "Para que usamos e quem vê",
    paragraphs: [
      "Usamos os dados para prestar o serviço, calcular a cobertura, comprovar a entrega, pagar e evitar fraudes. Bases legais da LGPD: [A CONFIRMAR].",
      "O embarcador vê a localização só da própria carga e só enquanto ela está em rastreio. O motorista vê os endereços da carga que aceitou.",
      "A equipe de suporte pode ver os dados de uma carga, inclusive os pontos de rastreio, para resolver um problema. Quem tem esse acesso: [A CONFIRMAR].",
      "Os mapas vêm do OpenStreetMap (no site) e do OpenFreeMap (no app do motorista), que recebem o endereço IP do aparelho e a região do mapa exibida.",
      "No saque, a chave Pix e o CPF são enviados ao provedor de pagamento. Provedores de Pix, e-mail, busca de endereço e hospedagem: [A CONFIRMAR].",
    ],
  },
  {
    title: "Por quanto tempo guardamos",
    paragraphs: [
      `Os pontos de GPS são apagados ${RULES.POINTS_RETENTION_DAYS} dias após o fim da carga. Fica um resumo da rota, com posições aproximadas (cerca de 1 km), sem prazo para apagar [A CONFIRMAR].`,
      "Registros de cobrança Pix e de crédito: 5 anos [A CONFIRMAR].",
      `As fotos de canhoto são apagadas ${RULES.RECEIPT_PHOTO_RETENTION_DAYS} dias depois do fim da carga; ficam a hora, o lugar e o tamanho da foto, que provam a entrega e o pagamento.`,
      `O id de instalação, a plataforma e as versões do aparelho são apagados ${RULES.DEVICE_RETENTION_DAYS} dias após o último uso. Se a conta for bloqueada, o id do aparelho fica guardado enquanto o bloqueio durar.`,
      "Cargas e endereços, carteira, saques e aceite dos termos: ainda não há apagamento automático; prazo [A CONFIRMAR].",
      "Cópias de segurança e registros do servidor: [A CONFIRMAR].",
    ],
  },
  {
    title: TERMS_DELETION_SECTION_TITLE,
    paragraphs: [
      ACCOUNT_DELETION_TEXT.requirements,
      ACCOUNT_DELETION_PARAGRAPH,
      ACCOUNT_DELETION_TEXT.exportData,
    ],
  },
];
