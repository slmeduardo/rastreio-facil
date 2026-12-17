# Rastreio Fácil — Regras de negócio (versão simplificada)

> Todas as regras do negócio, de ponta a ponta, em linguagem simples e sem detalhes técnicos.
> Valores entre parênteses são os padrões atuais e podem ser ajustados.
> Itens marcados **[A CONFIRMAR]** ainda não foram decididos; o padrão proposto está escrito ao lado.
> Última revisão: 2026-11-18.

---

## 1. O que é

Um jeito simples de rastrear cargas, sem burocracia.

| Quem | Como usa | Cadastro |
|---|---|---|
| **Embarcador** (quem manda a carga) | Site gratuito | só e-mail e senha |
| **Motorista** (quem transporta) | App gratuito de celular | só e-mail e senha |
| **Suporte** (equipe da plataforma) | Painel SUPERADMIN | criado pela plataforma, com autenticação forte |

Embarcador e motorista **não ficam vinculados**. O vínculo existe só dentro de cada carga, por meio de um **código**.

---

## 2. Princípios que valem para tudo

1. **Simplicidade:** nada de CNPJ, aprovação ou contrato para começar.
2. **Cada carga tem R$ 15 e somente R$ 15.** Esse dinheiro termina em **um único destino**.
3. **Nunca se gera dinheiro.** Motorista e embarcador **nunca** recebem ambos na mesma carga.
4. **A plataforma não paga taxa nem prêmio do próprio caixa.** As taxas de pagamento são repassadas a quem usa o serviço.
5. **Transparência:** o usuário vê o valor total, as taxas e o que pode ganhar ou perder **antes** de agir.
6. **Privacidade:** a localização só é coletada durante a carga e só o embarcador daquela carga a vê.

---

## 3. Contas

- Cadastro **só com e-mail e senha**. Uma conta tem **um papel** (embarcador **ou** motorista). Quem quiser os dois usa dois e-mails.
- Recuperação de senha por e-mail.
- **Verificação de e-mail:** o login é livre; a verificação só é exigida para **sacar dinheiro**.
- **CPF:** pedido **só no primeiro saque**, junto com a chave Pix. **Um CPF por conta** (impede várias contas para a mesma pessoa). **[A CONFIRMAR]**
- **Excluir conta:** permitido no próprio app/site. Dados pessoais são apagados ou anonimizados; registros financeiros obrigatórios são mantidos. O que fazer com saldo disponível ao excluir: **[A CONFIRMAR]** (padrão: sacar antes ou aceitar a perda, conforme os termos).
- **Banimento:** a equipe pode banir uma conta, um aparelho ou um CPF, com motivo registrado.

---

## 4. Dinheiro

### 4.1 Valores

| Item | Valor |
|---|---|
| Preço da carga | **R$ 15,00** |
| Prêmio do motorista | **R$ 7,00** (sai dos R$ 15) |
| Fica com a plataforma | **R$ 8,00** (quando a carga é concluída com qualidade) |
| Taxa do Pix de entrada | paga pelo **embarcador**, somada no pagamento, **não reembolsável** |
| Taxa do Pix de saque | paga pelo **motorista**, descontada do que ele saca |

As taxas são repassadas **ao custo**, sem lucro em cima, e informadas **antes** de o usuário confirmar.

### 4.2 Como o embarcador paga
- Pagamento por **Pix** (QR code ou "copia e cola"), válido por **30 minutos**. Se não pagar, a carga expira sem nenhuma cobrança.
- Pode pagar com **crédito** que já tenha. Se o crédito não cobrir tudo, completa com Pix; a taxa incide **só sobre a parte paga em Pix**.
- Pagamento que chega **depois** de o Pix expirar, ou pagamento em duplicidade: vira **crédito** de R$ 15 (o excedente). **[A CONFIRMAR]**

### 4.3 Crédito do embarcador
- **Só nasce** de: (a) cancelamento pelo embarcador, (b) código que expirou sem ser usado.
- Vale **exatamente R$ 15** por carga (a taxa de pagamento não volta).
- **Não expira.** **Não pode ser sacado.** Só serve para pagar outras cargas.
- **Nunca** é gerado por falha de rastreio ou de qualidade.

