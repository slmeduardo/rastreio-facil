# 15 — E-mail e fotos em provedores reais, por padrão aberto

- **Status:** entregue
- **Branch:** `feat/real-mail-storage`
- **Regras:** 12 e 13 de [business-rules.md](../../product/business-rules.md);
  [0044](../../decisions/0044-real-providers.md)

<!-- Status: rascunho → aprovada → em execução → entregue. Só o dono aprova. -->

## Objetivo

A API manda e-mail e guarda a foto do canhoto num provedor de verdade, sem depender de qual provedor o dono vai
escolher. Deu certo quando trocar de provedor de e-mail ou de armazenamento for só preencher variáveis, a produção
aceita `MAIL_TRANSPORT=smtp` e `RECEIPT_STORAGE=s3`, e os testes provam o envio e a guarda contra servidores locais
que falam os mesmos protocolos.

## Decisões fixas

Em 2026-12-19 o dono pediu que o trabalho seguisse sem ele ("preciso de tudo resolvido e o que precisa de mim
mastigado"). As escolhas abaixo são padrões do Claude, listadas também em "Riscos e em aberto". Pix e busca de
endereço não têm padrão aberto e continuam na parte 11.

| Tema                      | Decisão                                                                                                                                                                                                                                       |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E-mail                    | `MAIL_TRANSPORT=smtp` com `nodemailer`. SMTP serve para Resend, Amazon SES, Brevo, Postmark e outros: o dono escolhe o provedor e preenche `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` e `MAIL_FROM`                               |
| Criptografia do e-mail    | Porta 465 usa TLS direto; qualquer outra porta exige STARTTLS (`requireTLS`). Certificado sempre conferido. Em produção, sem TLS a API não sobe                                                                                               |
| Tempo do e-mail           | Conexão em até 10 s e resposta em até 20 s; uma conexão reaproveitada, no máximo 2 ao mesmo tempo                                                                                                                                             |
| O que vai no log          | Nada do destinatário nem do texto: falha só por `describeError`, como hoje. Um destinatário recusado pelo servidor não aparece no log                                                                                                         |
| Fotos                     | `RECEIPT_STORAGE=s3` com `aws4fetch` (assinatura SigV4 sobre `fetch`, sem SDK pesado). Serve para Amazon S3, Cloudflare R2, Backblaze B2, MinIO e outros: `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` |
| Endereço do armazenamento | Estilo caminho: `{S3_ENDPOINT}/{S3_BUCKET}/{chave}`. Em produção `S3_ENDPOINT` precisa ser `https://`; sem userinfo, query nem fragmento; `S3_BUCKET` sem `/` nem `..`                                                                        |
| Privacidade da foto       | O objeto nunca é público: a API lê e devolve a foto como hoje, sem URL assinada para o celular. O balde privado é responsabilidade do dono e está no checklist                                                                                |
| Sobrescrever              | `PUT` com `If-None-Match: *`: uma chave que já existe não é trocada (igual ao `wx` da pasta local). `412` vira erro                                                                                                                           |
| Ler e apagar              | `GET` com `404` devolve `null` e `DELETE` com `404` não é erro só quando o XML traz `<Code>NoSuchKey</Code>` (o corpo do erro é lido até 8 KiB); outro `404`, como `NoSuchBucket`, é erro                                                     |
| Tempo das fotos           | Cada chamada em até 20 s (`AbortSignal.timeout`), inclusive lendo a resposta; `redirect: "manual"` (qualquer 3xx é erro)                                                                                                                      |
| Dependências novas        | `nodemailer` e `aws4fetch` na API; `smtp-server` e os tipos só nos testes. Ficam em "Perguntas abertas" do ROADMAP para o dono aprovar                                                                                                        |

Escolha que vale além desta parte vira ADR: a [0044](../../decisions/0044-real-providers.md) ganha a parte do
e-mail e das fotos ("por padrão aberto; o provedor é do dono").

## Fora do escopo

| Item                                             | Onde entra                         |
| ------------------------------------------------ | ---------------------------------- |
| Pix real e busca de endereço real                | Parte 11 (precisa do provedor)     |
| E-mail em HTML                                   | Só se pedirem (decisão 12 do 0005) |
| Webhook de devolução ou reclamação de e-mail     | Depois do provedor escolhido       |
| Criar balde, domínio, SPF, DKIM e DMARC          | Dono, no checklist                 |
| URL assinada para o celular baixar a foto direto | Só se o tráfego pedir              |

## Arquivos

Dono: `backend` na API; `test-engineer` nos testes.

```text
apps/api/package.json                       alterar  nodemailer, aws4fetch; dev: smtp-server, @types/nodemailer, @types/smtp-server
apps/api/src/config/env.ts                  alterar  smtp e s3 nas listas aceitas; variáveis novas; regras de produção
apps/api/src/config/env.spec.ts             alterar  validação das variáveis novas
apps/api/src/mail/smtp.mailer.ts            criar    Mailer por SMTP
apps/api/src/mail/mail.module.ts            alterar  createMailer recebe a configuração
apps/api/src/mail/smtp.mailer.int-spec.ts   criar    envio contra um servidor SMTP local (smtp-server)
apps/api/src/loads/s3-receipt-storage.ts    criar    ReceiptStorage por S3
apps/api/src/loads/s3-receipt-storage.spec.ts criar  contra um servidor HTTP local que confere a assinatura
apps/api/src/loads/loads.module.ts          alterar  escolhe o armazenamento s3
apps/api/.env.example                       alterar  variáveis novas, comentadas
docs/architecture/notifications.md, api.md, loads.md, overview.md alterar
docs/decisions/0044-real-providers.md       alterar
docs/product/launch-checklist.md            alterar  o que sobra para o dono
docs/roadmap/ROADMAP.md, CHANGELOG.md       alterar
```

## Contratos

```ts
// env.ts
MAIL_TRANSPORT: "console" | "memory" | "smtp";
// com smtp, obrigatórias: SMTP_HOST, SMTP_USER, SMTP_PASSWORD, MAIL_FROM; SMTP_PORT padrão 465
// MAIL_FROM no formato "Nome <endereco@dominio>" ou só o endereço; validado como e-mail
RECEIPT_STORAGE: "local" | "s3";
// com s3, obrigatórias: S3_ENDPOINT (URL), S3_REGION (padrão "auto"), S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY
// produção: S3_ENDPOINT https; SMTP com TLS (465 direto ou STARTTLS exigido)

class SmtpMailer extends Mailer {
  constructor(options: {
    host: string;
    port: number;
    user: string;
    password: string;
    from: string;
    allowSelfSigned?: boolean /* só testes */;
  });
  send(message: MailMessage): Promise<void>; // texto puro, sem HTML
  close(): Promise<void>; // fecha o pool no desligamento da API
}

class S3ReceiptStorage extends ReceiptStorage {
  constructor(options: {
    endpoint: string;
    region: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
  });
  put(key: string, photo: Buffer): Promise<void>; // Content-Type image/jpeg, If-None-Match: *
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}
```

| Erro de configuração (env.ts) | Mensagem                                                            |
| ----------------------------- | ------------------------------------------------------------------- |
| smtp sem uma variável         | `SMTP_HOST is required when MAIL_TRANSPORT=smtp` (uma por variável) |
| s3 sem uma variável           | `S3_BUCKET is required when RECEIPT_STORAGE=s3` (uma por variável)  |
| produção com S3 sem https     | `S3_ENDPOINT must use https in production`                          |

As mensagens nunca repetem o valor de uma variável.

## Etapas

1. **E-mail por SMTP.** Fecha AC-15.1, AC-15.2 e AC-15.5.
2. **Fotos por S3.** Fecha AC-15.3, AC-15.4 e AC-15.5.
3. **Documentos, revisão e PR.**
4. **Revisão de segurança:** endurece o `404` e os redirecionamentos do S3, limpa a foto quando o `PUT` falha, sobe e desliga a fila de e-mail sem prender o boot nem um lote, aumenta o limite de envio para 45 s e valida `S3_ENDPOINT` e `S3_BUCKET`. Fecha os mesmos critérios.

## Critérios de aceite

### AC-15.1 — O e-mail sai por SMTP com TLS

- **Dado** um servidor SMTP local com TLS e usuário e senha
- **Quando** a API manda o e-mail de nova senha e um aviso da parte 08 com `MAIL_TRANSPORT=smtp`
- **Então** o servidor recebe cada um com remetente `MAIL_FROM`, destinatário, assunto e texto certos, só depois de
  autenticar dentro do TLS
- **Prova:** teste `apps/api/src/mail/smtp.mailer.int-spec.ts`

### AC-15.2 — Falha de envio não vaza dado

- **Dado** um servidor SMTP que recusa o destinatário, ou que não responde
- **Quando** a API tenta enviar
- **Então** a chamada falha em até 20 s, o aviso da parte 08 volta para a fila com espera, e o log não traz o
  destinatário, o assunto nem o texto
- **Prova:** teste `apps/api/src/mail/smtp.mailer.int-spec.ts`

### AC-15.3 — A foto vai para o armazenamento assinada e privada

- **Dado** um servidor HTTP local que imita o S3 e confere a assinatura SigV4
- **Quando** a API guarda, lê e apaga uma foto com `RECEIPT_STORAGE=s3`
- **Então** cada chamada vai assinada para `{endpoint}/{bucket}/{chave}`, a foto volta igual, uma chave repetida não é
  trocada e apagar duas vezes não dá erro
- **Prova:** teste `apps/api/src/loads/s3-receipt-storage.spec.ts`

### AC-15.4 — Foto que não existe e armazenamento fora do ar

- **Dado** uma chave sem foto, e um armazenamento que demora mais de 20 s ou responde `500`
- **Quando** a API lê a chave
- **Então** a chave sem foto dá `null`, e as falhas viram erro sem a chave secreta nem a assinatura na mensagem
- **Prova:** teste `apps/api/src/loads/s3-receipt-storage.spec.ts`

### AC-15.5 — A produção aceita os provedores reais e recusa configuração fraca

- **Dado** `NODE_ENV=production`
- **Quando** a configuração tem `MAIL_TRANSPORT=smtp` e `RECEIPT_STORAGE=s3` completos, ou falta uma variável, ou o
  `S3_ENDPOINT` é `http://`
- **Então** a completa passa na validação, e as outras são recusadas com a mensagem da tabela, sem o valor
- **Prova:** teste `apps/api/src/config/env.spec.ts`

## Riscos e em aberto

| Risco ou pergunta                            | Padrão se ninguém responder                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------------ |
| Qual provedor de e-mail                      | Recomendação no kit de decisões; o código serve para qualquer um com SMTP      |
| Qual armazenamento                           | Recomendação no kit de decisões; o código serve para qualquer um compatível S3 |
| Provedor que ignora `If-None-Match` no `PUT` | Aceito: a chave vem da API e é única por canhoto                               |
| Dependências novas sem aprovação             | Entram e ficam em "Perguntas abertas" do ROADMAP                               |
| E-mail recusado ou devolvido não é visto     | Webhook do provedor depois da escolha                                          |

## Decisões tomadas na execução

Só o que a spec não previa.

| Decisão                                                                                             | Por quê                                                                                                                            |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `404` do S3 só é chave ausente quando o corpo XML traz `<Code>NoSuchKey</Code>`                     | Um `404` sem essa marca costuma ser `NoSuchBucket` ou endpoint errado                                                              |
| O corpo do erro é lido até 8 KiB; redirecionamentos usam `redirect: "manual"`                       | Não há leitura sem teto nem seguimento de 3xx para outro endereço                                                                  |
| Um `PUT` que falha (exceto `ObjectExistsError`) apaga a chave em seguida, ignorando erro da limpeza | Um timeout depois de gravar não deixa foto órfã nem esconde o erro original                                                        |
| A fila de e-mail sobe sem aguardar a primeira varredura e para no primeiro erro de transporte       | O boot não prende num SMTP lento; um lote com falha não prende o desligamento nem repete tudo                                      |
| O limite de envio da fila é 45 s                                                                    | Cobre o pior caso do SMTP (conexão de até 10 s + resposta de até 20 s) sem desistir de uma mensagem que o pool ainda pode entregar |
| O pool SMTP fecha em `onApplicationShutdown`                                                        | O HTTP ainda pode aceitar e-mail depois do `beforeApplicationShutdown`                                                             |
| O certificado do servidor SMTP dos testes é gerado a cada execução com `openssl`                    | Nenhuma chave privada entra no repositório, que é público                                                                          |
| Testes que simulam falha de envio falham só para o destinatário testado                             | A fila da parte 08 agora roda em segundo plano e pode enviar outro e-mail no meio do teste                                         |
| `@types/smtp-server` não entrou                                                                     | O `smtp-server` já traz os tipos                                                                                                   |
