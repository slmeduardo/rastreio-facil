# 23 — Viagem sem internet e canhoto que não se perde

- **Status:** em execução
- **Branch:** `fix/offline-trip`
- **Regras:** 6.2, 6.4 e 13 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

Fechar o que a auditoria do app e do deploy de 2026-12-19 achou e que faz um motorista de verdade perder os R$ 7.
Deu certo quando:

- o motorista que reabre o app sem internet no meio da viagem vê a viagem e consegue fotografar o canhoto (regra 6.4:
  "funciona offline");
- o GPS que não responde não prende a câmera nem perde a foto;
- sair da conta com canhoto ou pontos na fila pede confirmação;
- a câmera do canhoto não exige localização "o tempo todo";
- a API não sobe em produção sem `TRUST_PROXY`.

## Decisões fixas

Em 2026-12-19 o dono pediu que o trabalho seguisse sem ele. As escolhas abaixo são padrões do Claude, listadas também
em "Riscos e em aberto". A parte 07 (rastreio em segundo plano por 7 dias) continua guardada; esta parte só conserta o
que existe hoje.

| Tema                              | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Carga ativa sem internet          | Junto da carga ativa que o app já guarda para o rastreio (`tracking-store`), guarda um **retrato da carga** (a resposta `DriverLoad` da última vez que a API respondeu), preso ao mesmo usuário e apagado junto. Se o app abre sem internet (erro de rede, sem dado), a tela do motorista mostra a viagem a partir do retrato, com um aviso "Sem internet. O que você fizer fica salvo e é enviado quando houver sinal.", roda o `syncTracking` e permite o canhoto. A tela tenta a API de novo sozinha a cada 30 s enquanto estiver offline. Um retrato de carga já encerrada pela API (`404` ou resposta sem carga) é apagado |
| GPS que não responde no canhoto   | A posição do canhoto espera no máximo **20 s**; sem resposta, usa a última posição conhecida do aparelho se tiver até **10 min**; sem nenhuma, cai no estado de erro de GPS que já existe, com a câmera liberada para tentar de novo. "Cancelar" e o voltar funcionam enquanto espera                                                                                                                                                                                                                                                                                                                                           |
| Sair da conta com dados na fila   | Se há rastreio ativo, pontos ou canhoto na fila, "Sair da conta" mostra um diálogo: "Você tem um canhoto ou pontos de rastreio que ainda não foram enviados. Se sair agora, eles se perdem e a entrega pode ficar sem comprovação." com "Sair mesmo assim" e "Voltar". Sem nada pendente, sai como hoje                                                                                                                                                                                                                                                                                                                         |
| Permissão do canhoto              | O botão do canhoto aparece também quando o rastreio está `blocked` por falta da permissão "o tempo todo" e quando está `on` (não em `off`); a câmera pede só a permissão de localização "durante o uso" para a posição da foto                                                                                                                                                                                                                                                                                                                                                                                                  |
| `TRUST_PROXY` em produção         | Com `NODE_ENV=production`, a API recusa subir sem `TRUST_PROXY` explícito e diferente de `false`, com mensagem clara; o `deploy.md` diz o valor para o Fly                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Canhoto recusado em segundo plano | Quando a fila apaga um canhoto recusado pela API, guarda o motivo (só o código do erro) e a tela da viagem mostra o texto de erro que já existe para ele, até o motorista tirar outra foto                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Respostas do motorista            | Os esquemas de **resposta** que o app lê (`DriverLoad`, `DriverActiveLoad` e afins em `packages/shared`) passam a aceitar campos a mais (`z.object` no lugar de `z.strictObject`), para um app antigo instalado não quebrar quando a API ganhar um campo. Os esquemas de **pedido** continuam estritos                                                                                                                                                                                                                                                                                                                          |
| Tela de erro                      | Um `ErrorBoundary` na raiz do app mostra "Algo deu errado. Tente de novo." com um botão que recarrega a tela, sem mostrar a mensagem do erro                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## Fora do escopo

