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

| Plano | Bloco                                                                                | Depende de                                 |
| ----- | ------------------------------------------------------------------------------------ | ------------------------------------------ |
| 0001  | Schema do banco                                                                      | —                                          |
| 0002  | CI (checks, migrations e `test:db` no GitHub Actions)                                | 0001                                       |
| 0003  | Contas (API): cadastro com aceite dos termos, login, sessões, logout                 | 0001                                       |
| 0004  | Contas (API): limite de tentativas, recuperação de senha, verificação de e-mail      | 0003                                       |
| 0005  | Contas (API): excluir conta (anonimizar ou apagar dados pessoais)                    | 0004                                       |
| 0006  | Contas (app): telas de cadastro, login, esqueci a senha, minha conta e excluir conta | 0005                                       |
| 0007  | Criar carga e pagar por Pix (inclui a escolha do provedor)                           | 0006                                       |
| 0008  | Código, vínculo e cancelamento (com crédito)                                         | 0007                                       |
| 0009  | Rastreio no app: consentimento, início, segundo plano, fila offline                  | 0008 e a escolha da biblioteca de rastreio |
| 0010  | Recebimento dos pontos na API e mapa do embarcador                                   | 0009                                       |
| 0011  | Canhoto e "Encerrar carga"                                                           | 0010                                       |
| 0012  | Fechamento: cobertura e desfecho                                                     | 0011                                       |
| 0013  | Carteira e saque                                                                     | 0012                                       |
| 0014  | Rotinas de expiração e expurgo                                                       | 0008, 0012                                 |
| 0015  | Termos, privacidade e envio às lojas (EAS)                                           | todos                                      |

O bloco 1 (Contas) foi dividido em 0003–0006 no plano 0003 (ver "Divisão" lá). Os planos 0001 e 0002,
já commitados, citam a numeração antiga (0004 = Pix, 0012 = lojas etc.); vale a tabela acima.

## Decisões para o usuário

Antes de começar o 0007, precisamos destas respostas (padrão proposto entre parênteses):

1. **Provedor de Pix** (decidir no 0007, comparando taxa de entrada, de saque e webhook).
2. **Biblioteca de rastreio em segundo plano** (decidir no 0009; `expo-location` + `expo-task-manager`
   até que um teste em aparelho real mostre que não basta).
3. **Itens [A CONFIRMAR] da seção 15** (usar os padrões propostos lá: mínimo de saque R$ 14,
   carência de 7 dias, 96 h para entrega não comprovada, CPF no primeiro saque).
4. **Telas do embarcador no Expo web** em vez de Next.js (sim).
5. **Consulta jurídica e contábil** dos riscos 1, 3 e 4 da seção 14 antes de receber dinheiro real
   (sim, antes do 0007 ir para produção).

## Pré-requisitos do primeiro deploy

Nenhum deploy público antes de todos os itens abaixo. O plano do deploy confere item a item.

- [ ] Plano **0004** entregue: limite de tentativas de login e de cadastro (regra 11) e teto de
      concorrência do hash de senha (semáforo com `503`).
- [ ] **HTTPS com HSTS** (regra 12: dados "criptografados em trânsito").
- [ ] `CORS_ORIGINS` só com origens `https://`.
- [ ] `trustProxy` configurado para o proxy real (o IP do limite por IP é o do cliente, não o do proxy).
- [ ] Termos e política de privacidade publicados (plano **0015**) e `CURRENT_TERMS_VERSION` diferente
      de `"draft"` (a API se recusa a subir em produção sem isso).
- [ ] `NODE_ENV=production`.
- [ ] Consulta jurídica e contábil (item 5 de "Decisões para o usuário").
