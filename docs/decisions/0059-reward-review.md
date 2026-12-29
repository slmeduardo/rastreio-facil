# 0059 — Prêmio em análise com prazo e liberação automática

- **Status:** aceita
- **Data:** 2026-12-29
- **Origem:** [parte 27](../roadmap/parts/27-money-rules.md); o dono delegou as regras de dinheiro em 2026-12-29

## Contexto

Dois casos pedem segurar o prêmio do motorista: GPS falso no rastreio (alerta `mocked_location` da parte 09) e
Pix do embarcador devolvido pelo banco (MED) depois do vínculo. Segurar sem prazo nem aviso pune quem entregou de
verdade e gera processo; não segurar nunca deixa a fraude sair de graça.

## Opções

1. **Segurar só aquele prêmio, por até 7 dias, com aviso e liberação automática.** Dá tempo ao suporte e
   protege o motorista se ninguém decidir.
2. **Segurar até o suporte decidir, sem prazo.** Dinheiro preso indefinidamente.
3. **Não segurar.** O alerta só avisa, como antes.

## Decisão

Uma análise (`reward_holds`) nasce no banco, na mesma transação do alerta de GPS falso ou da MED, e o prêmio
daquela carga só fica disponível 7 dias (`RULES.REWARD_REVIEW_HOURS`) depois da análise mais recente, ou na data
normal, o que vier depois. O motorista recebe o e-mail "Prêmio em análise" mesmo com os avisos desligados e vê
"Em análise até dd/mm" na carteira. Os outros alertas só avisam. Decidir antes do prazo (liberar ou reter) é da
parte 28, com dois aprovadores.

## Consequências

- A análise só nasce enquanto a carga não tem prêmio ou o prêmio ainda está na carência; um prêmio já liberado
  não é segurado, para não travar o resto da carteira.
- O saldo disponível tem uma só definição, `driver_available_cents()` no banco, usada pela trava do saque e pela
  API.
- MED depois que o prêmio foi sacado não volta dinheiro: a análise fica registrada e a perda é da plataforma.
- Reabrir os 7 dias com dados reais de quanto o suporte leva para decidir.
