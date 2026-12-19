# 22 — Correções da auditoria de acesso e dados

- **Status:** entregue
- **Branch:** `fix/audit-access`
- **Regras:** 6.3, 11, 12 e 13 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

Fechar o que a auditoria de login, sessões, rastreio e dados pessoais de 2026-12-19 achou. Deu certo quando:

- um motorista não consegue encher o banco com pontos de uma carga;
- um motorista que pôs o CPF de outra pessoa não trava os saques dela para sempre;
- um motorista liberado da carga não vê mais nada dela depois da liberação;
- a busca do painel não põe o e-mail pesquisado na URL.

## Decisões fixas

Em 2026-12-19 o dono pediu que o trabalho seguisse sem ele. As escolhas abaixo são padrões do Claude, listadas também
em "Riscos e em aberto".

| Tema                                                   | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pontos por carga                                       | A API guarda no máximo **um ponto a cada 10 s** por carga: `recordedAt` é arredondado para baixo ao múltiplo de 10 s antes de gravar, e o índice único `(load_id, recorded_at)` descarta o resto (o primeiro que chegar fica). Com a janela de 96 h, isso dá no máximo ~34,6 mil pontos por carga. A resposta conta como `accepted` o que coube na janela, como hoje                                                                                                                            |
| CPF de outra pessoa                                    | O banimento só grava o CPF em `banned_cpfs` se a conta já teve **saque pago** (o provedor pagou para aquele CPF). Novo comando do painel, só `superadmin`, com motivo e registro em `admin_actions`: **liberar o CPF** de uma conta de motorista que **nunca teve saque** (pago, em processamento ou falho). Liberar apaga a chave Pix e o CPF do perfil de pagamento dessa conta; o dono legítimo passa a conseguir cadastrar. A conta liberada pode cadastrar de novo, e o suporte pode banir |
| Dados de carga do motorista liberado                   | Na exportação (`GET /auth/account/export`), carga em que o motorista foi liberado (código `revoked` por `shipper` ou `idle`) traz só o id, quando vinculou e quando foi liberado: sem endereços, correções, status, horários ou preço. `consents` só traz consentimentos das cargas que ele dirigiu até o fim. O `lastResult` de carga liberada traz o endereço de entrega **como era na liberação**: se houve correção depois, usa o `fromAddress` da primeira correção posterior              |
| Consentimento do motorista na exportação do embarcador | A exportação do embarcador não traz o consentimento de rastreio do motorista                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Busca do painel                                        | `GET /admin/users?query=` vira `POST /admin/users/search` com `{ query }` no corpo; o painel web passa a usar a rota nova. A antiga deixa de existir                                                                                                                                                                                                                                                                                                                                            |

## Fora do escopo

| Item                                                        | Onde entra                                            |
| ----------------------------------------------------------- | ----------------------------------------------------- |
| Confirmar no provedor que a chave Pix é do CPF informado    | Parte 11 (provedor real)                              |
| Conta banida pedindo exportação ou exclusão (LGPD)          | Decisão do dono; por ora, o suporte atende por e-mail |
| Corpo do canhoto lido antes de autenticar (~7 MB)           | Limite por IP na borda (parte 13)                     |
| Banimento de aparelho contornável sem `x-installation-id`   | Aceito: obstáculo fraco por desenho (parte 17)        |
| Cadastro revela e-mail existente (`409 email_taken`)        | Aceito: limitado a 30 por hora por IP                 |
| EXIF da foto do canhoto e prova de entrega vinda do cliente | Decisão do dono (antifraude, parte 09)                |

## Arquivos

```text
apps/api/src/loads/tracking.service.ts          alterar  arredondar recordedAt a 10 s
apps/api/src/auth/ban.service.ts                alterar  CPF banido só com saque pago
apps/api/src/admin/*                            alterar  liberar CPF; busca por POST
apps/api/src/auth/account-export.service.ts     alterar  liberado sem dados da carga; consentimentos
apps/api/src/loads/driver-loads.service.ts      alterar  endereço do lastResult na liberação
packages/shared/src/*                           alterar  contratos do painel
apps/mobile/src/features/admin/*                alterar  busca por POST; botão "Liberar CPF"
**/*.int-spec.ts, **/*.test.tsx                 alterar  testes
docs/architecture/*.md                          alterar
```

## Contratos

- `POST /admin/users/search` `{ query: string }` → mesma resposta do `GET` antigo.
- `POST /admin/users/:id/release-cpf` `{ reason: string }` → `204`; `409 cpf_has_withdrawals` se a conta já teve saque;
  `404 not_found` se não é motorista com CPF; só `superadmin` (`403 forbidden` para `support`).

