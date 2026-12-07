# Publicação — checklist do dono

O que só você pode fazer: contas, decisões, contratos e lojas. Nada aqui foi feito. A lista técnica
completa do deploy continua em `docs/MVP.md`, "Pré-requisitos do primeiro deploy"; confira item a item.

## 1. Decisões em aberto

- [ ] Provedor de Pix, de entrada e de saque (taxas, webhook, conferência do CPF do titular).
- [ ] Biblioteca de rastreio: testar `expo-location` + `expo-task-manager` em aparelho real (Android e
      iOS, tela bloqueada, sem internet, economia de bateria).
- [ ] Itens `[A CONFIRMAR]` das regras (seção 15) e de `packages/shared/src/rules.ts`. O código usa hoje
      saque mínimo de R$ 7 (a proposta do MVP dizia R$ 14), carência de 24 h (a proposta dizia 7 dias),
      bloqueio de 24 h após troca de chave ou senha e 96 h para entrega não comprovada.
- [ ] Telas do embarcador no Expo web em vez de Next.js.
- [ ] Provedor de busca de endereço (custo, qualidade no Brasil, permissão de guardar coordenadas).
- [ ] Provedor de e-mail, armazenamento privado das fotos de canhoto e hospedagem.
- [ ] Uso dos mapas do OpenStreetMap em produção (política de uso dos tiles) ou outro provedor.

## 2. Jurídico e contábil (antes de receber dinheiro real)

- [ ] Consulta sobre os riscos da seção 14 (arrependimento, guarda de saldo de terceiros, impostos).
- [ ] Bases legais e prazos do inventário em `docs/STACK.md`, "Exclusão de conta".
- [ ] Revisar o texto de `apps/mobile/src/features/legal/terms-content.ts` e preencher todos os
      `[A CONFIRMAR]` (empresa, contato, encarregado de dados, prazos, provedores).
- [ ] Prazo de apagamento do que hoje não é apagado: cargas, canhotos, carteira, saques, aceite dos
      termos e resumo de rota (pede um plano de implementação).
- [ ] Revisar o texto de consentimento do rastreio (`tracking-panel.tsx`).
- [ ] Diferenças entre as regras e o código, para implementar ou tirar das regras: início automático na
      coleta (6.1), sinal de vida parado (6.2), desconto de queda do servidor (7), prêmio quando o
      embarcador encerra com menos de 10 min (6.4), aparelho e versão do app (13).

## 3. Deploy

- [ ] Todos os itens de "Pré-requisitos do primeiro deploy" (`docs/MVP.md`): provedores reais de Pix,
      endereço e e-mail; HTTPS com HSTS; variáveis e segredos; log do Postgres sem dado pessoal; papel
      do banco separado; CSP do site; `SUPPORT_EMAIL`; backups com restauração testada.
- [ ] Armazenamento real das fotos (hoje só a pasta local, recusada em produção).
- [ ] Publicar os termos e trocar `CURRENT_TERMS_VERSION` (a API não sobe em produção com `"draft"`).
- [ ] Publicar a política de privacidade numa URL `https://` pública (as lojas pedem o link).

## 4. Contas e EAS

- [ ] Conta Expo, Apple Developer Program e Google Play Console (em nome da empresa).
- [ ] Confirmar o identificador `com.rastreiofacil.app` (não muda depois de publicado).
- [ ] Em `apps/mobile`, rodar `eas init` (cria o id do projeto) e revisar a mudança na configuração.
- [ ] Definir `EXPO_PUBLIC_API_URL` nos ambientes `development`, `preview` e `production` do EAS.
- [ ] Gerar um build `preview` e testar em aparelhos reais antes do `production`.
- [ ] "Salvar senha": Associated Domains (iOS) e asset links (Android), com o domínio definido
      `[A CONFIRMAR na doc]`.

## 5. Lojas

- [ ] Nome, descrição, ícone, capturas de tela, classificação etária e e-mail de suporte.
- [ ] Formulários de privacidade (App Privacy da Apple e Segurança dos dados do Google), iguais ao texto
      publicado.
- [ ] Justificativa da localização em segundo plano (o Google Play pede declaração e vídeo).
- [ ] Conta de teste para a revisão, com uma carga que o revisor consiga rastrear.
- [ ] Link para exclusão de conta pela web (exigido pelo Google Play).
- [ ] Respostas sobre criptografia (export compliance) no App Store Connect.
- [ ] Conferir as regras atuais de cada loja antes de enviar `[A CONFIRMAR na doc]`.
