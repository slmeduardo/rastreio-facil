# 0034 — Embarcador vê o canhoto

- **Status:** implementado
- **Branch:** feat/receipt-view
- **Regras:** 6.4, 12, 13

## Objetivo

Na carga encerrada com canhoto, o embarcador vê a foto e o horário em que foi tirada.

## O que fazer

- API: `GET /loads/:id/receipt`, só o embarcador da carga, `404` nos demais casos, `no-store`,
  resposta JSON `{ takenAt, photoBase64 }` (o cliente da API só lê texto). `ReceiptStorage` ganha
  `get(key)`. Sem URL pública.
- `Load` ganha `receiptTakenAt` opcional.
- Web: botão "Ver canhoto" na tela da carga; a imagem é baixada com a sessão, nunca por link.

## Riscos e testes

- A foto é dado pessoal: sem cache nem log; revisão de segurança.
- Testes: outra conta, motorista, carga sem canhoto, conta excluída.

## Decisões abertas

- Mostrar também quando a cobertura ficou baixa? Decidido: sim, o canhoto é prova da entrega.

## Fora de escopo

Download em lote, apagamento automático da foto (prazo `[A CONFIRMAR]`) e painel de suporte.
