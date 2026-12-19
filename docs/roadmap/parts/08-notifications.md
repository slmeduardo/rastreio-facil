# 08 — Notificações por e-mail

- **Status:** entregue
- **Branch:** `feat/notifications`
- **Regras:** 5 e 6 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

Embarcador e motorista ficam sabendo dos momentos que importam sem abrir o app: motorista vinculado, rastreio
iniciado, carga concluída, entrega não comprovada, endereço corrigido, motorista liberado, carga cancelada e prêmio
liberado. Deu certo quando cada evento gera um e-mail, uma vez só, mesmo se a API cair no meio, e quem desligou os
avisos não recebe.

## Decisões fixas

Em 2026-12-18 o dono pediu que o trabalho seguisse sem esperar por ele ("vai embora fazendo, se precisar trocar a
gente vai fazendo"). As escolhas abaixo são padrões do Claude, listadas também em "Riscos e em aberto".

| Tema        | Decisão                                                                                                                                                                                                                                             |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Canal       | Só e-mail, pela porta `Mailer` que já existe. Push fica para quando `expo-notifications` e a conta EAS estiverem aprovadas                                                                                                                          |
| Garantia    | Caixa de saída `notification_outbox` gravada **na mesma transação** do evento, por gatilhos do banco; uma tarefa a cada 30 s envia e marca. Cada aviso tem chave única: nunca sai duas vezes                                                        |
| Falhas      | Até 5 tentativas com espera crescente; depois fica `failed` e aparece no log                                                                                                                                                                        |
| Quem recebe | Ver tabela de eventos. Conta excluída ou bloqueada não recebe                                                                                                                                                                                       |
| Preferência | `users.notify_by_email`, ligada por padrão; "Avisos por e-mail" na Conta. Os e-mails de segurança (senha, verificação, exclusão) saem sempre                                                                                                        |
| Conteúdo    | Texto simples, em português, com o nome da carga entre aspas, ou "Carga de {cidade} para {cidade}" quando faltar o nome, ou "Sua carga" quando faltar a cidade, e o link do app. Sem endereço completo, coordenadas, código ou dado de outra pessoa |
| Limpeza     | Avisos enviados saem da tabela depois de 30 dias                                                                                                                                                                                                    |

| Evento             | Quando                                        | Para       | Assunto                                   |
| ------------------ | --------------------------------------------- | ---------- | ----------------------------------------- |
| `driver_linked`    | carga paga vira vinculada                     | embarcador | "Um motorista pegou a sua carga"          |
| `tracking_started` | carga vinculada vira em rastreio              | embarcador | "O rastreio da sua carga começou"         |
| `load_completed`   | carga concluída (canhoto ou embarcador)       | embarcador | "Sua carga chegou"                        |
| `reward_pending`   | carga concluída                               | motorista  | "Carga concluída: R$ 7,00 a caminho"      |
| `load_unproven`    | carga encerrada sem comprovação               | embarcador | "Sua carga foi encerrada sem comprovação" |
| `load_cancelled`   | carga cancelada pelo embarcador com motorista | motorista  | "A carga foi cancelada pelo embarcador"   |
| `address_edited`   | correção de endereço com motorista vinculado  | motorista  | "O embarcador corrigiu um endereço"       |
| `driver_released`  | o embarcador libera o motorista               | motorista  | "Você foi liberado da carga"              |
| `reward_available` | o prêmio passa a poder ser sacado             | motorista  | "Seus R$ 7,00 já podem ser sacados"       |

## Fora do escopo

| Item                            | Onde entra                                   |
| ------------------------------- | -------------------------------------------- |
| Push no celular                 | Quando a dependência e a conta EAS existirem |
| E-mail em HTML                  | Parte 11 (provedor real de e-mail)           |
| Central de avisos dentro do app | Só se o dono pedir                           |
| Preferência por tipo de aviso   | Só se o dono pedir                           |

## Arquivos

Dono: `database` nas migrations; `backend` na API e no `shared`; `mobile-ui` no app; `test-engineer` nos testes.

```text
packages/shared/src/auth.ts             alterar  notifyByEmail no usuário e o pedido de mudar
apps/api/drizzle/0040_notifications.sql criar    notification_outbox, users.notify_by_email, gatilhos dos eventos
apps/api/drizzle/0041_notification_cancelled.sql criar    tipo load_cancelled e gatilho de carga cancelada
apps/api/src/db/schema.ts               alterar  tabela e coluna novas
apps/api/src/notifications/             criar    envio da caixa de saída, textos, prêmio liberado, limpeza
apps/api/src/auth/account.controller.ts alterar  PATCH /auth/account/notifications
apps/mobile/src/features/account/account-screen.tsx alterar  "Avisos por e-mail"
docs/architecture/notifications.md      criar
docs/architecture/overview.md, CHANGELOG.md alterar
```

## Contratos

```ts
// AuthUser ganha notifyByEmail: boolean.
// PATCH /auth/account/notifications { notifyByEmail: boolean } → 200 AuthUser
```

| Onde  | Texto                                                                                                           |
| ----- | --------------------------------------------------------------------------------------------------------------- |
| Conta | "Avisos por e-mail" / "Motorista vinculado, rastreio, chegada e prêmio. Os e-mails de segurança chegam sempre." |

## Etapas

1. **Banco, caixa de saída e envio.** Fecha AC-08.1 a AC-08.4.
2. **Preferência no app.** Fecha AC-08.5.
3. **Documentos, revisão e PR.**

## Critérios de aceite

### AC-08.1 — Cada evento vira um aviso

- **Dado** uma carga que passa por vínculo, rastreio, correção de endereço e conclusão, outra que termina sem
  comprovação, outra cancelada com motorista vinculado, e um motorista liberado
- **Quando** cada evento acontece
- **Então** a caixa de saída ganha o aviso certo para a pessoa certa, na mesma transação, e repetir o evento não
  duplica
- **Prova:** teste `apps/api/src/notifications/notifications.int-spec.ts`

### AC-08.2 — Envio confiável

- **Dado** avisos na caixa de saída e um transporte de e-mail que falha uma vez
- **Quando** a tarefa roda duas vezes, inclusive em paralelo
- **Então** cada aviso sai uma vez só, a falha é tentada de novo, e depois de 5 falhas o aviso fica `failed`
- **Prova:** teste `apps/api/src/notifications/notifications.int-spec.ts`

### AC-08.3 — Prêmio liberado

- **Dado** um prêmio cujo período de segurança terminou
- **Quando** a tarefa periódica roda
- **Então** o motorista recebe "Seus R$ 7,00 já podem ser sacados", uma vez só
- **Prova:** teste `apps/api/src/notifications/notifications.int-spec.ts`

### AC-08.4 — Quem não recebe

- **Dado** uma conta com os avisos desligados, uma excluída e uma bloqueada
- **Quando** um evento delas acontece
- **Então** nenhum e-mail sai, e os e-mails de segurança continuam saindo
- **Prova:** teste `apps/api/src/notifications/notifications.int-spec.ts`

### AC-08.5 — Desligar pela Conta

- **Dado** a tela Conta
- **Quando** a pessoa desliga "Avisos por e-mail"
- **Então** o app chama a API e a chave fica desligada ao voltar
- **Prova:** teste `apps/mobile/src/features/account/account-screen.test.tsx`

## Riscos e em aberto

| Risco ou pergunta                                | Padrão se ninguém responder                                  |
| ------------------------------------------------ | ------------------------------------------------------------ |
| E-mail chega tarde para quem está na estrada     | Aceito; push resolve depois                                  |
| E-mail para endereço não verificado              | Sai mesmo assim; o motorista precisa verificar só para sacar |
| Muitos e-mails para embarcador com muitas cargas | Um por evento; resumo diário só se pedirem                   |

## Decisões tomadas na execução

Só o que a spec não previa.

| Decisão                                                                               | Por quê                                                                                              |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| A chave do aviso de motorista vinculado inclui o número de trocas                     | Sem isso, o segundo motorista depois de uma troca não avisava o embarcador                           |
| Novo aviso `load_cancelled` ao motorista vinculado quando o embarcador cancela        | Revisão: o motorista podia ir até a coleta de uma carga cancelada                                    |
| Uma transação por e-mail, com limite de 20 s por envio e até 200 por rodada           | Revisão: uma falha no meio de um lote reenviava o que já tinha saído; um envio travado parava a fila |
| Aviso de endereço corrigido não sai se o motorista já foi liberado                    | Revisão: o aviso podia chegar a quem não tem mais a carga                                            |
| Sem cidade legível, o e-mail diz "Sua carga"; o nome da carga vai limpo e entre aspas | Nunca mandar endereço completo ou coordenadas; o nome é texto livre do embarcador                    |
| Destinatário pulado (desligou, excluído, bloqueado) vira `failed` sem tentativa       | Distingue de um envio que falhou depois das tentativas                                               |
| "Baixar meus dados" inclui a opção de avisos                                          | É dado da própria conta                                                                              |
| A API espera a primeira rodada de envios ao subir (risco aceito)                      | Só pesa com muitos e-mails acumulados; revisitar com o provedor real (parte 11)                      |