## Etapas

Cada etapa termina com `pnpm check` verde e um commit.

1. Um ponto a cada 10 s. Fecha AC-22.1.
2. CPF banido só com saque pago e liberar o CPF. Fecha AC-22.2 e AC-22.3.
3. Liberado sem dados da carga. Fecha AC-22.4.
4. Busca do painel por POST. Fecha AC-22.5.

## Critérios de aceite

### AC-22.1 — Um ponto a cada 10 s

- **Dado** uma carga em rastreio
- **Quando** o motorista envia 30 pontos com 1 s de diferença entre eles
- **Então** no máximo 3 ficam gravados, cada um com `recordedAt` múltiplo de 10 s, e reenviar não grava mais nada
- **Prova:** teste `apps/api/src/loads/tracking.int-spec.ts`

### AC-22.2 — CPF banido só com saque pago

- **Dado** um motorista com CPF cadastrado e nenhum saque pago
- **Quando** o suporte o bane
- **Então** o CPF não vai para `banned_cpfs`; com um saque pago antes, vai
- **Prova:** teste `apps/api/src/auth/ban.int-spec.ts`

### AC-22.3 — Liberar o CPF

- **Dado** uma conta que cadastrou o CPF de outra pessoa e nunca sacou
- **Quando** um `superadmin` libera o CPF com motivo
- **Então** o perfil de pagamento da conta perde CPF e chave, a ação fica em `admin_actions`, e outra conta consegue
  cadastrar o mesmo CPF; com saque na conta, responde `409 cpf_has_withdrawals`; `support` recebe `403`
- **Prova:** teste `apps/api/src/admin/admin-panel.int-spec.ts`

### AC-22.4 — Liberado não vê a carga

- **Dado** um motorista liberado de uma carga cujo endereço de entrega foi corrigido depois
- **Quando** ele exporta os dados e pede a carga ativa
- **Então** a exportação traz só id e datas daquela carga, sem consentimento do motorista seguinte, e o `lastResult`
  mostra o endereço de antes da correção
- **Prova:** teste `apps/api/src/auth/account-export.int-spec.ts`

### AC-22.5 — Busca sem e-mail na URL

- **Dado** um administrador no painel
- **Quando** ele busca uma conta pelo e-mail
- **Então** o pedido vai por `POST /admin/users/search` com o e-mail no corpo, e o `GET` antigo responde `404`
- **Prova:** teste `apps/api/src/admin/admin-panel.int-spec.ts`

## Riscos e em aberto

| Risco ou pergunta                               | Padrão se ninguém responder                                       |
| ----------------------------------------------- | ----------------------------------------------------------------- |
| Conta banida pede exportação ou exclusão (LGPD) | O suporte atende por e-mail; o dono decide se vira ação no painel |
| Validar a titularidade do CPF no provedor       | Entra com o provedor real (parte 11)                              |
| Um ponto a cada 10 s é pouco para algum cálculo | Cobertura e antifraude usam minutos; 10 s sobra                   |

## Decisões tomadas na execução

Só o que a spec não previa.

- **Liberar CPF:** o CPF não pode ser anulado no perfil (`driver_payout_profiles_guard` o recusa), então
  a liberação apaga a linha inteira de `driver_payout_profiles` (só possível porque a conta nunca teve
  saque; não há histórico financeiro do perfil a preservar). O `release_cpf` em `admin_actions` grava
  `before/after` só com `{ hasPayoutProfile }`, sem o CPF. O `403` para `support` reaproveita o guard do
  painel (`admin_forbidden`), como nas demais rotas só de `superadmin`.
- **Exportação de carga liberada:** o contrato mínimo usa `{ id, linkedAt, releasedAt }`, com as datas do
  código revogado por `shipper`/`idle`, e também por `driver` (quem desistiu da carga; revisão). Se o mesmo motorista voltou a dirigir a carga até o fim, vale a
  carga completa. Conta excluída não tem perfil liberado (`404`).
- **Saque que falhou não trava o CPF (revisão):** a liberação só é recusada com saque `paid` ou `processing`. Um saque
  `failed` (o provedor recusou um CPF que não é do titular) é o caso mais provável de CPF alheio e não deve travar a
  liberação.
- **Saque pago depois do banimento (revisão):** um saque em andamento no banimento que vira `paid` grava o CPF em
  `banned_cpfs` na mesma transação do `settle`.
- **Aceitos sem mudança (revisão):** o arredondamento pode manter um ponto até 10 s depois da foto do canhoto; um ponto
  logo após o início pode cair antes do início e sair da cobertura; o e-mail "você foi liberado" de carga sem nome mostra
  a cidade de entrega atual.
