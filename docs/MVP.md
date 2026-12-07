# MVP — Rastreio Fácil

- **Status:** proposta (aguardando o usuário)
- **Base:** `REGRAS_DE_NEGOCIO.md` (revisão de 2026-11-18)

## Objetivo

Validar, com cargas e dinheiro reais, as duas apostas do negócio:

1. **Embarcador paga R$ 15 por carga** para ver o rastreio, sem cadastro burocrático.
2. **Motorista aceita ser rastreado por R$ 7** e conclui a carga com qualidade (risco 6 da seção 14).

O MVP é o **menor ciclo completo da regra 9**: criar e pagar → código → colar → rastrear (inclusive
offline) → canhoto → cobertura → R$ 7 ao motorista → saque. Tudo o que não for necessário para esse
ciclo, ou para entrar nas lojas, fica para depois.

## Critério de sucesso (proposta)

- **Funciona:** 20 cargas reais de ponta a ponta, com pelo menos 5 embarcadores e 10 motoristas.
- **Motorista topa:** pelo menos 60 % das cargas vinculadas terminam "concluída com qualidade".
- **Embarcador volta:** pelo menos 3 embarcadores criam uma segunda carga.
- **Dinheiro fecha:** em toda carga, a soma dos destinos é exatamente R$ 15 (conferido por consulta).

## Dentro do MVP

| #   | Bloco                    | O que entra                                                                                                                                                         | Regras             |
| --- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| 1   | Contas                   | Cadastro e login com e-mail e senha, um papel por conta, recuperação de senha, **excluir conta** (exigência das lojas), limite de tentativas de login               | 3, 11              |
| 2   | Criar e pagar carga      | Coleta e entrega por busca de endereço, preço com a taxa antes de pagar, Pix com validade de 30 min, webhook do provedor, pagar com crédito                         | 4.1, 4.2, 4.3, 5.1 |
| 3   | Código e vínculo         | Código de 12 caracteres liberado após o pagamento, copiar/compartilhar no WhatsApp, colar no app, 1 carga ativa por motorista, bloqueio por códigos errados         | 5.2, 5.3           |
| 4   | Cancelar                 | Embarcador cancela antes do rastreio → R$ 15 de crédito                                                                                                             | 5.5                |
| 5   | Consentimento e rastreio | Tela de consentimento, área de 500 m na coleta que liga o rastreio sozinha, botão "Iniciar rastreio agora", gravação em segundo plano, fila offline, envio em lotes | 6.1, 6.2, 6.3      |
| 6   | Mapa do embarcador       | Mapa da carga com a rota e as mensagens calmas ("Parado desde…", "Aguardando sinal…"); só daquela carga e só durante o rastreio                                     | 6.2, 6.3           |
| 7   | Canhoto                  | Foto a até 2 km do destino, funciona offline, envia os pontos pendentes antes; embarcador pode "Encerrar carga" durante o rastreio                                  | 6.4                |
| 8   | Fechamento               | Cálculo da cobertura (70 %, paradas, 30 min sem GPS, horário de gravação) e os 5 desfechos da seção 8, decididos uma única vez                                      | 7, 8               |
| 9   | Carteira e saque         | Disponível / "A receber se concluir" / histórico, saque por Pix com e-mail verificado e CPF, mínimo e carência, valor volta se o envio falhar                       | 4.4, 4.5           |
| 10  | Rotinas                  | Expirar Pix (30 min), código sem uso (30 dias), entrega não comprovada (96 h) e apagar pontos brutos (90 dias)                                                      | 4.2, 5.2, 6.3, 6.4 |
| 11  | Termos e privacidade     | Termos e política de privacidade aceitos no cadastro, com a tabela dos R$ 15 e os dados coletados                                                                   | 13                 |

## Fora do MVP (e o que fazemos no lugar)