| Item                                                           | Onde entra                              |
| -------------------------------------------------------------- | --------------------------------------- |
| Rastreio em segundo plano por 7 dias, aviso "O rastreio parou" | Parte 07 (guardada)                     |
| Parar a coleta no aparelho depois do prazo, offline            | Parte 07 (o prazo muda para 7 dias)     |
| Notificação local quando a sessão cai durante o rastreio       | Parte 07                                |
| `min_machines_running`, Dependabot de npm, digest das imagens  | Parte 13 (deploy), anotado no checklist |

## Arquivos

```text
apps/mobile/src/features/tracking/tracking-store.ts (+ .web.ts)   alterar  retrato da carga ativa; motivo do canhoto recusado
apps/mobile/src/features/driver/driver-home.tsx                    alterar  viagem a partir do retrato offline; nova tentativa a cada 30 s
apps/mobile/src/features/tracking/receipt-flow.ts, location-updates.ts  alterar  espera de 20 s e última posição
apps/mobile/src/features/driver/trip-screen.tsx, receipt-camera.tsx    alterar  canhoto sem a permissão "o tempo todo"; motivo da recusa
apps/mobile/src/features/tracking/upload-queue.ts                  alterar  guardar o motivo da recusa
apps/mobile/src/features/auth/logout-button.tsx                    alterar  confirmação com dados na fila
apps/mobile/src/app/_layout.tsx                                    alterar  ErrorBoundary
packages/shared/src/load.ts                                        alterar  respostas tolerantes
apps/api/src/config/env.ts                                         alterar  TRUST_PROXY obrigatório em produção
docs/architecture/mobile.md, deploy.md                             alterar
docs/product/launch-checklist.md                                   alterar  itens da parte 13 anotados
```

## Contratos

Nenhuma rota nova nem código de erro novo. Os esquemas de resposta do motorista em `packages/shared` passam a
aceitar campos a mais; a API recusa subir em produção sem `TRUST_PROXY`.

## Etapas

Cada etapa termina com `pnpm check` verde e um commit.

1. Retrato da carga e viagem offline. Fecha AC-23.1.
2. GPS com prazo e canhoto sem a permissão "o tempo todo". Fecha AC-23.2 e AC-23.3.
3. Sair com dados na fila e motivo do canhoto recusado. Fecha AC-23.4 e AC-23.5.
4. `TRUST_PROXY`, respostas tolerantes e tela de erro. Fecha AC-23.6, AC-23.7 e AC-23.8.

## Critérios de aceite

### AC-23.1 — Viagem sem internet

- **Dado** um motorista com carga em rastreio cujo app foi fechado
- **Quando** ele reabre o app sem internet
- **Então** vê a viagem com o aviso de sem internet e o botão do canhoto, o rastreio é religado, e quando a rede volta a
  tela troca para a resposta da API sozinha
- **Prova:** teste `apps/mobile/src/features/driver/driver-home.test.tsx`

### AC-23.2 — GPS que não responde

- **Dado** o motorista tirando o canhoto com o GPS sem resposta
- **Quando** passam 20 s
- **Então** a foto usa a última posição de até 10 min, ou mostra o erro de GPS com a câmera liberada, e "Cancelar"
  funciona durante a espera
- **Prova:** teste `apps/mobile/src/features/tracking/tracking.test.tsx`

### AC-23.3 — Canhoto sem "o tempo todo"

- **Dado** uma carga em rastreio e a permissão de localização só "durante o uso"
- **Quando** o motorista abre a viagem
- **Então** o botão do canhoto aparece e a foto pede só a permissão "durante o uso"
- **Prova:** teste `apps/mobile/src/features/driver/trip-screen.test.tsx`

### AC-23.4 — Sair com dados na fila

- **Dado** um canhoto ou pontos ainda não enviados
- **Quando** o motorista toca em "Sair da conta"
- **Então** aparece o diálogo de perda, e só "Sair mesmo assim" apaga e sai; sem nada pendente, sai direto
- **Prova:** teste `apps/mobile/src/features/auth/logout-button.test.tsx`

### AC-23.5 — Canhoto recusado aparece

- **Dado** um canhoto na fila recusado pela API em segundo plano
- **Quando** o motorista olha a viagem
- **Então** vê o texto do erro e pode tirar outra foto
- **Prova:** teste `apps/mobile/src/features/tracking/tracking.test.tsx`

