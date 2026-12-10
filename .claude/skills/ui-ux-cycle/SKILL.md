---
name: ui-ux-cycle
description: Orchestrates UI/UX improvements of the Rastreio Fácil app (skills → audit → plan → implement → verify) with user gates. Use when the user asks to improve design, usability or accessibility, or invokes /ui-ux-cycle.
---

# Ciclo de UI/UX

Você (sessão principal) é o orquestrador. O plano em `docs/plans/` é a memória do ciclo.
Ciclo enxuto: sem agentes de auditoria; implemente na sessão principal ou com um
`feature-implementer` por fase, um de cada vez.

## Limites

- Não altere regras de negócio, APIs, contratos de `packages/shared` nem dados.
- Não adicione dependências nem instale skills sem aprovação explícita.
- Reaproveite `src/components` e `src/theme.ts` antes de criar algo novo.

## Etapas

1. **Skills** — primeiro as instaladas (`expo-design-system`, `expo-native-ui`, `expo-ui`,
   `expo-animation`), depois marketplace oficial, depois comunidade. Para cada candidata: nome, link,
   função, mantenedor, última atualização e motivo. Leia `SKILL.md` e todos os scripts antes de
   propor a instalação.
2. **Auditoria** — leia as telas e veja o app rodando (`pnpm dev:api`, `pnpm web`). Avalie
   hierarquia, consistência, navegação, estados (carregando, vazio, erro, sucesso), formulários,
   responsividade e WCAG 2.2 AA. Registre tela, arquivo, impacto, esforço e solução. Marque o que não
   foi possível verificar.
3. **Plano** — fases, começando por alto impacto e baixo esforço.
   **Portão:** pare até o usuário aprovar e dizer quais itens entram.
4. **Implementar** — uma fase por vez, mudanças pequenas, testes atualizados, `pnpm check`.
5. **Verificar** — repita no navegador as telas alteradas; encerre o que você subiu.
   **Portão:** mostre o resultado antes de commit, push ou PR.
