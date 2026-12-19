# 17 — Aparelho e versão do app

- **Status:** entregue
- **Branch:** `feat/device-info`
- **Regras:** 3, 11, 12 e 13 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

O suporte vê em qual aparelho e em qual versão do app cada conta entra, a plataforma bloqueia o aparelho junto com a
conta banida, e um aparelho com vários cadastros vira alerta. Deu certo quando o painel mostra os aparelhos de uma
conta, um aparelho bloqueado não cria conta nova nem entra, e três contas no mesmo aparelho geram um alerta.

## Decisões fixas

Em 2026-12-19 o dono pediu que o trabalho seguisse sem ele. As escolhas abaixo são padrões do Claude, listadas também
em "Riscos e em aberto".

| Tema                      | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identificador do aparelho | Um id de instalação: UUID v4 sorteado na primeira abertura, guardado no `SecureStore` (celular) ou no `localStorage` (site). No Android e no site, reinstalar gera outro id; no iOS o Keychain sobrevive à desinstalação, então o id pode continuar depois de reinstalar. Nenhum identificador do sistema, nenhuma biblioteca nova                                                                                                                                                                                        |
| O que o app manda         | Em toda requisição: `x-installation-id`, `x-app-platform` (`ios`, `android` ou `web`), `x-app-version` (versão do app) e `x-os-version` (versão do sistema). Nada de modelo, nome ou número do aparelho                                                                                                                                                                                                                                                                                                                   |
| Validação                 | Cabeçalho ausente ou fora do formato é ignorado, nunca recusa a requisição (versões antigas do app). Id: UUID; versões: até 32 caracteres de `[0-9A-Za-z.+-]`                                                                                                                                                                                                                                                                                                                                                             |
| Onde guarda               | Tabela `user_devices`: conta, id de instalação, plataforma, versões, primeira e última vez visto. Uma linha por conta e aparelho; no máximo 10 aparelhos vistos por conta nos últimos 90 dias (um id novo além do teto é ignorado, nunca apaga os antigos)                                                                                                                                                                                                                                                                |
| Frequência de escrita     | No cadastro, no login e, numa requisição autenticada, no máximo uma vez por hora por conta e aparelho. Na requisição autenticada, um `UPDATE` simples só toca a linha se ela não for vista há mais de uma hora, e um `INSERT ... SELECT ... WHERE NOT EXISTS` só cria a linha faltante (sem gatilho nem `ON CONFLICT` na linha recente)                                                                                                                                                                                   |
| Prazo                     | Aparelho não visto há 90 dias é apagado (tarefa diária), o mesmo prazo dos pontos. Some também na exclusão da conta                                                                                                                                                                                                                                                                                                                                                                                                       |
| Bloqueio                  | Ao banir uma conta (parte 12), os aparelhos vistos nela nos últimos 90 dias entram em `banned_installations` (um `INSERT ... SELECT` só). Cadastro, login ou confirmação de nova senha de um aparelho bloqueado: `403 account_banned`, o mesmo código de hoje. O superadmin pode desbloquear um aparelho com motivo (`installation_ban_lifts` + `admin_actions` na mesma transação); o bloqueio só vale quando o banimento mais novo é posterior ao último desbloqueio, e um bloqueio de conta posterior volta a bloquear |
| Alerta                    | Novo tipo `shared_device` em `fraud_flags`: 3 ou mais contas no mesmo aparelho em 30 dias, na varredura diária, uma vez por aparelho por mês. A `dedupe_key` usa HMAC do id de instalação (nunca o id completo) e `details` guarda só o id encurtado (8 caracteres) e as contas                                                                                                                                                                                                                                           |
| Painel                    | A conta ganha "Aparelhos": plataforma, versão do sistema, versão do app, id encurtado (8 primeiros caracteres), primeira e última vez, no máximo os 20 mais recentes. Sem motivo para ver (não é dado sensível); só o superadmin vê "Desbloquear aparelho", com motivo                                                                                                                                                                                                                                                    |
| Exportar meus dados       | O arquivo da parte 10 ganha os aparelhos da própria conta, completo (limitado pelo teto de 10 aparelhos por 90 dias)                                                                                                                                                                                                                                                                                                                                                                                                      |
| CORS                      | Os quatro cabeçalhos entram na lista permitida                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Termos                    | O texto (ainda `draft`) diz que guardamos plataforma, versões e um id de instalação por 90 dias, para suporte e antifraude, e que o id de aparelho bloqueado fica guardado enquanto o bloqueio durar                                                                                                                                                                                                                                                                                                                      |