| Fica para depois                                   | No MVP                                                                                                                            |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Trocar de motorista (5.6)                          | O embarcador cancela (vira crédito) e cria outra carga paga com esse crédito. O schema já suporta a troca; só a feature espera.   |
| Editar endereços (5.4)                             | Mesmo caminho: cancelar e criar outra carga antes do rastreio.                                                                    |
| Painel SUPERADMIN e chat (12)                      | Suporte por e-mail/WhatsApp; consultas de leitura no banco por uma pessoa da equipe, com registro manual do que foi consultado.   |
| Banimento por aparelho e CPF (3, 11)               | Só o "um CPF por conta" no primeiro saque.                                                                                        |
| Detecção de GPS falso (7, 11)                      | Só guardar o indicador de localização simulada que o aparelho informa; análise manual.                                            |
| Conferência diária de caixa (11)                   | Conferência manual semanal por consulta.                                                                                          |
| Padrões suspeitos (11)                             | Nada automático.                                                                                                                  |
| Exportar dados (13)                                | Pedido por e-mail, atendido à mão.                                                                                                |
| Site do embarcador em Next.js                      | Telas do embarcador no **mesmo app Expo, na web** (`pnpm web`), atrás do papel `shipper`. Um código só, menos RAM e menos deploy. |
| Pagamento atrasado ou duplicado vira crédito (4.2) | Tratado à mão pelo suporte até acontecer com frequência.                                                                          |

## Ordem dos planos

Cada linha é um plano e um PR, no ciclo de `docs/plans/README.md`. A ordem segue o caminho do dinheiro
e do rastreio; tarefas grandes ainda podem ser divididas.

| Plano | Bloco                                                                                                                                                                       | Depende de                                 |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| 0001  | Schema do banco                                                                                                                                                             | —                                          |
| 0002  | CI (checks, migrations e `test:db` no GitHub Actions)                                                                                                                       | 0001                                       |
| 0003  | Contas (API): cadastro com aceite dos termos, login, sessões, logout                                                                                                        | 0001                                       |
| 0004  | Contas (API): limite de tentativas e teto do hash de senha                                                                                                                  | 0003                                       |
| 0005  | Contas (API): `Mailer`, `email_tokens` e recuperação de senha                                                                                                               | 0004                                       |
| 0006  | Contas (API): verificação de e-mail                                                                                                                                         | 0005                                       |
| 0007  | API: CORS (`CORS_ORIGINS`) e erros do Fastify (`frameworkErrors`)                                                                                                           | 0004                                       |
| 0008  | Contas (API): excluir conta (anonimizar ou apagar dados pessoais)                                                                                                           | 0006                                       |
| 0009  | Contas (app): base das telas (URL da API, cliente tipado, sessão no aparelho)                                                                                               | 0007, 0008                                 |
| 0010  | Contas (app): mensagens de erro, rotas protegidas, login e sair                                                                                                             | 0009                                       |
| 0011  | Contas (app): cadastro (papel e aceite dos termos) e navegação zerada na troca de conta                                                                                     | 0010                                       |
| 0012  | Contas (app): base da sincronização entre abas (escopo da conta, porta `TabSync`, projeto jest web)                                                                         | 0011                                       |
| 0013  | Contas (app): sincronização da sessão entre abas no web                                                                                                                     | 0012                                       |
| 0014  | Contas (app): links do e-mail, parte 1 (captura do token antes do roteador; sessão na troca de senha)                                                                       | 0013                                       |
| 0015  | Contas (app): nova senha (tela do link de reset e módulo das telas de link)                                                                                                 | 0014                                       |
| 0016  | Contas (app): esqueci a senha (pedido do link, espera depois do envio, links no login e no cadastro; peças movidas do 0015)                                                 | 0015                                       |
| 0017  | Contas (app): confirmar e-mail (`/verify-email`) e minha conta (pedido de verificação)                                                                                      | 0016                                       |
| 0018  | Contas (app): excluir conta (tela, textos da carga ativa e aviso no login)                                                                                                  | 0017                                       |
| 0019  | Pagamentos (API): base do dinheiro no banco (tabelas da cobrança Pix e do crédito, travas de valor, de estado, de conta excluída e de retenção, consulta de conferência)    | 0018                                       |
| 0020  | Pagamentos (API): porta `PixProvider` com a taxa, provedor simulado aceito só em dev local, `PIX_PROVIDER` no env, conta do preço (`LoadQuote`)                             | 0019                                       |
| 0021  | Cargas (API): preço antes de pagar, criar carga (crédito + Pix, idempotente), ver e listar cargas, expiração do Pix (30 min)                                                | 0020                                       |
| 0022  | Pagamentos (API): webhook do Pix (assinatura, confirmação no provedor, idempotência), atrasado/duplicado registrado para o suporte, simulação do pagamento fora de produção | 0021                                       |
| 0023  | Busca de endereço: porta `Geocoder` na API (simulada em dev, recusada em produção) e campo de busca no app                                                                  | 0021                                       |
| 0024  | Cargas (app): nova carga, resumo do preço, tela do Pix e situação da carga                                                                                                  | 0022, 0023                                 |
| 0025  | Código, vínculo e cancelamento (com crédito)                                                                                                                                | 0024                                       |
| 0026  | Rastreio no app: consentimento, início, segundo plano, fila offline                                                                                                         | 0025 e a escolha da biblioteca de rastreio |
| 0027  | Recebimento dos pontos na API e mapa do embarcador                                                                                                                          | 0026                                       |
| 0028  | Canhoto e "Encerrar carga"                                                                                                                                                  | 0027                                       |
| 0029  | Fechamento: cobertura e desfecho                                                                                                                                            | 0028                                       |
| 0030  | Carteira e saque                                                                                                                                                            | 0029                                       |
| 0031  | Rotinas de expiração e expurgo (código sem uso, entrega não comprovada, pontos brutos; o Pix expira no 0021)                                                                | 0025, 0029                                 |
| 0032  | Termos, privacidade e lojas (EAS); Associated Domains e asset links ("salvar senha") `[A CONFIRMAR na doc]`                                                                 | todos                                      |

