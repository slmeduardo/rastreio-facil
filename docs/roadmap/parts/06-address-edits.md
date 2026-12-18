# 06 — Ciclo da carga completo: corrigir endereços

- **Status:** entregue
- **Branch:** `feat/address-edits`
- **Regras:** 5.4 e 5.6 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

O embarcador corrige a coleta ou a entrega até 2 vezes, antes de o rastreio começar, e o motorista vinculado vê o
que mudou (de → para). Deu certo quando o embarcador corrige pelo site, a linha do tempo registra a correção, o
motorista abre o app e vê o aviso, e nenhuma correção passa depois do início do rastreio, nem pela API nem direto no
banco.

## Decisões fixas

Em 2026-12-18 o dono pediu que o trabalho seguisse sem esperar por ele ("vai embora fazendo, se precisar trocar a
gente vai fazendo"). As escolhas abaixo são padrões do Claude, listadas também em "Riscos e em aberto".

| Tema               | Decisão                                                                                                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quando             | Só com a carga `paid` ou `linked`. Em `tracking` ou depois, `409 addresses_locked`                                                                                                |
| Quantas            | Até 2 correções por carga (`loads.address_edits`, que o banco já limita). Uma correção pode mudar coleta, entrega ou as duas e conta como 1                                       |
| O que muda         | Só endereço e coordenadas. Preço, prêmio e código continuam. O código não muda: o motorista vinculado segue vinculado                                                             |
| Histórico          | Tabela nova `load_address_edits`, só de inclusão: de e para de cada ponto alterado, e a hora. O banco recusa mudar endereço sem somar 1 em `address_edits`                        |
| Troca de motorista | As correções valem para a carga, não para o motorista: o motorista novo vê a carga já corrigida, sem aviso                                                                        |
| Aviso ao motorista | No app, enquanto a carga está vinculada a ele: "O embarcador corrigiu a entrega" com de → para, das correções feitas depois do vínculo dele. Push e e-mail ficam na parte 08      |
| Tela do embarcador | "Corrigir endereços" no detalhe da carga paga ou vinculada, com "2 correções restantes". Abre uma tela com a mesma busca e "Marcar no mapa" da nova carga, e confirma com diálogo |
| Linha do tempo     | Evento novo `address_edited` ("Endereço corrigido")                                                                                                                               |
| Distância          | A prévia e os números ao vivo usam os endereços novos; nada é recalculado no dinheiro                                                                                             |

## Fora do escopo

| Item                                  | Onde entra                    |
| ------------------------------------- | ----------------------------- |
| Push e e-mail "endereço alterado"     | Parte 08                      |
| Corrigir depois do início do rastreio | Nunca (regra 5.4)             |
| Mudar o nome da carga                 | Fica para quando o dono pedir |

## Arquivos

Dono: `database` nas migrations; `backend` na API e no `shared`; `mobile-ui` no app; `test-engineer` nos testes.

```text
packages/shared/src/load.ts            alterar  editLoadAddressesRequestSchema; Load.addressEditsLeft; evento address_edited; DriverActiveLoad.addressChanges
apps/api/drizzle/0032_address_edits.sql criar   tabela load_address_edits (só inclusão) e gatilho que amarra endereço novo a address_edits + 1, só em paid/linked
apps/api/src/db/schema.ts              alterar  tabela nova
apps/api/src/loads/
  load-address-edits.service.ts        criar    corrigir sob trava da linha
  loads.controller.ts                  alterar  PATCH /loads/:id/addresses
  loads.service.ts                     alterar  addressEditsLeft e evento na linha do tempo
  load-timeline.ts                     alterar  address_edited
  driver-loads.service.ts              alterar  addressChanges na carga vinculada
apps/mobile/src/
  api/load-api.ts                      alterar  editLoadAddresses
  app/(app)/loads/[id]/edit-addresses.tsx criar rota
  features/load/edit-addresses-screen.tsx criar  tela do embarcador
  features/load/load-actions.tsx       alterar  "Corrigir endereços"
  features/load/load-timeline.tsx      alterar  rótulo do evento
  features/driver/active-load.tsx      alterar  aviso de → para
docs/architecture/loads.md, CHANGELOG.md   alterar
```

## Contratos

```ts
// PATCH /loads/:id/addresses (embarcador dono)
// corpo: { pickup?: LoadPlace; dropoff?: LoadPlace } com pelo menos um, e diferente do atual
// 200 Load | 400 invalid_body | 404 | 409 addresses_locked (fora de paid/linked)
// | 409 address_edits_exhausted (já usou 2) | 429
// Mesma validação de lugar da criação: coordenadas no Brasil, endereço de 1 a 200 caracteres.

// Load ganha:
addressEditsLeft?: number; // 0 a 2, só em paid e linked

// Linha do tempo ganha o tipo "address_edited".

// DriverActiveLoad.load ganha:
addressChanges: { field: "pickup" | "dropoff"; from: LoadPlace; to: LoadPlace; at: string }[];
// só as correções feitas depois do vínculo deste motorista; vazio no resto
```

| Onde             | Texto                                                                                                 |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| Botão no detalhe | "Corrigir endereços" e, embaixo, "2 correções restantes, antes do rastreio"                           |
| Diálogo          | "Corrigir os endereços?" / "O motorista vê o que mudou. Restam {n} correções." / "Confirmar correção" |
| Linha do tempo   | "Endereço corrigido"                                                                                  |
| Motorista        | "O embarcador corrigiu a entrega" (ou "a coleta"), "de {antigo}" → "para {novo}"                      |
| Erros            | "As correções acabaram." / "O rastreio já começou: os endereços estão travados."                      |

## Etapas

1. **Contratos, banco e API.** Fecha AC-06.1 a AC-06.4.
2. **Telas do embarcador e do motorista.** Fecha AC-06.5 e AC-06.6.
3. **Documentos, revisão e PR.**

## Critérios de aceite

### AC-06.1 — Corrigir antes do rastreio

- **Dado** uma carga paga ou vinculada
- **Quando** o embarcador corrige a entrega
- **Então** a carga tem o endereço novo, `addressEditsLeft` cai para 1, a linha do tempo ganha "Endereço corrigido" e
  o histórico guarda de e para
- **Prova:** teste `apps/api/src/loads/address-edits.int-spec.ts`

### AC-06.2 — No máximo 2

- **Dado** uma carga com 2 correções
- **Quando** o embarcador tenta a terceira
- **Então** recebe `409 address_edits_exhausted` e nada muda
- **Prova:** teste `apps/api/src/loads/address-edits.int-spec.ts`

### AC-06.3 — Travado no rastreio

- **Dado** uma carga em rastreio, ou duas requisições disputando com o início do rastreio
- **Quando** o embarcador corrige
- **Então** recebe `409 addresses_locked`; o banco também recusa mudar endereço fora de paid/linked ou sem somar a
  correção
- **Prova:** teste `apps/api/src/loads/address-edits.int-spec.ts`

### AC-06.4 — O motorista vê o que mudou

- **Dado** um motorista vinculado
- **Quando** o embarcador corrige a entrega depois do vínculo
- **Então** `GET /driver/load` traz `addressChanges` com de e para; um motorista que vinculou depois não vê a
  correção antiga
- **Prova:** teste `apps/api/src/loads/address-edits.int-spec.ts`

### AC-06.5 — Tela do embarcador

- **Dado** o detalhe de uma carga paga ou vinculada
- **Quando** o embarcador toca "Corrigir endereços", escolhe outro lugar e confirma
- **Então** volta ao detalhe com o endereço novo e "1 correção restante"; sem correções, o botão some
- **Prova:** teste `apps/mobile/src/features/load/edit-addresses-screen.test.tsx`

### AC-06.6 — Aviso ao motorista

- **Dado** a carga vinculada com uma correção depois do vínculo
- **Quando** o motorista abre o Início
- **Então** vê "O embarcador corrigiu a entrega" com de → para
- **Prova:** teste `apps/mobile/src/features/driver/active-load.test.tsx`

## Riscos e em aberto

| Risco ou pergunta                                                | Padrão se ninguém responder                                             |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| O motorista vinculado pode não querer a carga com o destino novo | Ele desiste pelo app (conta como a troca da regra 5.6)                  |
| Uma correção para muito longe muda a viagem sem mudar o prêmio   | Aceito: preço e prêmio são fixos (regra 4.1)                            |
| Endereço antigo é dado pessoal                                   | Fica com a carga e sai junto com ela na política de retenção (parte 10) |

## Decisões tomadas na execução

Só o que a spec não previa.

| Decisão                                                                                                     | Por quê                                                                               |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| O banco aceita trocar os endereços de uma carga encerrada só pelo marcador `anonymized` com coordenadas 0/0 | Deixa pronta a anonimização da política de retenção (parte 10) sem abrir outra brecha |
| O histórico `load_address_edits` só aceita inclusão, também para a retenção                                 | A parte 10 precisa decidir como apagar ou anonimizar o histórico junto com a carga    |
| O diálogo diz "Resta 1 correção." ou "Esta é a última correção."                                            | O texto da spec ("Restam {n} correções.") fica errado com 1 e 0                       |
| O botão de salvar diz "Salvar correção" e abre o diálogo                                                    | Igual ao padrão das outras telas: confirmar só no diálogo                             |