### 4.4 Prêmio do motorista
- O R$ 7 **pertence à carga**, não ao motorista.
- **Colar o código não gera dinheiro.** O app mostra apenas: "R$ 7 **se você concluir** esta carga".
- O prêmio só é pago quando a carga é **concluída com qualidade** (regras 9 e 10) e **só ao motorista que concluiu**.
- Depois de pago, o valor fica **disponível para saque** após um período de segurança de **7 dias** a partir da conclusão, para cobrir contestações de Pix.

### 4.5 Saque do motorista
- Por **Pix**, para a chave informada (o CPF da chave deve ser do dono da conta).
- Exige **e-mail verificado** e **CPF** (regra 3).
- **Valor mínimo de saque:** **R$ 14**.
- A tela mostra: *Saque − taxa do Pix = Você recebe*, antes de confirmar.
- Se o envio falhar, o valor **volta integral** para o saldo.
- O motorista vê na carteira: **Disponível**, **A receber se concluir** (promessa, não saldo) e histórico.

---

## 5. A carga, do começo ao fim

### 5.1 Criação (embarcador)
1. Informa o **ponto de coleta** e o **ponto de entrega** (busca de endereço ou marcando no mapa).
2. Vê o preço: R$ 15 + taxa do Pix.
3. Paga. Só depois do pagamento confirmado a carga fica **paga** e o **código** é liberado.

### 5.2 O código
- 12 caracteres, fácil de ler e de digitar (sem letras e números que se confundem), **não diferencia maiúsculas de minúsculas**.
- **Uso único.** Só existe **depois do pagamento confirmado**.
- O embarcador copia ou envia pelo WhatsApp para o motorista que vai transportar.
- Se ninguém usar em **30 dias**, o código expira e os R$ 15 viram **crédito** ao embarcador.
- Muitos códigos errados seguidos bloqueiam a conta do motorista temporariamente.

### 5.3 Vincular (motorista cola o código)
- **O primeiro motorista a colar vence.** Se o código vazar, o embarcador pode trocar o motorista (regra 5.6).
- O motorista só pode ter **1 carga ativa por vez**.
- O app mostra a coleta, a entrega e: "R$ 7 se você concluir esta carga". **Nenhum dinheiro é movimentado ainda.**

### 5.4 Editar endereços
- O embarcador pode **corrigir** coleta e/ou entrega **até 2 vezes**, **somente antes de o rastreio começar**.
- O motorista é **avisado** e vê o que mudou (de → para).
- Depois que o rastreio começa, os endereços **ficam travados**.

### 5.5 Cancelar (embarcador)
- **Permitido** enquanto a carga estiver **paga** ou **vinculada**, **antes de o rastreio começar**.
- Efeito: **R$ 15 de crédito** ao embarcador; o motorista (se houver) **não recebe nada**.
- **Bloqueado** a partir do início do rastreio (senão o serviço seria usado e cancelado no fim).
- Carga ainda não paga: simplesmente expira, sem cobrança.

### 5.6 Trocar de motorista
- O embarcador pode **liberar o motorista** (antes do rastreio); o motorista também pode **desistir** pelo app.
- **Só 1 troca por carga.** Tanto liberar quanto desistir **contam** como a troca.
- Na troca, a carga volta a "paga" com **código novo** (o antigo deixa de valer). O motorista anterior **não recebe nada**.
- O **motorista novo herda o mesmo R$ 7**; a plataforma não paga nada a mais.
- **Se o segundo motorista também falhar, não há segunda troca:** se desistir ou não rastrear, o embarcador pode **cancelar** (recebe R$ 15 de crédito) ou o código expira (crédito); se entregar sem qualidade, vale a regra 10.
- **Prazo máximo** de uma carga vinculada sem iniciar o rastreio (padrão: 7 dias): depois disso o motorista é desvinculado e conta como a troca. **[A CONFIRMAR]**

---

## 6. Rastreamento

### 6.1 Quando começa
- O app **arma sozinho** uma área ao redor do ponto de coleta (raio padrão **500 m**). Ao **chegar perto**, o rastreio **liga automaticamente**.
- Se o motorista **já estiver dentro** dessa área quando colar o código, liga na hora.
- Se o código chegou **depois** de ele sair da coleta, ele pode tocar em **"Iniciar rastreio agora"** de qualquer lugar.
- Até lá, o app **não usa o GPS contínuo**.