O bloco 1 (Contas) foi dividido em 0003–0008: o plano 0003 separou as partes (ver "Divisão" lá), o
0004 separou recuperação de senha e verificação de e-mail num plano próprio, e o 0005 dividiu esse
plano em três (recuperação de senha; verificação de e-mail; CORS e erros do Fastify, vindos do 0004),
empurrando os seguintes duas posições (ver "Divisão" do 0005). Os planos 0001 a 0004, já commitados,
citam numerações antigas (no 0001/0002, 0004 = Pix e 0012 = lojas; no 0003, 0005 = excluir conta, 0006
= telas e 0015 = termos; no 0004, 0006 = excluir conta, 0007 = telas, 0009 = código e 0016 = termos);
vale a tabela acima. O 0009 (telas de conta) foi dividido em quatro (0009 base; 0010 mensagens de erro,
login, sair e cadastro; 0011 links do e-mail; 0012 minha conta e exclusão; ver "Divisão" do 0009),
empurrando os seguintes três posições: Pix 0010 → **0013**, código 0011 → **0014**, rastreio no app
0012 → **0015**, pontos e mapa 0013 → **0016**, canhoto 0014 → **0017**, fechamento 0015 → **0018**,
carteira 0016 → **0019**, rotinas 0017 → **0020**, termos e lojas 0018 → **0021**. O 0010 separou o
cadastro num plano próprio (ver "Divisão" do 0010), empurrando de novo uma posição a partir do 0011:
cadastro **0011**; links do e-mail 0011 → **0012**; minha conta 0012 → **0013**; Pix 0013 → **0014**;
código 0014 → **0015**; rastreio no app 0015 → **0016**; pontos e mapa 0016 → **0017**; canhoto 0017
→ **0018**; fechamento 0018 → **0019**; carteira 0019 → **0020**; rotinas 0020 → **0021**; termos e
lojas 0021 → **0022**. O 0011 separou a sincronização entre abas num plano próprio (ver "Divisão" do
0011), empurrando mais uma posição a partir do 0012: abas **0012**; links do e-mail 0012 → **0013**;
minha conta 0013 → **0014**; Pix 0014 → **0015**; código 0015 → **0016**; rastreio no app 0016 →
**0017**; pontos e mapa 0017 → **0018**; canhoto 0018 → **0019**; fechamento 0019 → **0020**;
carteira 0020 → **0021**; rotinas 0021 → **0022**; termos e lojas 0022 → **0023**. O 0012 separou a
base (escopo da conta, porta `TabSync`, projeto jest web) da sincronização em si (ver "Divisão" do
0012), empurrando mais uma posição a partir do 0013: sincronização **0013**; links do e-mail 0013 →
**0014**; minha conta 0014 → **0015**; Pix 0015 → **0016**; código 0016 → **0017**; rastreio no app
0017 → **0018**; pontos e mapa 0018 → **0019**; canhoto 0019 → **0020**; fechamento 0020 → **0021**;
carteira 0021 → **0022**; rotinas 0022 → **0023**; termos e lojas 0023 → **0024**. Os planos 0001 a
0011 citam a numeração anterior; vale a tabela acima. O 0014 (links do e-mail) foi dividido em três (ver "Divisão" do 0014): captura do token e sessão **0014**; esqueci a senha e nova senha **0015**; confirmar e-mail, minha conta e excluir conta 0015 → **0016**; Pix 0016 → **0017**; código 0017 → **0018**; rastreio no app 0018 → **0019**; pontos e mapa 0019 → **0020**; canhoto 0020 → **0021**; fechamento 0021 → **0022**; carteira 0022 → **0023**; rotinas 0023 → **0024**; termos e lojas 0024 → **0025**. Os planos 0001 a 0013 citam a numeração anterior; vale a tabela acima. O 0015 (esqueci a senha e nova senha) foi dividido em dois (ver "Divisão" do 0015): nova senha **0015**; esqueci a senha **0016**; confirmar e-mail, minha conta e excluir conta 0016 → **0017**; Pix 0017 → **0018**; código 0018 → **0019**; rastreio no app 0019 → **0020**; pontos e mapa 0020 → **0021**; canhoto 0021 → **0022**; fechamento 0022 → **0023**; carteira 0023 → **0024**; rotinas 0024 → **0025**; termos e lojas 0025 → **0026**. Os planos 0001 a 0014 citam a numeração anterior; vale a tabela acima. O 0017 (confirmar e-mail, minha conta e excluir conta) foi dividido em dois (ver "Divisão" do 0017): confirmar e-mail e minha conta **0017**; excluir conta **0018**; Pix 0018 → **0019**; código 0019 → **0020**; rastreio no app 0020 → **0021**; pontos e mapa 0021 → **0022**; canhoto 0022 → **0023**; fechamento 0023 → **0024**; carteira 0024 → **0025**; rotinas 0025 → **0026**; termos e lojas 0026 → **0027**. Os planos 0001 a 0016 citam a numeração anterior; vale a tabela acima. O 0019 (criar carga e pagar por Pix) foi dividido em seis (ver "Divisão" do 0019): base do dinheiro no banco **0019**; porta do Pix, simulado e conta do preço **0020**; rotas de carga e expiração do Pix **0021**; webhook e simulação **0022**; busca de endereço **0023**; telas da carga e do Pix **0024**; código 0020 → **0025**; rastreio no app 0021 → **0026**; pontos e mapa 0022 → **0027**; canhoto 0023 → **0028**; fechamento 0024 → **0029**; carteira 0025 → **0030**; rotinas 0026 → **0031** (a expiração do Pix foi para o 0021); termos e lojas 0027 → **0032**. Os planos 0001 a 0018 citam a numeração anterior; vale a tabela acima.

