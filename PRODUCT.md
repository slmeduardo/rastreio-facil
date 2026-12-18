# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

O mesmo código Expo gera o app nativo do motorista (iOS e Android) e o site do embarcador (navegador
do celular e desktop, só com as telas que existem na web).

## Users

- **Embarcador (principal na web):** empresa de porte médio com alguém de logística que acompanha
  várias cargas por semana, quase sempre no computador do escritório, às vezes pelo celular. Precisa
  saber onde cada carga está sem ligar para ninguém e ter a prova da entrega.
- **Motorista (app):** autônomo contratado por carga. Usa o app na estrada, com sinal ruim, ao sol,
  com uma mão livre e pressa. Precisa entrar na carga com um código, deixar o rastreio trabalhar
  sozinho e mandar a foto do canhoto para receber.
- **Suporte (painel, ainda não existe):** equipe da plataforma; REGRAS 12.

## Product Purpose

Rastrear uma carga do início ao fim sem contrato, sem rastreador instalado e sem burocracia
(REGRAS 1 e 2). O embarcador paga R$ 15 por carga via Pix; o motorista recebe
R$ 7 quando a carga chega, com o canhoto ou a confirmação do embarcador (REGRAS 4 e 8). Sucesso: o embarcador para de perguntar
"onde você está?" e recebe a entrega comprovada no mesmo dia.

## Positioning

O rastreio vem do celular do próprio motorista, pago por carga, e o motorista é pago para ser
rastreado. Isso substitui três coisas: ligar ou mandar mensagem perguntando a posição, a localização
em tempo real do WhatsApp (que falha e expira) e o rastreador fixo de caminhão (caro, com contrato,
só em frota própria).

## Operating Context

- Embarcador: escritório, várias cargas ativas ao mesmo tempo, envia o código ao motorista pelo
  WhatsApp, compartilha o andamento com o cliente dele (_inferido_).
- Motorista: estrada, pernoite em posto, longos trechos sem internet; o app grava offline e envia
  depois (REGRAS 6.2). Celular comum, nem sempre novo (_inferido_).

## Capabilities and Constraints

- Um produto só: o rastreio de R$ 15. Fluxo: criar (coleta e entrega) → Pix → código de 12
  caracteres → motorista vincula → rastreio liga sozinho a 500 m da coleta → canhoto a até 2 km do
  destino (REGRAS 5 e 6).
- O vínculo é pelo código que o embarcador envia; o app não procura motorista (REGRAS 1 e 5.3).
- Embarcador vê só o primeiro nome do motorista e só a localização daquela carga, durante o rastreio
  (REGRAS 6.3).
- Pix, busca de endereço, e-mail e armazenamento do canhoto ainda são simulados.
- Mapa: MapLibre no app e no site.
- Padrão de interação decidido: mapa em tela cheia com painel inferior, como nos apps de corrida.
- Termos: carga, frete, embarcador, motorista, coleta, entrega, código, canhoto, rastreio, cobertura,
  crédito, prêmio.

## Brand Commitments

- Nome: Rastreio Fácil. Sem logotipo, paleta ou fonte definidos ainda.
- Tom de voz: profissional e sóbrio, claro, sem juridiquês. Ex.: "Envie a foto do canhoto para
  concluir a entrega."
- Não pode parecer cópia de app de corrida: o padrão de interação fica, a identidade é própria.
- Nunca neumorfismo nem cartões com sombra dura deslocada.

## Evidence on Hand

- Regras completas em [business-rules.md](docs/product/business-rules.md) (as citações "REGRAS n" são as seções
  dele); escopo em [mvp.md](docs/product/mvp.md).
- Nenhum cliente, depoimento, métrica ou logotipo real ainda. Não inventar.

## Product Principles

1. **Simples para começar:** só nome, e-mail e senha, nada de CNPJ ou contrato.
2. **Transparência antes de agir:** valor, taxas e o que se ganha ou perde aparecem antes do toque.
3. **O dinheiro de cada carga tem um destino só,** e a interface sempre mostra qual.
4. **Calma, não alarme:** sem sinal é normal na estrada e nunca é tratado como falha.
5. **Privacidade do motorista:** rastreia só durante a carga, e ele sabe o que é coletado.

## Accessibility & Inclusion

WCAG 2.2 AA; alvos de toque de 44 pt (iOS) e 48 dp (Android); texto que acompanha o tamanho
escolhido no celular; legível ao sol (_inferido_ do contexto do motorista).
