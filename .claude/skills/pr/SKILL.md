---
name: pr
description: Abre o PR do Rastreio Fácil com antes e depois, testes executados e prints ou vídeo. Use sempre que uma mudança no repositório ficar pronta, sem esperar pedido, e quando o usuário digitar /pr ou pedir para abrir ou atualizar um PR.
---

# Abrir o PR com evidências

O dono já autorizou: mudança pronta vira commit, push e PR sem perguntar. Merge, nunca.

As evidências ficam em `.evidence/` (fora do git) e sobem como anexos do PR. O repositório é **público**.

## 1. Capturar o antes

De preferência antes de escrever código, com a branch ainda igual à `main`:

1. Copie `flow.example.sh` desta pasta para `.evidence/flow.sh` e adapte: um fluxo por critério de aceite visível.
2. `bash .claude/skills/pr/env.sh up`, `bash .evidence/flow.sh before` e `bash .claude/skills/pr/env.sh down`.

Se o código já mudou, use a base numa pasta temporária, com os scripts desta branch:

```bash
BASE="$(mktemp -d)/base"
git worktree add --detach "$BASE" "$(git merge-base origin/main HEAD)"
(cd "$BASE" && pnpm install --frozen-lockfile)
bash .claude/skills/pr/env.sh up "$BASE" && bash .evidence/flow.sh before; bash .claude/skills/pr/env.sh down
git worktree remove --force "$BASE"
```

Tela nova não tem antes: escreva "não existia" e mostre de onde o usuário partia.

## 2. Testar

Com tudo commitado, rode e guarde a saída: `pnpm check 2>&1 | tee .evidence/check.log` e, se a API ou o banco
mudou, `pnpm test:db 2>&1 | tee .evidence/test-db.log`. Um de cada vez, com o ambiente derrubado. O `tee` esconde
o código de saída: confira o resultado no fim do log.

Falhou: corrija e rode de novo. Se for bloqueio real, abra como rascunho (`--draft`) com a saída da falha.

## 3. Capturar o depois

`env.sh up`, `bash .evidence/flow.sh after` e `env.sh down`. O que mostrar:

| Mudança | Evidência |
| --- | --- |
| Tela ou fluxo | Print do antes e do depois, e vídeo do fluxo |
| API sem tela | Requisição e resposta do antes e do depois, em texto |
| Correção de erro | O erro acontecendo no antes e o mesmo roteiro funcionando no depois |
| Documentação, configuração ou refatoração | "No visible change" e os testes; sem print inventado |

GPS, câmera e notificação não aparecem no navegador: vão para "Not verified".

**Abra cada imagem e um quadro do vídeo antes de anexar** (`ffmpeg -sseof -1 -i video.mp4 -frames:v 1 quadro.png`).
Confira se mostra o que a legenda diz. Só dados sintéticos: nenhum nome, e-mail, endereço, código de carga, token
ou chave real. Cada arquivo tem até 10 MB; o vídeo, menos de um minuto.

## 4. Abrir

1. Commit e push (o endereço está no `CLAUDE.md`).
2. Escreva `.evidence/body.md` em inglês, a partir de `.github/pull_request_template.md`, com as imagens como
   `![legend](after/signup-1280.png)`. Vídeo vai sozinho na linha, fora de tabela: `![](after/signup.mp4)`.
   Copie os totais dos logs; não escreva de memória.
3. Rode com um `--attach` para cada arquivo citado:

```bash
gh pr create --base main --head "$(git branch --show-current)" --title "feat: …" \
  --body-file .evidence/body.md --attach .evidence/before/signup-1280.png --attach .evidence/after/signup.mp4
```

4. `gh pr view --json body` não pode ter caminho local sobrando. Anexo que falhou: repita com `gh pr edit`.
5. No T3 Code, chame `link_pull_request` com a URL.

PR que já existe e recebeu commits: refaça os passos 2 e 3 e atualize o corpo com `gh pr edit`.

## 5. Encerrar e relatar

Se o Docker estava fechado antes e nenhum outro chat o usa, encerre o banco (`pnpm db:down`) e o Docker.

Ao dono, em português: o link, o que mudou, o que foi testado e o que não foi verificado.