## Decisões para o usuário

Antes de começar o 0019, precisamos destas respostas (padrão proposto entre parênteses):

1. **Provedor de Pix** (`[A CONFIRMAR]`: o MVP roda com o provedor simulado do 0020, aceito só em
   dev local; a comparação por taxa de entrada, taxa de saque e webhook está no "Em aberto" 1 do 0019, e
   a integração real é um plano próprio, pré-requisito do deploy).
2. **Biblioteca de rastreio em segundo plano** (decidir no 0026; `expo-location` + `expo-task-manager`
   até que um teste em aparelho real mostre que não basta).
3. **Itens [A CONFIRMAR] da seção 15** (usar os padrões propostos lá: mínimo de saque R$ 14,
   carência de 7 dias, 96 h para entrega não comprovada, CPF no primeiro saque).
4. **Telas do embarcador no Expo web** em vez de Next.js (sim).
5. **Consulta jurídica e contábil** dos riscos 1, 3 e 4 da seção 14 antes de receber dinheiro real
   (sim, antes do 0019 ir para produção).
6. **Carência antifraude depois de uma troca de senha por link** (regra 11; decidir e aplicar no
   0030, carteira e saque): cadastrar ou alterar a chave Pix e sacar ficam bloqueados por um tempo depois de
   `users.password_changed_at`, gravada pelo 0005 (24 h, `[A CONFIRMAR]`).
7. **Busca de endereço** (`[A CONFIRMAR]` no 0023: em dev e nos testes, um catálogo simulado atrás da
   porta `Geocoder`, recusado em produção; o provedor real é escolhido por custo, qualidade do endereço
   brasileiro, permissão de guardar as coordenadas e envio do texto da busca a terceiro).

## Pré-requisitos do primeiro deploy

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
- [ ] **Provedor de e-mail real** escolhido e integrado (plano próprio): `MAIL_TRANSPORT` com o valor
      real (a API recusa `console` e `memory` em produção), domínio de envio com SPF, DKIM e DMARC, e
      retenção das mensagens no provedor conferida (regra 13).