## Fora do escopo

| Item                                           | Onde entra                                 |
| ---------------------------------------------- | ------------------------------------------ |
| Exigir versão mínima do app                    | Quando houver a primeira versão nas lojas  |
| Permissões do motorista (localização, bateria) | Parte 07                                   |
| Identificador do sistema (Android ID, IDFV)    | Só com biblioteca nova e aprovação do dono |

## Arquivos

Dono: `database` na migration; `backend` na API e no `shared`; `mobile-ui` no app; `test-engineer` nos testes.

```text
packages/shared/src/device.ts (ou no arquivo de contratos existente)  criar  nomes e formatos dos cabeçalhos
apps/api/drizzle/0043_device_info.sql       criar   user_devices, banned_installations, installation_ban_lifts, fraud kind shared_device
apps/api/src/db/schema.ts                   alterar
apps/api/src/auth/device-info.ts            criar   lê e valida os cabeçalhos
apps/api/src/auth/device.service.ts         criar   grava, bloqueia, apaga os vencidos
apps/api/src/auth/auth.service.ts, session guard, ban.service.ts  alterar
apps/api/src/loads/fraud-flags.service.ts   alterar  shared_device
apps/api/src/admin/*                        alterar  aparelhos na conta
apps/api/src/auth/account-export.service.ts alterar
apps/api/src/app-setup.ts                   alterar  CORS
apps/mobile/src/api/device-headers.ts (+ .web.ts)  criar  id de instalação e cabeçalhos
apps/mobile/src/api/client.ts               alterar  manda os cabeçalhos
apps/mobile/src/features/admin/admin-user-screen.tsx alterar  "Aparelhos"
apps/mobile/src/features/legal/terms-content.ts alterar
docs/architecture/auth.md, admin.md, api.md alterar
```

## Contratos

```ts
// cabeçalhos (todos opcionais)
"x-installation-id": string; // UUID v4
"x-app-platform": "ios" | "android" | "web";
"x-app-version": string;     // [0-9A-Za-z.+-]{1,32}
"x-os-version": string;      // [0-9A-Za-z.+-]{1,32}

// GET /admin/users/:id ganha
devices: {
  installationIdShort: string; // 8 primeiros caracteres
  platform: "ios" | "android" | "web" | null;
  osVersion: string | null;
  appVersion: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  banned: boolean;
}[];

// GET /auth/account/export ganha
devices: { installationId: string; platform: string | null; osVersion: string | null; appVersion: string | null; firstSeenAt: string; lastSeenAt: string }[];
```

| Onde              | Texto                                        |
| ----------------- | -------------------------------------------- |
| Painel, título    | "Aparelhos"                                  |
| Painel, vazio     | "Nenhum aparelho visto nos últimos 90 dias." |
| Painel, bloqueado | "Bloqueado"                                  |
| Alerta            | "Mesmo aparelho em {n} contas"               |

## Etapas

1. **Banco e API.** Fecha AC-17.1 a AC-17.4.
2. **App e painel.** Fecha AC-17.5 e AC-17.6.
3. **Documentos, revisão e PR.**

## Critérios de aceite

### AC-17.1 — A API anota o aparelho de cada conta

- **Dado** um app que manda os quatro cabeçalhos
- **Quando** cadastra, entra e faz requisições autenticadas
- **Então** existe uma linha por conta e aparelho com plataforma e versões, a última vez visto anda no máximo uma vez
  por hora, e cabeçalhos ausentes ou inválidos não recusam nada nem gravam lixo