### 6.2 Durante
- O app registra a posição de tempos em tempos e **envia em lotes**.
- **Sem internet:** o celular **continua gravando** e envia tudo depois. Estar sem internet **nunca** é tratado como falha.
- **Parado / pernoite:** o app entra em modo econômico e grava um **sinal de vida a cada ~10 min** automaticamente, sem ação do motorista.
- O embarcador vê o mapa ao vivo. Se não há pontos novos, vê mensagens **calmas**, sem alarme: *"Parado desde 21:40"* ou *"Aguardando sinal do motorista; os dados serão sincronizados depois"*.

### 6.3 Limites de privacidade
- Só rastreia **entre o início do rastreio e o fim da carga**.
- O motorista dá **consentimento claro** antes: o que se coleta, quando, quem vê e por quanto tempo.
- O embarcador vê a localização **só daquela carga** e **só durante o rastreio**.
- Pontos brutos são **apagados após 90 dias** (fica um resumo da rota).

### 6.4 Quando termina: o canhoto
- **A carga só é finalizada com a foto do canhoto.** Não existe "Finalizar" sem canhoto.
- Ao chegar perto do destino, o app avisa: **"Entregou? Envie o canhoto."** O rastreio continua até o canhoto ser enviado.
- A foto precisa ser tirada **a até 2 km do destino** (impede finalizar de longe).
- Funciona **offline**: a foto fica salva e é enviada quando houver sinal. O **horário da foto** é o fim oficial da carga.
- Antes de finalizar, o app envia **todos os pontos pendentes**.
- **Embarcador pode "Encerrar carga"** como confirmação de recebimento (por exemplo, endereço impreciso ou motorista sem canhoto). Só vale **durante o rastreio**. O motorista continua sendo avaliado pela cobertura. Se o rastreio durou **menos de 10 min**, o motorista **não é prejudicado** e recebe o prêmio mesmo assim. **[A CONFIRMAR]** (padrão: manter).
- **Sem canhoto e sem confirmação do embarcador até o prazo máximo** (padrão: **96 h** de rastreio): entrega não comprovada; o motorista recebe R$ 0 e a plataforma fica com os R$ 15. **[A CONFIRMAR]**

---

## 7. Qualidade do rastreio ("cobertura")

Mede se o celular acompanhou bem a viagem. **O mínimo exigido é 70 %** do tempo.

**O motorista NÃO é punido por:**
- **Paradas e pernoites:** se o caminhão ficou no mesmo lugar (menos de 300 m), todo o intervalo conta como coberto, **por mais longo que seja**.
- **Zonas sem internet:** o que vale é a hora em que o celular **gravou** o ponto, não a hora em que chegou ao servidor.
- **Zonas sem GPS** (túnel, serra): até **30 min** em movimento sem ponto contam como cobertos.
- **Falhas do nosso sistema:** períodos em que o servidor esteve fora do ar são descontados.

**O que conta como falta de cobertura:**
- Mais de 30 min em **movimento** sem nenhum ponto (só o **excesso** acima de 30 min).
- Celular desligado, app fechado, GPS desligado ou permissão retirada enquanto o caminhão **se move**.
- Deixar o celular parado na coleta e seguir viagem: é detectado pela posição do canhoto.
- Localização simulada (aplicativo de GPS falso): **marcada** e analisada pela equipe.

O motivo da falta **não importa**: o resultado é o mesmo para todos (regra 8). O app ajuda o motorista com um aviso "Rastreamento pronto / precisa de ajuste" e orientações de bateria.

---

## 8. Como a carga termina (o destino dos R$ 15)

Cada carga termina em **exatamente um** destes resultados:

| # | Situação | Motorista | Embarcador | Plataforma |
|---|---|---|---|---|
| 1 | **Concluída com qualidade** (canhoto enviado + cobertura ≥ 70 %) | **R$ 7** | R$ 0 | R$ 8 |
| 2 | **Embarcador cancela** (antes do rastreio) | R$ 0 | **R$ 15 em crédito** | R$ 0 |
| 3 | **Código expirou sem uso** | — | **R$ 15 em crédito** | R$ 0 |
| 4 | **Qualidade insuficiente** (cobertura < 70 %, por qualquer causa) | R$ 0 | R$ 0 | R$ 15 |
| 5 | **Entrega não comprovada** (sem canhoto nem confirmação até o prazo) | R$ 0 | R$ 0 | R$ 15 **[A CONFIRMAR]** |