### AC-23.6 — `TRUST_PROXY` em produção

- **Dado** `NODE_ENV=production` sem `TRUST_PROXY` ou com `false`
- **Quando** a API valida o ambiente
- **Então** recusa subir com mensagem que cita `TRUST_PROXY`
- **Prova:** teste `apps/api/src/config/env.spec.ts`

### AC-23.7 — App antigo aceita campo novo

- **Dado** uma resposta de carga do motorista com um campo que o app não conhece
- **Quando** o app lê a resposta
- **Então** a tela funciona e o campo é ignorado
- **Prova:** teste `packages/shared/src/load.test.ts`

### AC-23.8 — Tela de erro

- **Dado** um erro de renderização numa tela
- **Quando** o app o captura
- **Então** mostra "Algo deu errado. Tente de novo." sem a mensagem do erro, e o botão recarrega a tela
- **Prova:** teste `apps/mobile/src/components/error-boundary.test.tsx`

## Riscos e em aberto

| Risco ou pergunta                                     | Padrão se ninguém responder                                                                     |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Retrato da carga com endereço corrigido depois        | Vale o retrato até a API responder; a foto é checada contra o destino da API                    |
| Última posição de até 10 min para o canhoto           | Aceito: a API confere os 2 km; 10 min a 80 km/h são ~13 km, então a API recusa se estiver longe |
| Confirmação em aparelho de verdade (iPhone e Android) | Fica para o teste do dono com build de desenvolvimento                                          |

## Decisões tomadas na execução

Só o que a spec não previa.

- O retrato é guardado para qualquer `DriverLoad` respondido (inclusive a carga `linked`) e a tela
  offline reaproveita o `ActiveLoad`, que passa o aviso de sem internet também para a carga vinculada;
  sem retrato, o estado anterior "Sua carga continua" continua sendo o fallback.
- O motivo do canhoto recusado é exibido no `FormAlert` do estado inicial do canhoto (o mesmo
  padrão do erro de captura), com o botão "Fotografar canhoto"; `setReceipt` limpa o motivo ao gravar
  uma foto nova e a viagem relê o motivo a cada leitura de 60 s.
- O diálogo de saída usa o título "Sair da conta?" e o `Dialog` destrutivo já existente; a leitura dos
  dados locais usa `getActive`, `count` e `getReceipt`, e uma falha nessa leitura mantém a saída
  direta como antes (a limpeza da conta apaga a fila de qualquer forma).
- A trava de `TRUST_PROXY` fica no `envSchema` (`superRefine` de produção), junto das demais travas
  de ambiente; a de `assertDeployable` continua só com termos e provedores para o smoke de imagem
  seguir provando as três travas esperadas. O valor do Fly continua sendo o CIDR observado no deploy
  real, sem fixar um CIDR no repositório.
- A tela de erro é um componente funcional próprio (`components/error-boundary.tsx`) exportado como
  `ErrorBoundary` no `_layout.tsx` da raiz, recebendo `{ error, retry }` do Expo Router; o `error`
  nunca é desenhado.
- Revisão de segurança da mesma parte: o botão do canhoto fica só em `on` e `blocked` (em `off` não
  há garantia de rastreio ativo no aparelho), e `setReceipt` devolve se guardou; quando não guarda,
  o canhoto mostra "Não deu para guardar a foto neste celular. Abra a viagem com internet e tente
  de novo." em vez da recusa da API.
- Revisão de segurança: o retrato é gravado só quando os dados mudam (o erro de releitura não o
  regrava) e a remoção por `404` fica num efeito próprio; a viagem offline vale para qualquer erro
  que não seja `401`/`404` da API, mantendo a nova tentativa a cada 30 s, e o retrato em memória é
  limpo quando a viagem termina. `syncTracking` com retrato nunca apaga a fila.
- Revisão de segurança: `currentPosition` devolve `timestamp` e `isLastKnown`; a viagem usa o
  horário da posição e não esconde o canhoto por distância de uma última posição conhecida. A foto
  temporária é apagada ao cancelar durante a captura, "Cancelar" fica desabilitado depois que a
  foto foi guardada, e a variante web de `location-updates` exporta
  `requestForegroundLocationPermission` devolvendo `false`.
