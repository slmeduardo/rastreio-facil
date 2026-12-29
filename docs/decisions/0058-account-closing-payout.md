# 0058 — Excluir a conta paga o saldo do motorista

- **Status:** aceita
- **Data:** 2026-12-29
- **Origem:** [parte 27](../roadmap/parts/27-money-rules.md); o dono delegou as regras de dinheiro em 2026-12-29
  ("pode decidir e fazer o recomendado minimizando as chances de levar um processo")

## Contexto

A [0042](0042-deleted-account-balance.md) deixava o motorista perder o saldo da carteira ao excluir a conta, com
aceite. Ficar com dinheiro de terceiro por uma regra de exclusão é o ponto de maior risco jurídico das regras de
dinheiro: o aceite pode ser considerado abusivo, e o valor é pequeno para a plataforma.

## Opções

1. **Exigir o saque antes da exclusão, sem valor mínimo.** O motorista nunca perde o dinheiro; o custo do Pix
   de saque é da plataforma.
2. **Pagar sozinho depois da exclusão.** Exige guardar a chave Pix de uma conta já pseudonimizada.
3. **Manter a perda com aceite (0042).** Risco de processo e de reclamação no Procon.

## Decisão

Motorista com saldo na carteira não exclui a conta: a API responde `409 wallet_balance` e o app oferece o saque de
encerramento (`purpose: "account_closing"`), que leva o saldo inteiro mesmo abaixo de R$ 7. Com saldo a receber
ou em análise, a exclusão espera a data em que ele fica disponível. O crédito do embarcador continua com aceite
até a parte 28, que traz a devolução por Pix pelo painel; até lá a tela indica o suporte.

## Consequências

- Nenhuma exclusão nova grava `account_deleted_forfeit` de carteira; os lançamentos antigos ficam.
- A restauração de backup (parte 18) ainda pode zerar um saldo restaurado, porque esse dinheiro já saiu depois do
  backup.
- Motorista bloqueado com saldo não consegue sacar: a parte 29 trata a exclusão pela LGPD.
- Substitui a 0042.