Valem sempre:
- **Nunca** existe resultado em que motorista **e** embarcador recebem juntos.
- **Não há reembolso parcial** por falha de rastreio. O embarcador só recebe de volta (em crédito) se **cancelar** ou o código **expirar**.
- O motorista que **desiste, é liberado ou falha** não recebe nada; o prêmio segue para o próximo motorista da carga, se a carga continuar viva.
- A decisão é tomada **uma única vez** por carga e não pode ser sobrescrita; correções só acontecem por revisão registrada do suporte, **sem nunca gerar dinheiro**.

---

## 9. Linha do tempo de uma carga normal

| Passo | O que acontece | Dinheiro |
|---|---|---|
| 1 | Embarcador cria a carga e paga o Pix (R$ 15 + taxa) | R$ 15 entram |
| 2 | Código liberado e enviado ao motorista | — |
| 3 | Motorista cola o código | Nada se movimenta |
| 4 | Motorista chega perto da coleta | Rastreio liga sozinho |
| 5 | Viagem (paradas e pernoites normais) | — |
| 6 | Motorista envia o canhoto perto do destino | Rastreio desliga |
| 7 | Plataforma confere a cobertura (≥ 70 %) | R$ 7 ao motorista, R$ 8 à plataforma |
| 8 | Após o período de segurança, o motorista saca | Pix − taxa |

---

## 10. E se...? (casos do dia a dia)

| Situação | O que acontece |
|---|---|
| Embarcador paga mas o motorista nunca cola o código | Após 30 dias o código expira → R$ 15 de crédito |
| Código vazou e outra pessoa colou | Embarcador troca o motorista (1 vez) → código novo |
| Motorista colou e desistiu | Pode desistir pelo app; conta como a troca; ele não recebe nada |
| O endereço estava errado | Edita até 2 vezes, antes do rastreio |
| Embarcador se arrependeu depois de o motorista colar | Cancela antes do rastreio → R$ 15 de crédito; motorista R$ 0 |
| Embarcador quer cancelar durante a viagem | Não pode; só "Encerrar carga" como confirmação de recebimento |
| Motorista dormiu 10 h no caminho | Normal; sem prejuízo de cobertura |
| Estrada sem internet por horas | Celular grava; envia depois; sem prejuízo |
| Celular descarregou com o caminhão andando | Esse trecho conta como falta de cobertura |
| Motorista esqueceu de enviar o canhoto | Embarcador pode encerrar a carga; senão vale a regra de entrega não comprovada |
| Motorista 2 também falhou | Sem segunda troca; cancelar (crédito) ou expirar (crédito) |
| Embarcador pagou duas vezes / pagou atrasado | Valor extra vira crédito **[A CONFIRMAR]** |
| Motorista tem R$ 7 e quer sacar | Respeita o mínimo, a carência e o CPF; a taxa do Pix é dele |
| O próprio sistema ficou fora do ar | Esse período não prejudica o motorista |

---

## 11. Antifraude e segurança do negócio

- **Período de segurança** antes do saque (cobre contestação de pagamento Pix).
- **Limite de tentativas** de código e de login.
- **Um CPF por conta** no primeiro saque; **bloqueio** por conta, aparelho e CPF.
- **Localização simulada** é detectada e sinalizada.
- A plataforma observa padrões suspeitos: muitas trocas, pares embarcador↔motorista repetidos, vários cadastros do mesmo aparelho.
- **Conferência diária de caixa:** o dinheiro retido no provedor de pagamento deve sempre cobrir os créditos de embarcadores e os R$ 7 reservados das cargas em andamento. Se não cobrir, **novos saques são bloqueados** e a equipe é avisada.

---

## 12. Suporte e painel SUPERADMIN

- **Chat de suporte** dentro do app e do site, com a carga já identificada.
- O suporte tem um **painel SUPERADMIN** com: histórico completo de contas e cargas, mapa e pontos, cálculo da cobertura explicado, canhoto, chat, **versão do app, aparelho e permissões do motorista**, dinheiro e saques, banimentos e logs.
- Acesso **forte e separado**: login próprio com senha + segundo fator, sessões curtas, só de locais autorizados.
- Pode **alterar praticamente qualquer informação**, mas:
  - **toda ação fica registrada** (quem, quando, de onde, antes e depois, motivo obrigatório) e o registro **não pode ser apagado**;
  - **ações financeiras** exigem confirmação extra e **seguem a regra dos R$ 15**: o painel **não cria dinheiro** nem faz a plataforma pagar do próprio caixa;
  - **nunca** vê ou define a senha de ninguém (só envia link de redefinição);
  - dados sensíveis aparecem **mascarados**; revelar exige motivo e fica registrado;
  - ler dados de localização também é registrado.