- **Prova:** teste `apps/api/src/auth/device.int-spec.ts`

### AC-17.2 — Aparelho de conta banida não volta

- **Dado** uma conta banida pelo painel, vista num aparelho
- **Quando** alguém tenta criar conta ou entrar com outra conta nesse aparelho
- **Então** recebe `403 account_banned`, e um aparelho de outra pessoa continua entrando
- **Prova:** teste `apps/api/src/auth/device.int-spec.ts`

### AC-17.3 — Vários cadastros no mesmo aparelho viram alerta

- **Dado** três contas vistas no mesmo aparelho em 30 dias
- **Quando** a varredura diária roda duas vezes
- **Então** existe um único alerta `shared_device` com as contas
- **Prova:** teste `apps/api/src/loads/fraud-flags.int-spec.ts`

### AC-17.4 — Painel, exportação e prazo

- **Dado** uma conta com aparelhos, um visto há mais de 90 dias
- **Quando** o suporte abre a conta, a pessoa exporta os dados e a limpeza diária roda
- **Então** o painel e o arquivo mostram os aparelhos (o painel só com o id encurtado), e o aparelho antigo some
- **Prova:** teste `apps/api/src/auth/device.int-spec.ts`

### AC-17.5 — O app manda os cabeçalhos com um id estável

- **Dado** o app aberto duas vezes
- **Quando** faz requisições
- **Então** manda os quatro cabeçalhos, com o mesmo id de instalação nas duas aberturas
- **Prova:** teste `apps/mobile/src/api/device-headers.test.ts`

### AC-17.6 — "Aparelhos" no painel

- **Dado** uma conta com dois aparelhos, um bloqueado
- **Quando** o suporte abre a conta no painel
- **Então** vê os dois, com plataforma, versões e datas, e "Bloqueado" no segundo; sem aparelhos, vê o texto de vazio
- **Prova:** teste `apps/mobile/src/features/admin/admin-screens.web.test.tsx`

## Riscos e em aberto

| Risco ou pergunta                                | Padrão se ninguém responder                                                                                                                                    |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O id vem do próprio app: quem frauda pode trocar | Aceito: o bloqueio de aparelho é uma barreira a mais, não a principal                                                                                          |
| Reinstalar o app gera outro id                   | No Android e no site sim; no iOS o Keychain sobrevive à desinstalação, então o id pode continuar. Um identificador do sistema pede biblioteca nova e aprovação |
| Trocas de id para encher a conta                 | Teto de 10 aparelhos vistos por 90 dias por conta: id novo além do teto é ignorado e os antigos não são apagados                                               |
| Duas pessoas honestas no mesmo celular (família) | O alerta só avisa o suporte; nada é bloqueado sozinho                                                                                                          |
| Guardar versão do sistema é dado pessoal?        | Pouco sensível; entra nos termos e some em 90 dias                                                                                                             |

## Decisões tomadas na execução

- O alerta `shared_device` não cabe nas duas colunas de conta de `fraud_flags`: `userId` recebe a
  primeira conta em ordem de id, `otherUserId` fica nulo e `details` leva `accounts` (contagem) e
  `userIds` (ids separados por vírgula), sem mudar o contrato de `details`.
- No login de aparelho bloqueado a senha é conferida antes do `403 account_banned` (senha errada e
  e-mail desconhecido continuam `401 invalid_credentials`), como no bloqueio de conta; no cadastro a
  recusa vem depois do limite e dos termos e antes do hash e do `INSERT`, então e-mail novo e
  já cadastrado recebem o mesmo `403 account_banned` (nunca `email_taken`).
- A gravação no cadastro e no login é melhor esforço depois da transação (falha só é logada com
  `describeError`); a requisição autenticada usa o upsert único com a condição de uma hora já
  descrita na spec.
- O id do aparelho usa `crypto.getRandomValues` em `shared/device.ts` quando existe, com o mesmo
  sorteio de reserva `Math.random` do `request-id.ts` (o app nativo não tem `crypto.randomUUID`).
