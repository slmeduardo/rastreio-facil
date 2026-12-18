import { RULES } from "@rastreio/shared";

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
      `A garantia é de tentativa de rastreio, não de resultado. Se a cobertura (o quanto da viagem o celular registrou) ficar abaixo de ${RULES.MIN_COVERAGE_PERCENT}%, não há reembolso.`,
    ],
  },
  {
    title: "Preço, crédito e destino dos R$ 15",
    paragraphs: [
      `Cada carga custa R$ 15, mais a taxa do Pix, mostrada antes do pagamento e não reembolsável. O Pix vale por ${RULES.PIX_VALID_MINUTES} minutos.`,
      `Concluída com qualidade (entrega comprovada e cobertura de pelo menos ${RULES.MIN_COVERAGE_PERCENT}%): R$ 7 para o motorista e R$ 8 para a plataforma.`,
      "Cancelada pelo embarcador antes de o rastreio começar: R$ 15 em crédito ao embarcador.",
      `Código sem uso por ${RULES.CODE_VALID_DAYS} dias: R$ 15 em crédito ao embarcador.`,
      "Cobertura abaixo do mínimo, por qualquer causa: os R$ 15 ficam com a plataforma.",
      `Sem foto do canhoto nem confirmação do embarcador em ${RULES.TRACKING_MAX_HOURS} horas de rastreio: os R$ 15 ficam com a plataforma [A CONFIRMAR].`,
      "O crédito não expira, não pode ser sacado e só paga outras cargas.",
    ],
  },
  {
    title: "Para o motorista",
    paragraphs: [
      "Usar o código não gera dinheiro. Os R$ 7 só são pagos se você concluir a carga com qualidade.",
      `O saque é por Pix, com e-mail confirmado e CPF. Mínimo de R$ ${RULES.MIN_WITHDRAWAL_CENTS / 100}, liberado ${RULES.REWARD_HOLD_HOURS / 24} dias após a conclusão e bloqueado por ${RULES.WITHDRAWAL_BLOCK_HOURS} horas após trocar a senha ou a chave Pix [A CONFIRMAR]. A taxa do saque é sua.`,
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
      "Canhoto: a foto, o horário, o local em que foi tirada e se a posição é simulada.",
      "Saque: CPF e chave Pix.",
      "Segurança: contadores de tentativas ligados ao e-mail e ao endereço IP, guardados de forma embaralhada.",
      "Não guardamos o modelo do aparelho nem a versão do app.",
    ],
  },
  {
    title: "Para que usamos e quem vê",
    paragraphs: [
      "Usamos os dados para prestar o serviço, calcular a cobertura, comprovar a entrega, pagar e evitar fraudes. Bases legais da LGPD: [A CONFIRMAR].",
      "O embarcador vê a localização só da própria carga e só enquanto ela está em rastreio. O motorista vê os endereços da carga que aceitou.",
      "A equipe pode consultar o banco de dados para dar suporte. Quem tem esse acesso: [A CONFIRMAR].",
      "O mapa usado pelo embarcador na web vem do OpenStreetMap, que recebe o endereço IP do navegador e a região do mapa exibida.",
      "No saque, a chave Pix e o CPF são enviados ao provedor de pagamento. Provedores de Pix, e-mail, busca de endereço e hospedagem: [A CONFIRMAR].",
    ],
  },
  {
    title: "Por quanto tempo guardamos",
    paragraphs: [
      `Os pontos de GPS são apagados ${RULES.POINTS_RETENTION_DAYS} dias após o fim da carga. Fica um resumo da rota, com posições aproximadas (cerca de 1 km), sem prazo para apagar [A CONFIRMAR].`,
      "Registros de cobrança Pix e de crédito: 5 anos [A CONFIRMAR].",
      "Cargas e endereços, fotos de canhoto, carteira, saques e aceite dos termos: ainda não há apagamento automático; prazo [A CONFIRMAR].",
      "Cópias de segurança e registros do servidor: [A CONFIRMAR].",
    ],
  },
  {
    title: "Excluir a conta e pedir seus dados",
    paragraphs: [
      "Você pode excluir a conta no app ou no site. Uma carga ativa ou um saque em andamento precisam terminar antes. Crédito ou saldo que restar é perdido, e pedimos sua confirmação.",
      "Na exclusão, apagamos nome, e-mail e senha. Cargas, rastreio, canhoto e registros financeiros continuam guardados, ligados a um identificador sem seu e-mail. A chave Pix é apagada; o CPF só continua se já houve um saque pago.",
      "Ainda não há exportação pelo app. Peça uma cópia dos seus dados pelo contato acima [A CONFIRMAR].",
    ],
  },
];