- **Todos os dados são criptografados** (em trânsito, em repouso e nos backups).
- **[A CONFIRMAR]** segundo administrador para aprovar ações financeiras; papel de suporte **mais restrito** (sem dinheiro e sem banir); restringir o painel por IP/VPN.

---

## 13. Privacidade (LGPD) e termos de uso

Os termos devem dizer, com clareza, **antes** do pagamento e do cadastro:
- A garantia é de **tentativa de rastreio**, não de resultado. Se a cobertura ficar abaixo de 70 %, **não há reembolso**.
- A tabela de destinos dos R$ 15 (seção 8).
- A taxa do Pix **não é reembolsável**; crédito **não expira nem é sacável**.
- O motorista **só recebe os R$ 7 se concluir com qualidade**.
- Que dados de localização, aparelho e versão do app são coletados, para quê, por quanto tempo (90 dias) e quem vê.
- Como exportar e excluir os dados.

---

## 14. Riscos reconhecidos (não são regras, são pontos de atenção)

1. **Reembolso por lei:** o direito de arrependimento (7 dias, compra online, pessoa física) pode contrariar "sem reembolso, só crédito". **Consultar advogado.**
2. **Pix contestado** depois de o motorista ser pago pode gerar prejuízo de até R$ 7 + taxas. Mitigação: período de segurança maior e fundo de reserva **[A CONFIRMAR]**.
3. **Guardar saldo de terceiros** (crédito e prêmios a pagar) pode ter implicações regulatórias. **Consultar advogado.**
4. **Impostos** (nota fiscal dos R$ 15 e tratamento dos R$ 7 pagos): **consultar contador.**
5. **Conflito de incentivo:** quando o serviço falha, a plataforma fica com R$ 15 (mais do que os R$ 8 de quando funciona). Pode gerar reclamação e questionamento jurídico; por isso a regra precisa estar clara nos termos.
6. **Valor para o motorista:** R$ 7 pode não ser suficiente para convencer motoristas profissionais a serem rastreados. Validar com motoristas reais.

---

## 15. Decisões ainda em aberto (com o padrão proposto)

Cada uma tem um registro em [decisions/](../decisions/README.md), com o que falta para fechar.

| # | Decisão | Padrão proposto | Registro |
|---|---|---|---|
| 1 | Sem canhoto e sem confirmação até o prazo | Motorista R$ 0, plataforma R$ 15 | [0036](../decisions/0036-unproven-delivery-outcome.md) |
| 2 | "Encerrar carga" pelo embarcador sem canhoto | Manter, só durante o rastreio | [0037](../decisions/0037-shipper-closes-without-receipt.md) |
| 3 | Valor mínimo de saque | R$ 14 (decidido) | [0023](../decisions/0023-withdrawal-minimum-and-hold.md) |
| 4 | Período de segurança antes do saque | 7 dias (decidido) | [0023](../decisions/0023-withdrawal-minimum-and-hold.md) |
| 5 | Fundo de reserva sobre a margem | Sim, pequeno | [0038](../decisions/0038-reserve-fund.md) |
| 6 | Prazo máximo de carga vinculada sem rastreio | 7 dias | [0039](../decisions/0039-linked-load-deadline.md) |
| 7 | CPF obrigatório, um por conta, no primeiro saque | Sim | [0040](../decisions/0040-one-cpf-per-account.md) |
| 8 | Pagamento duplicado ou atrasado | Vira crédito | [0041](../decisions/0041-late-or-duplicate-payment.md) |
| 9 | Exclusão de conta com saldo disponível | Sacar antes, ou perder conforme os termos | [0042](../decisions/0042-deleted-account-balance.md) |
| 10 | Segundo administrador, papel de suporte restrito e restrição por IP | Sim para os três | [0043](../decisions/0043-support-admin-approval.md) |
