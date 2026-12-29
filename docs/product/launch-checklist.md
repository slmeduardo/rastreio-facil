# Publicação — checklist do dono

O que só você pode fazer: contas, decisões, contratos e lojas. Nada aqui foi feito. A lista técnica
completa do deploy está em [Pré-requisitos do primeiro deploy](#6-pré-requisitos-do-primeiro-deploy).

## 1. Decisões em aberto

- [ ] Provedor de Pix, de entrada e de saque (taxas, webhook, conferência do CPF do titular).
- [ ] Biblioteca de rastreio: testar `expo-location` + `expo-task-manager` em aparelho real (Android e
      iOS, tela bloqueada, sem internet, economia de bateria).
- [ ] Decisões com status `proposta` em [decisions/](../decisions/README.md) e itens `[A CONFIRMAR]` de
      `packages/shared/src/rules.ts`, como o bloqueio de saque por 24 h após trocar chave ou senha.
- [ ] Provedor de busca de endereço (custo, qualidade no Brasil, permissão de guardar coordenadas).
- [ ] Provedor de e-mail e armazenamento das fotos de canhoto (o código já fala SMTP e S3-compatível;
      falta escolher o fornecedor e criar a conta) e hospedagem.
- [ ] Uso dos mapas do OpenStreetMap em produção (política de uso dos tiles) ou outro provedor.
- [ ] Citar o OpenFreeMap (blocos do mapa no app do motorista) no texto de privacidade: o serviço vê o IP e a região olhada.

## 2. Jurídico e contábil (antes de receber dinheiro real)

- [ ] Consulta sobre os riscos da seção 14 (arrependimento, guarda de saldo de terceiros, impostos).
- [ ] Bases legais e prazos do inventário em
      [auth.md](../architecture/auth.md#exclusão-de-conta).
- [ ] Revisar o texto de `apps/mobile/src/features/legal/terms-content.ts` e preencher todos os
      `[A CONFIRMAR]` (empresa, contato, encarregado de dados, prazos, provedores).
- [ ] Prazo de apagamento do que hoje não é apagado: cargas, canhotos, carteira, saques, aceite dos
      termos e resumo de rota (pede um plano de implementação).
- [ ] Revisar o texto de consentimento do rastreio (`tracking-panel.tsx`).
- [ ] Diferenças entre as regras e o código, para implementar ou tirar das regras: início automático na
      coleta (6.1) e sinal de vida parado (6.2), as duas na parte 07.

## 3. Deploy

A imagem da API, o migrador de produção, o papel de banco separado, os cabeçalhos de segurança e o
site estático estão prontos na parte 16; o passo a passo está em
[deploy.md](../architecture/deploy.md). O que depende do dono continua abaixo.

- [ ] Todos os itens da [seção 6](#6-pré-requisitos-do-primeiro-deploy): provedores reais de Pix e
      endereço; e-mail e fotos configurados pelo dono; HTTPS com HSTS; variáveis e segredos; log do
      Postgres sem dado pessoal; papel do banco separado; CSP do site; `SUPPORT_EMAIL`; backups com
      restauração testada.
- [ ] E-mail real: escolher o provedor, criar o domínio de envio com SPF, DKIM e DMARC, conferir a
      retenção das mensagens no provedor (regra 13) e preencher `MAIL_TRANSPORT=smtp`, `SMTP_HOST`,
      `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` e `MAIL_FROM`.
- [ ] Fotos reais: escolher o armazenamento compatível com S3, criar um balde privado com acesso
      público bloqueado, dar à chave de acesso leitura, escrita, exclusão e `ListBucket` nesse balde
      (sem `ListBucket`, a AWS responde `403` para objeto ausente), confirmar com um `PUT` real que
      o provedor honra `If-None-Match` e preencher `RECEIPT_STORAGE=s3`, `S3_ENDPOINT`, `S3_REGION`,
      `S3_BUCKET`, `S3_ACCESS_KEY_ID` e `S3_SECRET_ACCESS_KEY`.
- [ ] Publicar os termos e trocar `CURRENT_TERMS_VERSION` (a API não sobe em produção com `"draft"`).
- [ ] Publicar a política de privacidade numa URL `https://` pública (as lojas pedem o link).
- [ ] Parte 13 (deploy), anotado: definir `min_machines_running` e `auto_stop` das máquinas no Fly e conferir no deploy real.
- [ ] Parte 13 (deploy), anotado: configurar Dependabot para as dependências npm e rodar `pnpm audit` antes do lançamento.
- [ ] Parte 13 (deploy), anotado: fixar as imagens do deploy por digest.

## 4. Contas e EAS

- [ ] Conta Expo, Apple Developer Program e Google Play Console (em nome da empresa).
- [ ] Confirmar o identificador `com.rastreiofacil.app` (não muda depois de publicado).
- [x] Em `apps/mobile`, rodar `eas init` (cria o id do projeto) e revisar a mudança na configuração:
      projeto `slmeduardo/rastreio-facil`, id em `app.config.ts`. Mudar o dono para a conta da
      empresa antes das lojas (transferir o projeto no expo.dev e trocar `owner`).
- [ ] Definir `EXPO_PUBLIC_API_URL` nos ambientes `development`, `preview` e `production` do EAS.
- [ ] Gerar um build `preview` e testar em aparelhos reais antes do `production`.
- [ ] "Salvar senha": Associated Domains (iOS) e asset links (Android), com o domínio definido
      `[A CONFIRMAR na doc]`.

## 5. Lojas

Rascunho das respostas no [kit das lojas](store-kit.md).

- [ ] Nome, descrição, ícone, capturas de tela, classificação etária e e-mail de suporte.
- [ ] Formulários de privacidade (App Privacy da Apple e Segurança dos dados do Google), iguais ao texto
      publicado.
- [ ] Justificativa da localização em segundo plano (o Google Play pede declaração e vídeo).
- [ ] Conta de teste para a revisão, com uma carga que o revisor consiga rastrear.
- [ ] Link para exclusão de conta pela web (exigido pelo Google Play): `https://<site>/account-deletion`.
- [ ] Respostas sobre criptografia (export compliance) no App Store Connect: o `app.config.ts` já declara
      `ITSAppUsesNonExemptEncryption: false`; confirmar no primeiro envio.
- [ ] Conferir as regras atuais de cada loja antes de enviar `[A CONFIRMAR na doc]`.

## 6. Pré-requisitos do primeiro deploy

Nenhum deploy público antes de todos os itens abaixo. O plano do deploy confere item a item.

Um item de plano só é marcado `[x]` quando o PR dele estiver **na `main`**.

- [ ] Plano **0004** entregue: limite de tentativas de login e de cadastro (regra 11) e teto de
      concorrência do hash de senha (semáforo com `503`).
- [ ] Planos **0005** e **0006** entregues: recuperação de senha e verificação de e-mail.
- [ ] Plano **0007** entregue: CORS (`CORS_ORIGINS`) e erros do Fastify sem eco da URL.
- [ ] **Provedor de Pix real** escolhido e integrado (plano próprio; critérios no "Em aberto" 1 do
      0019): `PIX_PROVIDER` com o valor real (a API só aceita `fake` com `NODE_ENV` explícito de dev/teste e banco local), segredo do webhook fora
      do repositório, taxa de entrada conferida num extrato do sandbox e linha do PSP no inventário da
      exclusão de conta.
- [ ] **Busca de endereço real** escolhida e integrada (0023): `GEOCODER` com o valor real (a API recusa
      o simulado em produção) e a chave só no servidor.
- [ ] **E-mail real** configurado (dono): provedor escolhido, domínio de envio com SPF, DKIM e
      DMARC, retenção das mensagens no provedor conferida (regra 13) e `MAIL_TRANSPORT=smtp` com
      `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` e `MAIL_FROM` (a API usa TLS e recusa
      `console` e `memory` em produção).
- [ ] **Armazenamento real das fotos** configurado (dono): provedor compatível com S3 escolhido,
      balde privado com acesso público bloqueado; a chave de acesso precisa de leitura, escrita,
      exclusão e `ListBucket` nesse balde (sem `ListBucket`, a AWS responde `403` para objeto
      ausente); conferir com um `PUT` real que o provedor honra `If-None-Match` (uma segunda gravação
      na mesma chave responde `412`); e `RECEIPT_STORAGE=s3` com `S3_ENDPOINT` (`https://`, sem
      userinfo, query nem fragmento), `S3_REGION`, `S3_BUCKET` (sem `/` nem `..`),
      `S3_ACCESS_KEY_ID` e `S3_SECRET_ACCESS_KEY` (a API recusa `local` em produção).
- [ ] `APP_URL` com a origem `https://` do site (a API recusa outra coisa em produção); o link de nova
      senha aberto por um celular real chega à tela certa.
- [x] **Cabeçalhos de segurança da API** (parte 16, AC-16.3): `X-Content-Type-Options`,
      `Referrer-Policy`, `X-Frame-Options` e `Content-Security-Policy` em toda resposta e
      `Strict-Transport-Security` só com `NODE_ENV=production`, inclusive nos erros do roteador
      (`400`/`414`) escritos pelo `handleFrameworkError` (`apps/api/src/app-setup.ts`).
- [ ] **HTTPS com HSTS no domínio real** (regra 12: dados "criptografados em trânsito"): certificado e
      proxy do host; conferir no deploy real que a API chega em `https://` com os cabeçalhos e HSTS.
- [ ] `CORS_ORIGINS` só com origens `https://`.
- [ ] `TRUST_PROXY` com os IPs/CIDRs do proxy real (no Fly, a faixa dos proxies **confirmada no
      deploy real**; não presuma `loopback`; nunca número, `true` nem CIDR mais largo que /8 ou /7;
      a API recusa). **Verificar no deploy real** por comportamento, a partir de duas redes
      diferentes: esgotar o limite de IP em uma e conferir `429` nela com a outra ainda tentando
      (se `TRUST_PROXY` estiver errado, todas caem juntas). Não ler linhas de `auth_throttles` (o IP
      fica só em HMAC) nem criar endpoint temporário para imprimir `request.ip`.
- [ ] `THROTTLE_KEY_SECRET` com pelo menos 32 bytes aleatórios (`openssl rand -hex 32`), guardado
      como segredo do provedor, nunca no repositório; definido uma vez (redefinir apaga os
      contadores/bloqueios de throttle em vigor).
- [ ] `ADMIN_ALLOWED_IPS` com os IPs/CIDRs de onde o painel de suporte pode ser acessado (obrigatório e
      não vazio em produção; fora da lista, toda rota `/admin` responde `404`; vazio fora de produção só
      aceita loopback). O primeiro `superadmin` é criado no servidor com
      `pnpm --filter @rastreio/api admin:create --email … --role superadmin`, digitando a senha pela
      entrada padrão ([admin.md](../architecture/admin.md#criar-um-admin)).
- [ ] `CPF_HASH_SECRET` com pelo menos 32 bytes aleatórios (`openssl rand -hex 32`), guardado como
      segredo do provedor, nunca no repositório; definido uma vez, nunca girar sem recalcular os
      hashes de `banned_cpfs`.
- [ ] **Log do Postgres sem dado pessoal:** `log_error_verbosity = terse` (tira o
      `DETAIL: Key (email)=(…)`), `log_min_error_statement = panic`, `log_parameter_max_length_on_error = 0`,
      `log_parameter_max_length = 0`, `log_statement = none`; conferir `log_min_duration_statement` e
      `auto_explain` (desligados ou sem parâmetros), `log_connections`/`log_disconnections` e a retenção
      dos logs do provedor. Se o provedor gerenciado não permitir algum ajuste, retenção curta.
- [ ] `UV_THREADPOOL_SIZE` decidido medindo no servidor (padrão 4; se subir o teto do hash, definir no
      ambiente do processo, no script `start` ou Dockerfile, e não no código).
- [ ] Termos e política de privacidade publicados (plano **0032**) e `CURRENT_TERMS_VERSION` diferente
      de `"draft"` (a API se recusa a subir em produção sem isso).
- [ ] `NODE_ENV=production` no ambiente do processo, conferido no deploy real (a imagem da parte 16 já
      fixa `ENV NODE_ENV=production`; falta conferir no host). Sem ele a API não exige
      `THROTTLE_KEY_SECRET` nem `CPF_HASH_SECRET` (gera um segredo aleatório por processo: os contadores
      recomeçam e os hashes de `banned_cpfs` deixam de bater a cada boot), não recusa os termos `"draft"`
      e trata o ambiente como dev (o Pix simulado só sobe com `NODE_ENV` explícito de dev/teste e banco
      local, plano 0020).
- [x] **Papel do banco da API separado do dono das migrations** (parte 16, AC-16.2): `rastreio_app`,
      criado por `apps/api/scripts/db-roles.sql` rodado como o mesmo usuário de
      `MIGRATION_DATABASE_URL` (sem superusuário também funciona), não é dono, não tem `TRUNCATE` nem
      `ALTER`/`DISABLE TRIGGER` — o só de inclusão de `admin_actions` depende dos gatilhos
      `admin_actions_append_only` e `admin_actions_no_truncate` —, não tem `TEMP` no banco nem
      `CREATE` no schema `public` (revogados do `PUBLIC` e conferidos), e as tabelas, sequências e
      funções futuras do dono entram por `ALTER DEFAULT PRIVILEGES`; `apps/api/src/db/db-roles.int-spec.ts`
      prova leitura, escrita, as três recusas e as novas recusas de objeto temporário/`public`.
- [x] **Travas de dinheiro para o papel da API** (plano 0019, Em aberto 11): as travas de dinheiro
      são gatilhos e valem para `rastreio_app` porque ele não é dono das tabelas (parte 16). Ele não
      desliga gatilhos nem esvazia as tabelas de dinheiro, não grava saldo do embarcador fora de um
      lançamento e não credita a carteira do motorista sem carga concluída; provado em
      `apps/api/src/db/db-roles.int-spec.ts`. Funções `SECURITY DEFINER` ficaram desnecessárias.
- [ ] Consulta jurídica e contábil (seção 2). Inclui as bases legais e os
      prazos do inventário da exclusão de conta ([auth.md](../architecture/auth.md#exclusão-de-conta)).
- [x] **Site do embarcador em arquivos estáticos** (parte 16, AC-16.4):
      `pnpm --filter @rastreio/mobile build:web` gera a pasta `dist` em `apps/mobile`; a CI confere
      `index.html`, rotas do embarcador e ausência de segredos (`.github/scripts/ci-image-smoke.sh`).
- [ ] **CSP e `Referrer-Policy` do site** (dono, no CDN; headers do servidor estático; o token da sessão fica no
      `localStorage`, plano 0009, Em aberto 3, `[A CONFIRMAR]`): `Content-Security-Policy: default-src
  'self'; script-src 'self'; connect-src 'self' <API_ORIGIN>; img-src 'self' data:
  https://tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; font-src 'self'; object-src 'none';
  base-uri 'none'; frame-ancestors 'none'; form-action 'self'` (blocos do Leaflet em
      `tile.openstreetmap.org`; `https://tiles.openfreemap.org` é só do app nativo, não entra na CSP do
      site; `'unsafe-inline'` em estilos porque o `react-native-web` injeta `<style>`; fontes empacotadas
      pelo `expo-font` vêm da própria origem) e `Referrer-Policy: no-referrer`, validados com
      `npx expo export -p web` (plano 0014, Testes manuais 4). A CSP recomendada e os demais cabeçalhos
      do CDN estão em [deploy.md](../architecture/deploy.md). Nenhum script de terceiros no
      site; o primeiro que entrar reabre a decisão do cookie `HttpOnly`.
- [ ] `SUPPORT_EMAIL` com uma caixa **monitorada** (a API não sobe em produção sem ele): é o endereço
      que o aviso de exclusão de conta dá a quem não pediu a exclusão (plano 0008).
- [ ] **Backups:** prazo de retenção definido e **roteiro de restauração** escrito e testado: antes de
      abrir a API ao público, reaplica as exclusões de conta posteriores ao ponto restaurado (linhas
      `account deleted <uuid>` do log → apagar `email_tokens` e `sessions` e chamar
      `AccountDeletionService.anonymize`). A retenção dos logs da API é **pelo menos** a dos backups.
