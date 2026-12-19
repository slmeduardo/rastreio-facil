# 0044 — Provedores reais de Pix, endereço, e-mail e fotos

- **Status:** proposta
- **Data:** 2026-12-04
- **Origem:** MVP ("Decisões para o usuário"); [launch-checklist.md](../product/launch-checklist.md)

## Contexto

O código roda com provedores simulados ([0019](0019-simulated-providers-behind-ports.md)), e a produção os recusa.

## Decisão

Pix e busca de endereço: ainda sem escolha. Critérios: no Pix, taxas de entrada e saque, webhook e conferência do titular; no endereço, custo, qualidade no Brasil e permissão de guardar coordenadas.

E-mail e fotos: **por padrão aberto; o provedor é do dono** (parte 15). A API fala SMTP (`MAIL_TRANSPORT=smtp`, nodemailer, TLS com certificado conferido) e armazenamento compatível com S3 (`RECEIPT_STORAGE=s3`, SigV4 por `aws4fetch`, estilo caminho, balde privado). Servem Resend, Amazon SES, Brevo, Postmark e qualquer SMTP; Amazon S3, Cloudflare R2, Backblaze B2, MinIO e qualquer compatível com S3. Escolher o fornecedor, criar o domínio de envio com SPF, DKIM e DMARC, criar o balde com acesso público bloqueado e preencher as variáveis é do dono (checklist); trocar de provedor depois é só mudar variáveis, sem mudar código.

## Consequências

Pix e busca de endereço continuam travando a parte 11 e o deploy. E-mail e fotos não têm decisão técnica pendente: falta só o dono escolher o fornecedor e configurar conta, domínio e balde privado, com as variáveis preenchidas.