- [ ] `APP_URL` com a origem `https://` do site (a API recusa outra coisa em produção); o link de nova
      senha aberto por um celular real chega à tela certa.
- [ ] **HTTPS com HSTS** (regra 12: dados "criptografados em trânsito"). Os headers de segurança
      (HSTS incluído) também escritos pelo `handleFrameworkError` (`apps/api/src/app-setup.ts`): as
      respostas dos erros do roteador (`400`/`414`) não passam por nenhum hook (plano 0007).
- [ ] `CORS_ORIGINS` só com origens `https://`.
- [ ] `TRUST_PROXY` com os IPs/CIDRs do proxy real ou `loopback`/`linklocal`/`uniquelocal` (nunca número,
      `true` nem CIDR mais largo que /8 ou /7; a API recusa). **Verificado no deploy real:** um login
      errado feito pelo proxy grava a linha `login_ip` com `throttleKeyHash(segredo, "login_ip", <IP
    público de quem testou>)`, e não com a do IP do proxy.
- [ ] `THROTTLE_KEY_SECRET` com pelo menos 32 bytes aleatórios (`openssl rand -base64 32`), guardado
      como segredo do provedor, nunca no repositório.
- [ ] **Log do Postgres sem dado pessoal:** `log_error_verbosity = terse` (tira o
      `DETAIL: Key (email)=(…)`), `log_min_error_statement = panic`, `log_parameter_max_length_on_error = 0`,
      `log_parameter_max_length = 0`, `log_statement = none`; conferir `log_min_duration_statement` e
      `auto_explain` (desligados ou sem parâmetros), `log_connections`/`log_disconnections` e a retenção
      dos logs do provedor. Se o provedor gerenciado não permitir algum ajuste, retenção curta.
- [ ] `UV_THREADPOOL_SIZE` decidido medindo no servidor (padrão 4; se subir o teto do hash, definir no
      ambiente do processo, no script `start` ou Dockerfile, e não no código).
- [ ] Termos e política de privacidade publicados (plano **0032**) e `CURRENT_TERMS_VERSION` diferente
      de `"draft"` (a API se recusa a subir em produção sem isso).
- [ ] `NODE_ENV=production` no ambiente do processo, conferido no deploy real. Sem ele a API não exige
      `THROTTLE_KEY_SECRET` (gera um segredo aleatório por processo, e os contadores recomeçam a cada
      boot), não recusa os termos `"draft"` e trata o ambiente como dev (o Pix simulado só sobe com
      `NODE_ENV` explícito de dev/teste e banco local, plano 0020).
- [ ] **Papel do banco da API separado do dono das migrations** (plano 0019, Em aberto 11): `REVOKE`
      de escrita direta nas tabelas de dinheiro (`shipper_credit_balances`) e funções de lançamento
      `SECURITY DEFINER`; as travas do banco não valem para o dono das tabelas.
- [ ] Consulta jurídica e contábil (item 5 de "Decisões para o usuário"). Inclui as bases legais e os
      prazos do inventário da exclusão de conta (`docs/STACK.md`, "Exclusão de conta").
- [ ] **CSP e `Referrer-Policy` do site** (headers do servidor estático; o token da sessão fica no
      `localStorage`, plano 0009, Em aberto 3, `[A CONFIRMAR]`): `Content-Security-Policy: default-src
    'self'; script-src 'self'; connect-src 'self' <API_ORIGIN>; img-src 'self' data:; style-src 'self'
    'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`
      (`'unsafe-inline'` em estilos porque o `react-native-web` injeta `<style>`) e `Referrer-Policy:
    no-referrer`, validados com `npx expo export -p web` (plano 0014, Testes manuais 4). Nenhum script de terceiros no
      site; o primeiro que entrar reabre a decisão do cookie `HttpOnly`.
- [ ] `SUPPORT_EMAIL` com uma caixa **monitorada** (a API não sobe em produção sem ele): é o endereço
      que o aviso de exclusão de conta dá a quem não pediu a exclusão (plano 0008).
- [ ] **Backups:** prazo de retenção definido e **roteiro de restauração** escrito e testado: antes de
      abrir a API ao público, reaplica as exclusões de conta posteriores ao ponto restaurado (linhas
      `account deleted <uuid>` do log → apagar `email_tokens` e `sessions` e chamar
      `AccountDeletionService.anonymize`). A retenção dos logs da API é **pelo menos** a dos backups.
