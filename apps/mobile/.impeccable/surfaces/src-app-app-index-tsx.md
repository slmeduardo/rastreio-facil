---
version: 1
slug: "src-app-app-index-tsx"
primary_target: "src/app/(app)/index.tsx"
related_targets: ["src/app/(app)/loads/[id].tsx","src/app/(app)/loads/new.tsx"]
---

# Surface brief: cargas (embarcador e motorista)

- **Escopo:** lista de cargas do embarcador (site no desktop e no celular), detalhe da carga com mapa, criação da carga; no app do motorista, a carga em rastreio. Novo mundo visual "Luz de Posto", que substitui o visual atual.
- **Modo:** Operate.
- **Público:** embarcador médio e frequente no computador do escritório (prioridade); motorista na estrada (ver PRODUCT.md).
- **Trabalho:** ver de relance onde cada carga está e o que precisa de atenção; abrir uma carga e conferir km, previsão e cobertura.
- **Prova:** os números ao vivo de cada carga, sempre com o horário da posição.
- **Restrições:** mapa em tela cheia com painel inferior no celular; lista de cargas ativas primeiro no desktop; nada de neumorfismo ou sombra dura deslocada; não pode parecer app de corrida, ERP antigo nem informal; só tema claro no MVP; fonte estreita só para números (Archivo Narrow).
- **Decisões em aberto:** nenhuma de identidade; a ordenação da lista por "precisa de atenção" vem da parte de rastreio.

## Direction contract

- **THESIS:** O rastreio como o totem de preços do posto de estrada: os três números que importam (km restantes, previsão, cobertura), grandes, em âmbar sobre grafite e legíveis de longe. Recusa o padrão de categoria (branco, preto e um azul, como os apps de corrida).
- **OWN-WORLD:** Chrome grafite com uma faixa âmbar logo abaixo, como a testeira da cobertura do posto. Fundo de trabalho claro e frio, cartões brancos, cor chapada sem gradiente. Âmbar só sobre grafite ou como preenchimento com texto grafite. Números em fonte estreita e tabular; texto na fonte do sistema.
- **STORY:** O embarcador abre o site, vê as cargas ativas com o número principal de cada uma à direita e entende o que pede atenção. Ao abrir uma carga, o totem confirma quanto falta, a hora prevista e a cobertura, com o horário da posição; ele segue o trabalho sem ligar para o motorista.
- **FIRST VIEWPORT:** Desktop 1440: cabeçalho grafite de 56 px com faixa âmbar de 5 px; lista de 420 px à esquerda; mapa no resto. Totem grafite no canto superior direito do mapa. Painel branco no rodapé do mapa, com "Ver percurso" (primário) e "Encerrar carga" isolado, só contorno. Celular: mapa em tela cheia, com o totem como faixa no topo do painel inferior.
- **FORM:** direção sorteada (posição 6 da lista própria, segunda rodada), "Totem de posto"; seed:8b3c9b30f98911d8.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