- No site, a versão do sistema vem do `userAgent`/`navigator.platform` e, quando não dá para ler,
  usa `unknown`; a versão do app vem de `Constants.expoConfig.version`, também com `unknown` de
  reserva. O mesmo vale para o nativo sem configuração (testes).
- O painel lista os aparelhos do mais recentemente visto para o mais antigo, com os rótulos
  "Sistema", "App", "Primeira vez" e "Última vez".
- A limpeza de aparelhos roda no boot e depois a cada 24 h (`PeriodicTask`), como a do canhoto;
  `DeviceService` é exportado do `AuthModule` para o painel.
- Revisão de segurança: cada conta fica com no máximo 10 aparelhos vistos nos últimos 90 dias; um
  id novo além do teto é ignorado e nenhuma linha antiga é apagada. O cadastro e o login gravam num
  único `INSERT ... SELECT ... WHERE (contagem) < 10 ... ON CONFLICT DO UPDATE`; na requisição
  autenticada, primeiro um `UPDATE` simples só atualiza linhas com mais de uma hora e um
  `INSERT ... SELECT ... WHERE NOT EXISTS` só cria a linha que falta, sem gatilho nem `ON CONFLICT`
  quando a linha já existe. O painel lista os 20 aparelhos mais recentes; a exportação continua
  completa, limitada pelo teto de 10/90 dias.
- O banimento de aparelhos é um `INSERT ... SELECT` só, sem parâmetros por linha. O
  `shared_device` agrega em SQL (`GROUP BY installation_id HAVING count(DISTINCT user_id) >= 3`) e
  insere os alertas em páginas de até 500 instalações, sem carregar tudo na memória. A `dedupe_key`
  usa `HMAC-SHA256(THROTTLE_KEY_SECRET, "installation\0" + id)` (novo `installation-hash.ts`, mesmo
  padrão de domínio do hash de CPF) e mais o mês; `details` guarda `accounts`, `userIds` e
  `installationIdShort` (8 caracteres), nunca o id completo. O painel casa `shared_device` também
  por `details.userIds` e mostra os e-mails mascarados de todas as contas envolvidas em
  `involvedEmails`.
- Desbloqueio de aparelho: `installation_ban_lifts` só de inclusão (id, admin, motivo, data);
  `banned_installations` deixou de ter índice único em `installation_id` e ganhou índice por
  instalação e data. Um aparelho está bloqueado quando o banimento mais novo é posterior ao último
  desbloqueio; um banimento de conta posterior insere uma nova linha e volta a bloquear. A rota
  `POST /admin/users/:id/devices/:shortId/unban` (só superadmin, motivo obrigatório) grava o
  desbloqueio e `unban_device` em `admin_actions` na mesma transação, só com o id encurtado no
  registro. No painel, o botão "Desbloquear aparelho" abre o mesmo diálogo de motivo.
- A confirmação de nova senha também passa os cabeçalhos do aparelho e recusa aparelho bloqueado
  com `403 account_banned`, desfazendo a troca de senha e mantendo o token, como no login. O texto
  do app para `403 account_banned` ficou neutro ("Este acesso está bloqueado. Se acha que é um
  engano, fale com o suporte.") porque vale para conta e aparelho; os termos dizem que o id de
  aparelho bloqueado fica guardado enquanto o bloqueio durar.
- O cliente do app confere de novo o `AbortSignal` depois de esperar os cabeçalhos do aparelho. No
  iOS o Keychain sobrevive à desinstalação, então o id pode continuar depois de reinstalar (o
  Android e o site geram outro). O roteiro de deploy manda publicar a API antes do site, porque a
  API antiga não conhece os quatro cabeçalhos no CORS.
  | Ao bloquear a conta, a tela já mostra os aparelhos como bloqueados | O bloqueio pega todo aparelho visto em 90 dias, que é a lista inteira; antes a tela só atualizava a conta |
