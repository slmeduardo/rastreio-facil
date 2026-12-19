# 10 — Privacidade: exportar meus dados e prazo do canhoto

- **Status:** entregue
- **Branch:** `feat/privacy`
- **Regras:** 13 de [business-rules.md](../../product/business-rules.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

Qualquer pessoa com conta baixa os próprios dados em um arquivo, sem pedir ao suporte, e a foto do canhoto não fica
guardada para sempre. Deu certo quando o embarcador baixa o arquivo pelo site, o motorista compartilha o arquivo pelo
celular, o arquivo não traz senha, sessão nem dado de outra pessoa, e a foto some do armazenamento 90 dias depois do
fim da carga, com o embarcador vendo por quê.

## Decisões fixas

Em 2026-12-18 o dono pediu que o trabalho seguisse sem esperar por ele ("vai embora fazendo, se precisar trocar a
gente vai fazendo"). As escolhas abaixo são padrões do Claude, listadas também em "Riscos e em aberto".

| Tema                 | Decisão                                                                                                                                                                                                                 |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prazo do canhoto     | A foto é apagada **90 dias** depois do fim da carga, o mesmo prazo dos pontos brutos (regra 13). Ficam a hora, o lugar e o tamanho da foto, que provam a entrega e o pagamento                                          |
| Como apaga           | Tarefa periódica, de hora em hora, como a dos pontos: apaga o arquivo e marca `photo_deleted_at`. O banco só deixa marcar uma vez, só depois dos 90 dias, e nunca desfaz                                                |
| Canhoto apagado      | `GET /loads/:id/receipt` devolve `410 receipt_expired`; o embarcador vê "A foto foi apagada 90 dias depois do fim da carga, como dizem os termos."                                                                      |
| Exportar             | `GET /auth/account/export`: um JSON com tudo o que a conta guarda dela mesma. Na web baixa `rastreio-facil-dados-AAAA-MM-DD.json`; no celular abre a folha de compartilhar do sistema (`Share`), sem biblioteca nova    |
| O que vai no arquivo | Conta (sem senha nem sessões), aceites de termos e consentimentos, cargas da conta com endereços, correções e linha do tempo, pagamentos e créditos (embarcador), carteira, saques e pontos ainda guardados (motorista) |
| O que não vai        | Hash de senha, tokens, sessões, códigos de carga ativos, e dados de outra pessoa (nome e e-mail do motorista ou do embarcador da carga)                                                                                 |
| Limite               | 5 exportações por hora por conta, no limitador que já existe (Postgres)                                                                                                                                                 |
| Onde fica o botão    | Conta → "Baixar meus dados", nos dois papéis, com a legenda "Um arquivo com tudo o que guardamos sobre você."                                                                                                           |
| Termos               | Os termos (ainda `draft`) ganham o prazo de 90 dias do canhoto e o caminho "Conta → Baixar meus dados"                                                                                                                  |

## Fora do escopo

| Item                                                    | Onde entra                               |
| ------------------------------------------------------- | ---------------------------------------- |
| Anonimizar endereços antigos e o histórico de correções | Quando o dono decidir o prazo das cargas |
| Apagar canhotos de contas excluídas antes dos 90 dias   | Segue o mesmo prazo                      |
| Exportar em PDF ou CSV                                  | Só se pedirem                            |
| Prazo de backups e logs                                 | Parte 13 (checklist de lançamento)       |

## Arquivos

Dono: `database` nas migrations; `backend` na API e no `shared`; `mobile-ui` no app; `test-engineer` nos testes.

```text
packages/shared/src/rules.ts            alterar  RECEIPT_PHOTO_RETENTION_DAYS: 90
packages/shared/src/auth.ts            alterar  accountExportSchema
packages/shared/src/errors.ts           alterar  receipt_expired
apps/api/drizzle/0033_receipt_retention.sql criar  delivery_receipts.photo_deleted_at e o gatilho que só deixa marcar uma vez, depois do prazo
apps/api/src/db/schema.ts               alterar  coluna nova
apps/api/src/loads/receipt-retention.service.ts criar  tarefa periódica que apaga as fotos vencidas
apps/api/src/loads/loads.service.ts     alterar  410 receipt_expired
apps/api/src/auth/account-export.service.ts criar  monta o arquivo
apps/api/src/auth/account.controller.ts alterar  GET /auth/account/export
apps/mobile/src/api/auth-api.ts         alterar  exportAccount
apps/mobile/src/features/account/export-data.ts(.web.ts) criar  baixar na web, compartilhar no celular
apps/mobile/src/features/account/account-screen.tsx alterar  "Baixar meus dados"
apps/mobile/src/features/load/receipt-view.tsx alterar  mensagem do 410
apps/mobile/src/features/legal/terms-content.ts alterar  prazo e caminho da exportação
docs/architecture/auth.md, loads.md, CHANGELOG.md alterar
```

## Contratos

```ts
// GET /auth/account/export (qualquer conta logada)
// 200 AccountExport | 401 | 429
interface AccountExport {
  exportedAt: string;
  account: {
    id: string;
    role: "shipper" | "driver";
    name: string | null;
    email: string;
    createdAt: string;
    emailVerifiedAt: string | null;
    notifyByEmail: boolean; // parte 08
  };
  consents: { kind: string; version: string; at: string }[]; // termos e rastreio
  loads: ExportedLoad[]; // como embarcador (as dele) ou como motorista (as que ele levou)
  payments?: {
    loadId: string;
    amountCents: number;
    status: string;
    createdAt: string;
    paidAt: string | null;
  }[]; // embarcador
  credits?: { amountCents: number; reason: string; at: string }[]; // embarcador
  wallet?: {
    entries: { kind: string; amountCents: number; at: string }[];
    withdrawals: { amountCents: number; status: string; at: string }[];
  }; // motorista
}
interface ExportedLoad {
  id: string;
  name: string | null;
  status: string;
  outcome: string | null;
  pickup: LoadPlace;
  dropoff: LoadPlace;
  priceCents: number;
  createdAt: string;
  trackingStartedAt: string | null;
  closedAt: string | null;
  closedBy: string | null;
  addressEdits: { field: "pickup" | "dropoff"; from: LoadPlace; to: LoadPlace; at: string }[];
  receipt: { takenAt: string; lat: number; lng: number; photoDeletedAt: string | null } | null;
  points?: { recordedAt: string; lat: number; lng: number }[]; // só motorista, só os ainda guardados
}
// O formato exato segue as tabelas que existem; nenhum campo de outra pessoa.

// GET /loads/:id/receipt ganha 410 { code: "receipt_expired" } quando photo_deleted_at existe.
```

| Onde                  | Texto                                                                      |
| --------------------- | -------------------------------------------------------------------------- |
| Conta                 | "Baixar meus dados" / "Um arquivo com tudo o que guardamos sobre você."    |
| Celular, compartilhar | título "Meus dados do Rastreio Fácil"                                      |
| Erro de limite        | "Você já baixou seus dados várias vezes. Tente de novo em uma hora."       |
| Canhoto apagado       | "A foto foi apagada 90 dias depois do fim da carga, como dizem os termos." |

## Etapas

1. **Banco e API.** Fecha AC-10.1 a AC-10.4.
2. **Telas e termos.** Fecha AC-10.5 e AC-10.6.
3. **Documentos, revisão e PR.**

## Critérios de aceite

### AC-10.1 — Exportar só o que é meu

- **Dado** um embarcador e um motorista com uma carga encerrada entre eles
- **Quando** cada um pede `GET /auth/account/export`
- **Então** cada arquivo traz a conta, a carga e o dinheiro do papel dele, e nenhum traz senha, sessão, token ou nome e
  e-mail da outra pessoa
- **Prova:** teste `apps/api/src/auth/account-export.int-spec.ts`

### AC-10.2 — Limite de exportações

- **Dado** uma conta que já exportou 5 vezes na última hora
- **Quando** pede de novo
- **Então** recebe `429`
- **Prova:** teste `apps/api/src/auth/account-export.int-spec.ts`

### AC-10.3 — A foto do canhoto some em 90 dias

- **Dado** uma carga encerrada há mais de 90 dias com canhoto, e outra há menos
- **Quando** a tarefa periódica roda
- **Então** só a foto da antiga sai do armazenamento e ganha `photo_deleted_at`; o embarcador recebe
  `410 receipt_expired` nela e a foto da nova continua
- **Prova:** teste `apps/api/src/loads/receipt-retention.int-spec.ts`

### AC-10.4 — O banco protege o prazo

- **Dado** um canhoto
- **Quando** alguém marca `photo_deleted_at` antes dos 90 dias, muda a marca depois de posta, ou tira a marca
- **Então** o banco recusa
- **Prova:** teste `apps/api/src/loads/receipt-retention.int-spec.ts`

### AC-10.5 — Baixar pela Conta

- **Dado** a tela Conta, na web e no celular
- **Quando** a pessoa toca "Baixar meus dados"
- **Então** na web baixa o arquivo JSON com a data no nome; no celular abre o compartilhar com o JSON; no `429` vê a
  mensagem de limite
- **Prova:** teste `apps/mobile/src/features/account/account-screen.test.tsx`

### AC-10.6 — Canhoto apagado e termos

- **Dado** uma carga com o canhoto apagado
- **Quando** o embarcador abre o canhoto
- **Então** vê "A foto foi apagada 90 dias depois do fim da carga, como dizem os termos.", e os termos citam o prazo e o
  caminho da exportação
- **Prova:** teste `apps/mobile/src/features/legal/terms-content.test.ts`

## Riscos e em aberto

| Risco ou pergunta                                                   | Padrão se ninguém responder                                               |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 90 dias pode ser pouco para uma disputa com o cliente do embarcador | O embarcador baixa a foto antes; o dono pode subir o prazo numa constante |
| O JSON no celular vai como texto no compartilhar, não como arquivo  | Aceito no MVP; trocar por arquivo pede `expo-sharing` (dependência nova)  |
| Endereços das cargas ficam enquanto a conta existir                 | Ficam: são o histórico do embarcador. Prazo das cargas fica para o dono   |
| O arquivo pode ser grande para um motorista com muitas viagens      | Só os pontos ainda guardados (90 dias); sem paginação no MVP              |

## Decisões tomadas na execução

Só o que a spec não previa.

| Decisão                                                                                      | Por quê                                                                                      |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| O motorista liberado antes do rastreio recebe a carga no arquivo, mas sem canhoto nem pontos | O canhoto e os pontos são de quem levou a carga depois (achado na revisão; teste em AC-10.1) |
| O limite de 5 por hora usa o limitador de e-mail que já existe (`export_account_email`)      | Mesma tabela e mesma regra de `Retry-After` das outras rotas                                 |
| A marca `photo_deleted_at` é posta depois de apagar o arquivo                                | Se a tarefa cair no meio, a próxima rodada apaga de novo sem erro                            |
