# Changelog

O que mudou, uma entrada por parte entregue, da mais nova para a mais antiga. Formato baseado no
[Keep a Changelog](https://keepachangelog.com/pt-BR/). Ainda não há versão publicada.

## Parte 28 — Ações de dinheiro no painel, com dois aprovadores (2026-12-29)

O dono delegou estas regras com o mesmo critério da parte 27: o caminho com menos chance de processo.

### Adicionado

- Página "Pedidos de dinheiro" no painel ([0043](docs/decisions/0043-support-admin-approval.md), agora aceita): o
  suporte resolve pelo painel, sem mexer no banco nem no provedor, cinco casos de dinheiro: decidir um prêmio em
  análise (liberar ou reter, com mensagem ao motorista), devolver um Pix atrasado ou repetido, devolver por Pix o
  crédito de uma carga cancelada, pagar até R$ 100 do fundo de reserva e corrigir uma entrega que o motorista provou
  por outro meio (até 90 dias).
- Nenhuma ação sai com uma pessoa só: outro superadmin aprova; com um único superadmin, quem pediu executa depois de
  24 h. Pedido sem decisão vence em 7 dias. O banco confere quem aprova, confere o caso de novo na hora de executar e
  escreve o efeito no dinheiro; cada passo fica no registro do painel.
- E-mails "Prêmio liberado" e "Prêmio retido" (com o motivo escrito pelo suporte e "Se discordar, responda este
  e-mail."), enviados mesmo com os avisos desligados.
- O motorista vê na carteira "Crédito do fundo de reserva", "Prêmio retido pelo suporte" e "Entrega confirmada pelo
  suporte"; o embarcador vê "Devolvido por Pix" e "Crédito do fundo de reserva" no crédito.

### Segurança

- Sem resposta do provedor, a devolução não é marcada como falha (pode ter saído): nada é gravado e a nova tentativa
  é idempotente. A devolução de crédito nunca passa do que o Pix da carga pagou, e a correção de entrega é recusada
  quando o Pix da carga voltou.

## Parte 27 — Regras de dinheiro com menos risco de processo (2026-12-29)

O dono delegou as regras de dinheiro pedindo o caminho com menos chance de processo.

### Mudado

- O saque não tem mais taxa para o motorista: a plataforma paga o Pix de saque e a tela mostra "Sem taxa".
- Excluir a conta não faz mais o motorista perder o saldo ([0058](docs/decisions/0058-account-closing-payout.md),
  substitui a 0042): com dinheiro na carteira, a exclusão pede o saque de tudo antes ("Sacar tudo"), mesmo abaixo de
  R$ 7; com saldo a receber, mostra a partir de quando dá para sacar e excluir.
- Um Pix devolvido pelo banco antes de um motorista usar o código cancela a carga sem crédito, em vez de deixá-la
  presa: "Cancelada: o Pix foi devolvido pelo banco."
- O fundo de reserva ganhou teto de R$ 2.000 ([0038](docs/decisions/0038-reserve-fund.md), agora aceita).
- Termos: retenção de 7 dias, saque sem taxa, prêmio em análise e exclusão com saque, escritos com todas as letras.

### Adicionado

- Prêmio em análise ([0059](docs/decisions/0059-reward-review.md)): GPS falso no rastreio ou Pix devolvido depois
  do vínculo seguram só o prêmio daquela carga, enquanto ele ainda não foi liberado, por até 7 dias. O motorista
  recebe o e-mail "Prêmio em análise", vê "Em análise até dd/mm" na carteira e o prêmio libera sozinho se ninguém
  decidir.

## Parte 26 — Jornadas completas e a conta dos R$ 15 (2026-12-20)

### Adicionado

- Testes que atravessam a API de ponta a ponta para cada resultado da seção 8 (concluída pelo canhoto ou pelo
  embarcador, cancelada, código expirado, motorista liberado, não comprovada, interrompida, Pix vencido ou atrasado),
  conferindo para onde vão os R$ 15 e que um resultado não muda depois de decidido. Nenhuma divergência achada.

## Parte 25 — Pix da carga no painel (2026-12-20)

O painel do suporte não mostrava nada do Pix: um pagamento atrasado, repetido ou devolvido só aparecia no banco.

### Adicionado

- Seção "Pix" no detalhe da carga do painel, só de leitura: a cobrança (status, provedor, id no provedor, valores,
  vencimento), cada pagamento com o destino ("Aplicado à carga", "Chegou depois do prazo", "Pagamento repetido",
  "Valor diferente da cobrança") e cada devolução (MED ou devolução, aviso do provedor ou suporte).
- "Recebido a mais sem devolução" e o aviso "Pix devolvido pelo banco". Quando há MED e pagamento extra numa cobrança
  já aplicada, o painel avisa para conferir no provedor qual pagamento voltou antes de devolver.

## Parte 24 — Regras de negócio que o código não seguia (2026-12-20)

O que a conferência de `business-rules.md` com o código de 2026-12-20 achou e que não dependia do dono.

### Corrigido

- A cobertura ao vivo conta todos os pontos da carga (antes, só os 5.000 mais novos: uma viagem perfeita de mais de
  14 h aparecia com a cobertura caindo) e para no fim do prazo de 96 h.
- Passadas as 96 h, o celular para de coletar posições (mantendo o envio do canhoto e dos pontos que estão na fila),
  "Fotografar canhoto" some, e motorista e embarcador veem até quando sai o resultado. "Encerrar carga" some na web.
- Carga paga com Pix devolvido pelo banco mostra "Pix devolvido" e manda falar com o suporte, sem prometer crédito nem
  oferecer cancelar ou liberar o motorista.
- O embarcador vê o primeiro nome do motorista na carga vinculada e em rastreio (ADR 0029); os textos de cadastro e
  "Minha conta" dizem o que cada lado vê de verdade.
- Consentimento e termos citam a equipe de suporte e o OpenFreeMap; a carga vinculada não diz mais que o rastreio liga
  sozinho.
- A carga vinculada se atualiza a cada 60 s na tela do motorista, o nome da carga aparece na viagem e o Pix com o
  relógio zerado diz para aguardar a confirmação em vez de "Nada foi cobrado".

## Parte 23 — Viagem sem internet e canhoto que não se perde (2026-12-19)

O que a auditoria do app e do deploy de 2026-12-19 achou e que fazia um motorista perder os R$ 7.

### Corrigido

- Reabrir o app sem internet no meio da viagem mostra a viagem e o botão do canhoto, religa o rastreio e tenta a API
  de novo a cada 30 s (antes, só "Sua carga continua", sem câmera).
- A posição do canhoto espera no máximo 20 s pelo GPS e depois usa a última posição de até 10 min; "Cancelar"
  funciona durante a espera.
- O canhoto não exige mais a localização "o tempo todo": basta "durante o uso".
- "Sair da conta" com canhoto ou pontos ainda não enviados pede confirmação.
- Canhoto recusado em segundo plano mostra o motivo até o motorista tirar outra foto.
- A API não sobe em produção sem `TRUST_PROXY`.
- Um app antigo instalado não quebra quando a API ganhar um campo novo, e o app tem uma tela "Algo deu errado".

## Parte 22 — Correções da auditoria de acesso (2026-12-19)

O que a auditoria de login, rastreio e dados pessoais de 2026-12-19 achou.

### Corrigido

- A API guarda no máximo um ponto de rastreio a cada 10 s por carga: um motorista não consegue mais encher o banco.
- Banir uma conta só bane o CPF se ele já recebeu um saque pago. Um CPF de outra pessoa cadastrado por engano ou
  má-fé pode ser liberado pelo superadmin no painel ("Liberar CPF", com motivo registrado).
- O motorista liberado da carga, ou que desistiu dela, não vê mais na exportação os dados que ela ganhou depois; o
  resultado da última carga mostra o endereço de entrega de quando ele saiu. A exportação do embarcador não traz mais
  o consentimento de rastreio do motorista.
- A busca do painel de suporte manda o e-mail no corpo do pedido, nunca na URL.

## Parte 21 — Celular com relógio errado (2026-12-19)

Um motorista com o relógio do celular errado não perde mais pontos nem o canhoto.

### Adicionado

- A API manda a hora do servidor em toda resposta (`x-server-time`), e o app mede a diferença para o relógio do
  celular.
- Com diferença de 1 minuto ou mais, o app corrige a hora dos pontos e do canhoto antes de guardar na fila; um
  ponto com hora do GPS fica como está.
- Com diferença de 2 minutos ou mais, o painel de rastreio mostra "O relógio do celular está errado. Ative data e
  hora automáticas nas configurações do celular."
- Se o motorista acerta o relógio sem internet, o app percebe o salto e para de corrigir.

## Parte 20 — Correções da auditoria de dinheiro (2026-12-19)

Três falhas achadas na auditoria de dinheiro de 2026-12-19.

### Corrigido

- Um Pix pago no prazo não vira mais "pagamento atrasado" quando o aviso do provedor chega depois do prazo: antes
  de expirar a cobrança, a rotina pergunta ao provedor. Pago no prazo, a carga fica paga com código; pago depois,
  vai ao suporte como atrasado na hora. Provedor fora do ar segura a cobrança por até 24 h e depois avisa o
  suporte.
- Um Pix devolvido (MED ou estorno) antes do vínculo não deixa mais o motorista pegar a carga: a prévia e o
  vínculo respondem "código inválido" e o código é revogado. O aviso de devolução também revoga o código. Devolver só um pagamento
  duplicado não conta como Pix devolvido.
- A prévia do código mostra o nome da carga.

## Parte 19 — Página pública para excluir a conta (2026-12-19)

Quem tem conta acha na web, sem instalar o app, como excluir a conta (link exigido pelo Google Play).

### Adicionado

- `/account-deletion`, aberta com ou sem login: passos no app e no site, o que é apagado e o que fica (o mesmo
  texto dos termos) e o botão "Entrar e excluir a conta", que depois do login abre "Excluir conta" com o início
  por baixo.
- O login aceita `?next=delete-account` de uma lista fechada; qualquer outro valor é ignorado.
- Os termos têm o link "Como excluir sua conta".

### Corrigido

- No site, os botões que só navegam ("Nova carga", "Ver cargas", "Ir para a carteira") apareciam como texto
  simples; voltaram a ter cara de botão.

## Parte 18 — Restaurar backup sem trazer contas excluídas (2026-12-19)

Restaurar um backup do banco não traz de volta quem excluiu a conta depois dele.

### Adicionado

- Comando `pnpm --filter @rastreio/api deletions:replay [--dry-run]` (na imagem,
  `node dist/admin/replay-deletions.js`): lê o log da API pela entrada padrão e exclui de novo cada conta de
  `[AccountDeletionService] account deleted <uuid>`, do mesmo jeito que a exclusão normal, sem mandar e-mail.
- Saída só com uuid, resultado e centavos de saldo perdidos; banco de destino e total de ids no começo; log sem
  nenhuma exclusão para com código 2. Rodar de novo não muda nada.
- Roteiro de restauração em `docs/architecture/deploy.md`: parar o tráfego, restaurar, papel e migrations,
  conciliar o Pix, ensaio, replay e só então voltar ao ar.

### Mudado

- A exclusão de conta e a reaplicação usam o mesmo passo de apagar, para nunca divergirem.

## Parte 17 — Aparelho e versão do app (2026-12-19)

O suporte vê em qual aparelho e versão cada conta entra, e o aparelho de uma conta banida não volta.

### Adicionado

- O app manda um id de instalação aleatório, a plataforma e as versões do app e do sistema; a API guarda até 10
  aparelhos por conta, por 90 dias.
- "Aparelhos" no painel do suporte, com "Bloqueado" e "Desbloquear aparelho" (só superadmin, com motivo registrado).
- Banir uma conta bloqueia os aparelhos dela: cadastro, login e nova senha desse aparelho recebem `403`.
- Alerta `shared_device`: 3 contas no mesmo aparelho em 30 dias, visível em todas as contas envolvidas.
- "Baixar meus dados" e os termos incluem os aparelhos.

### Mudado

- A mensagem de acesso bloqueado ficou neutra: "Este acesso está bloqueado. Se acha que é um engano, fale com o
  suporte."

## Parte 16 — Pronto para o deploy (2026-12-19)

O primeiro deploy vira seguir um roteiro: [deploy.md](docs/architecture/deploy.md).

### Adicionado

- Imagem Docker da API (337 MB), sem root e sem `.env`, e o comando de migrations de produção
  (`node dist/db/migrate.js`).
- Usuário `rastreio_app` para a API: lê e escreve, mas não desliga gatilho, não apaga o registro do painel, não cria
  tabela nem objeto temporário.
- Cabeçalhos de segurança em toda resposta, e HSTS em produção.
- Site do embarcador como arquivos estáticos (`pnpm --filter @rastreio/mobile build:web`).
- Job `image` no CI: constrói, migra, cria o usuário, sobe e confere tudo.

### Mudado

- Toda função do banco tem o `search_path` fixo (migration 0042).
- As dicas de segredo usam `openssl rand -hex 32`.

## Parte 15 — E-mail e fotos em provedores reais (2026-12-19)

A API manda e-mail e guarda a foto do canhoto num provedor de verdade; trocar de provedor é só preencher variáveis.

### Adicionado

- `MAIL_TRANSPORT=smtp`: e-mail por SMTP com TLS (porta 465 direta ou STARTTLS exigido), certificado conferido,
  limite de tempo e conexão reaproveitada. Serve para Resend, Amazon SES, Brevo e outros.
- `RECEIPT_STORAGE=s3`: fotos num armazenamento compatível com S3 (Amazon S3, Cloudflare R2, Backblaze B2, MinIO),
  privado, sem sobrescrever e sem seguir redirecionamento.

### Mudado

- A fila de e-mail da parte 08 não segura mais a subida da API e para no primeiro erro de envio.
- Um envio de foto que falha apaga o que possa ter ficado no armazenamento.

## Parte 08 — Notificações (2026-12-18)

Embarcador e motorista recebem um e-mail nos momentos que importam da carga, sem abrir o app.

### Adicionado

- Avisos por e-mail: motorista vinculado, rastreio começou, carga chegou ou terminou sem comprovação (embarcador);
  prêmio a caminho, prêmio liberado para saque, endereço corrigido, liberado da carga e carga cancelada (motorista).
- Caixa de saída gravada na mesma transação do evento: o aviso nunca se perde nem sai em dobro; 5 tentativas com
  espera crescente.
- "Avisos por e-mail" na Conta, ligado por padrão; os e-mails de segurança saem sempre.

### Mudado

- "Baixar meus dados" inclui a opção de avisos.

## Parte 12 — Painel de suporte (2026-12-18)

O suporte entende qualquer conta ou carga pelo site, num acesso separado, e cada ação fica num registro que ninguém
apaga.

### Adicionado

- Painel em `/admin`, só na web: senha e código por e-mail, sessão de 30 min parada ou 8 h, só de IPs liberados.
- Contas do painel criadas por comando no servidor (`admin:create`), papéis `superadmin` e `support`.
- Busca por e-mail ou id, conta e carga com dados mascarados; revelar, ver pontos e ver canhoto pedem motivo.
- Bloquear conta (só `superadmin`, com motivo) e mandar o link de senha; listas de alertas de fraude e de conferências
  de caixa.
- Registro de ações só de inclusão: quem, quando, IP, motivo, antes e depois.

### Mudado

- Nova variável `ADMIN_ALLOWED_IPS`, obrigatória em produção.

## Parte 09 — Dinheiro e antifraude (2026-12-18)

O dinheiro no provedor sempre cobre o que a plataforma deve; quando não cobre, os saques param (regra 11).

### Adicionado

- Fundo de reserva: R$ 0,80 por carga concluída, lançado pelo banco na conclusão, só de inclusão
  ([0038](docs/decisions/0038-reserve-fund.md), valor à espera do dono).
- Conferência diária de caixa: saldo do provedor contra créditos, prêmios das cargas ativas, carteiras, saques em
  andamento e fundo. Com falta, o suporte recebe e-mail e os saques novos recebem "Saques pausados para conferência.
  Seu saldo está seguro. Tente mais tarde."
- Bloqueio de conta: não entra, perde as sessões, não redefine a senha nem saca; o CPF dela não saca em outra conta.
- Alertas de fraude diários, sem mexer em dinheiro: GPS falso, canhoto rápido, trajeto curto, par repetido e muitas
  trocas.

### Mudado

- Nova variável `CPF_HASH_SECRET`, obrigatória em produção.

## Parte 10 — Privacidade (2026-12-18)

Cada conta baixa os próprios dados, e a foto do canhoto não fica guardada para sempre (regra 13).

### Adicionado

- "Baixar meus dados" na Conta, nos dois papéis: um arquivo JSON com a conta, os aceites, as cargas, as correções de
  endereço, o dinheiro e os pontos ainda guardados, sem senha, sessão nem dado de outra pessoa. Até 5 por hora.
- A foto do canhoto é apagada 90 dias depois do fim da carga; ficam a hora, o lugar e o tamanho. O embarcador vê
  "A foto foi apagada 90 dias depois do fim da carga, como dizem os termos."
- Os termos citam o prazo do canhoto e o caminho da exportação.

## Parte 06 — Corrigir endereços (2026-12-18)

O embarcador corrige a coleta ou a entrega até 2 vezes, antes do rastreio, e o motorista vinculado vê o que mudou.

### Adicionado

- "Corrigir endereços" no detalhe da carga paga ou vinculada, com as correções restantes, a mesma busca e "Marcar no
  mapa" da nova carga e um diálogo de confirmação.
- "Endereço corrigido" na linha do tempo e o histórico de cada correção (de e para), que só aceita inclusão.
- No app do motorista, "O embarcador corrigiu a entrega" (ou "a coleta") com de → para, só das correções feitas
  depois do vínculo dele.
- O banco recusa mudar endereço fora de paga ou vinculada, ou sem contar a correção.

## Parte 14 — Fim da carga e pagamento (2026-12-18)

Se a carga chegou, o motorista recebe ([0050](docs/decisions/0050-pay-on-arrival.md)).

### Mudado

- O canhoto aceito ou o "Encerrar carga" do embarcador concluem a carga na hora, com R$ 7 para o motorista em
  qualquer cobertura. A cobertura continua calculada e mostrada, só como informação.
- O embarcador vê "Encerrada por você" com a cobertura e "O motorista recebe R$ 7." logo depois de encerrar; o
  motorista vê "Carga concluída" assim que o app relê a carga.
- Termos de uso com os quatro destinos da regra 8 e sem porcentagem mínima.

### Removido

- O estado "Resultado em análise", a espera de até 96 h pelo celular do motorista e a rota
  `POST /driver/loads/:id/sync-complete`.
- O desfecho "cobertura baixa" para cargas novas; as antigas aparecem como "Encerrada sem prêmio (regra anterior)".

## Parte 04 — Telas do embarcador (2026-12-18)

O embarcador acompanha cada carga por um totem que muda com o estado, e acha qualquer carga pela busca.

### Adicionado

- Nome opcional da carga (por exemplo, NF 4821), que o motorista também vê.
- Lista com busca e filtros; no computador, a lista fica ao lado da carga escolhida.
- Nova carga com "Marcar no mapa" no site, distância em linha reta e o Pix com QR e contagem (`qrcode`).
- Detalhe com totem por estado, barra de etapas, linha do tempo, código em chips com WhatsApp e copiar, mapa ao
  vivo no rastreio e cancelar, liberar ou encerrar com diálogo de confirmação.
- Números ao vivo na API e na lista: quanto falta em linha reta, cobertura, sem sinal e parado.
- Página de Créditos com saldo e movimentos (`GET /credits`).

### Mudado

- O código da carga aparece em chips; o texto enviado pelo WhatsApp mantém os hífens.
- No site largo, o título da página começa onde começa o conteúdo.

## Parte 03 — Telas de conta (2026-12-18)

Entrar, criar conta, senha, e-mail, Minha conta e excluir conta no visual novo, e a conta ganha um nome.

### Adicionado

- Nome na conta: primeiro nome do motorista ou nome da empresa, pedido no cadastro e trocado em Minha conta
  ([0056](docs/decisions/0056-editable-name.md)). Aparece no Início e some quando a conta é excluída.
- Aviso "Muitas tentativas" no login, com o tempo de espera contando.
- Excluir conta mostra o saldo ou crédito que se perde e, com carga em andamento, leva às cargas.

### Mudado

- Senha nova com pelo menos 10 caracteres ([0055](docs/decisions/0055-password-minimum-ten.md)).
- "Esqueci a senha" confirma com o e-mail mascarado; confirmar e-mail não mostra mais de qual conta é o link.
- Termos de uso dizem que o nome é guardado e apagado na exclusão.

## Parte 05 — Telas do motorista (2026-12-18)

O motorista vê a carga antes de pegar, viaja com o mapa em tela cheia e sabe sempre como a carga terminou.

### Adicionado

- Início novo: campo do código em grupos de 4, "Ver carga" com prévia (coleta, entrega, distância, R$ 7) antes de
  "Pegar esta carga".
- Mapa MapLibre no celular com blocos do OpenFreeMap ([0057](docs/decisions/0057-maplibre-native-openfreemap.md));
  na web e sem rede, a rota desenhada.
- Consentimento do rastreio em passos e viagem em tela cheia, com km até a entrega, hora da posição e pontos
  guardados; as abas somem durante a viagem.
- Interromper a viagem ([0053](docs/decisions/0053-driver-interrupts-trip.md)): termina na hora, sem prêmio.
- Câmera do canhoto em tela cheia, com tela própria para longe, sem câmera, foto recusada e foto na fila.
- Resultado da última carga para todos os desfechos, com o valor e quando libera.
- "Rastreio desligado neste celular" quando a carga está em viagem e o aparelho não rastreia.

### Mudado

- Saque mínimo de R$ 14 para R$ 7 ([0049](docs/decisions/0049-withdrawal-minimum-seven.md)), com Saque − taxa =
  Você recebe antes de confirmar.
- Os campos de CPF e chave Pix não recebem mais o e-mail da conta pelo preenchimento do navegador.

## Parte 02 — Navegação e casca (2026-12-18)

O app e o site ganham lugares fixos: abas, menu e um voltar previsível.

### Adicionado

- Cabeçalho grafite com faixa âmbar em todas as telas, com os ícones do protótipo (`react-native-svg`).
- Abas próprias ([0054](docs/decisions/0054-own-tab-bar.md)): motorista com Início, Carteira e Conta; embarcador
  com Início, Cargas e Conta no celular.
- No site a partir de 640 px, menu do embarcador no topo: Cargas, Histórico, Nova carga e Conta.
- Tela de Histórico; Cargas ativas sem as encerradas e as de Pix vencido.

### Mudado

- "Sair" virou "Sair da conta" e foi para a aba Conta; a tela inicial perdeu os links soltos.
- "Excluir conta" aberta por link volta à Conta; o endereço do outro papel leva ao início.

## Parte 00 — Fundação do trabalho (2026-12-17)

Repositório reorganizado para contar uma história só. Nada muda para quem usa o produto.

### Adicionado

- `README.md`, `CLAUDE.md` e um índice da documentação por pergunta.
- 44 registros de decisão, 9 deles esperando o dono.
- ESLint com regras de tipos e fronteiras entre pastas, knip e hooks de commit.
- `pnpm docs:check`: links, specs, decisões e critérios de aceite, também na CI.
- Template de PR, agentes e a skill `/parte`.

### Mudado

- `STACK.md` virou oito documentos em `docs/architecture/`; `MVP.md`, `BACKLOG.md` e o roadmap viraram um
  `ROADMAP.md` só.
- Os 37 planos antigos foram para `docs/archive/`.

### Removido

- As skills `feature-cycle` e `ui-ux-cycle` e os quatro agentes antigos.

## MVP em desenvolvimento (2026-12-04 a 2026-12-16)

Feito antes das partes, nos [planos 0001 a 0035](docs/archive/README.md). Pix, endereço, e-mail e fotos são
simulados.

### Adicionado

- **Contas:** cadastro com aceite dos termos, login, sessões revogáveis, nova senha e confirmação por e-mail,
  limite de tentativas, sincronização entre abas e exclusão de conta.
- **Carga e Pix:** busca de endereço, preço com taxa, cobrança Pix com 30 min de validade, webhook assinado e
  crédito do embarcador.
- **Código e vínculo:** código de 12 caracteres, uma carga ativa por motorista e cancelamento com crédito.
- **Rastreio:** consentimento, GPS em segundo plano, fila offline e mapa do embarcador.
- **Encerramento:** foto do canhoto, cobertura, desfecho único e espera pela sincronização do celular.
- **Carteira:** prêmio, chave Pix e saque simulado.
- **Rotinas:** expiração do Pix e do código, entrega não comprovada e expurgo de pontos e registros.
- **Troca de motorista:** o embarcador libera ou o motorista desiste, uma vez por carga.
- Rascunho dos termos e da política de privacidade.

### Mudado

- Saque mínimo de R$ 14 e carência de 7 dias (antes, R$ 7 e 24 h).
- Telas do embarcador mais claras e acessíveis, com o canhoto visível.

## Base do monorepo (2026-11-25)

### Adicionado

- App Expo, API NestJS, regras compartilhadas e ferramentas do monorepo.
