# 0030 — Driver wallet and withdrawal

- **Status:** commitado

Plano curto (ciclo enxuto). Regras 3, 4.4, 4.5, 8 e 11.

## Escopo

- Saldo derivado do desfecho das cargas (R$ 7 só em concluída com qualidade), disponível 24 h depois;
  "A receber se concluir" e histórico.
- Saque por Pix simulado (porta, sem serviço real): e-mail verificado, CPF (um por conta), chave Pix
  do próprio CPF, mostra saque − taxa antes de confirmar; falha no envio devolve o valor integral.
- Idempotente; o banco recusa saldo negativo e saque acima do disponível.
- Cadastrar ou trocar a chave bloqueia o saque por um período depois de troca de senha ou de chave.
- Exclusão de conta com saldo segue o aceite de perda.

Mínimo de saque: R$ 7 `[A CONFIRMAR]`. Bloqueio: 24 h `[A CONFIRMAR]`.

## Pronto quando

`pnpm check` e `pnpm test:db` verdes.

## Implementação

- API `wallet/`, `payments/` (porta de saque), migrations `0021`/`0022`, telas `features/wallet`; `pnpm format`, `lint`, `check` e `test:db` verdes.
- Desvios: prazo de 24 h conta do encerramento no servidor; saque é sempre o disponível inteiro na tela; sem variável de ambiente nova.
- Pendências: titular da chave só com provedor real, conferência de caixa (regra 11), banimento por CPF, expurgo após 5 anos, revisão de saque preso.
