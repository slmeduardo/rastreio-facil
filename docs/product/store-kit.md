# Kit das lojas: o que preencher na App Store e no Google Play

Rascunho das respostas que só o dono envia, tiradas do que o código faz hoje (inventário em
[auth.md](../architecture/auth.md#exclusão-de-conta)). Confira cada item com a tela da loja no dia do envio: os
nomes dos campos mudam. Onde diz `[A CONFIRMAR]`, a resposta depende de uma decisão sua ou do advogado.

## 1. Ficha do app

| Campo                             | Rascunho                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nome                              | Rastreio Fácil                                                                                                                                                                                                                                                                                                                                                                                                            |
| Subtítulo (Apple, 30 car.)        | Rastreie a carga até a entrega                                                                                                                                                                                                                                                                                                                                                                                            |
| Descrição curta (Google, 80 car.) | O embarcador acompanha a carga no mapa; o motorista ganha R$ 7 por entrega.                                                                                                                                                                                                                                                                                                                                               |
| Descrição                         | O Rastreio Fácil liga quem envia a carga a quem dirige. O embarcador cria a carga, paga R$ 15 por Pix e manda um código ao motorista. O motorista cola o código, inicia o rastreio e o embarcador acompanha o caminho no mapa até a entrega. Na chegada, o motorista fotografa o canhoto e recebe R$ 7 na carteira do app, para sacar por Pix. A localização só é usada durante o rastreio de uma carga, nunca fora dele. |
| Categoria                         | Apple: Navegação (secundária: Negócios). Google: Mapas e navegação `[A CONFIRMAR]`                                                                                                                                                                                                                                                                                                                                        |
| Palavras-chave (Apple)            | rastreio,carga,frete,caminhoneiro,motorista,entrega,canhoto,embarcador,pix                                                                                                                                                                                                                                                                                                                                                |
| Classificação etária              | Livre (Apple 4+; Google: questionário sem violência, conteúdo de usuários público, compras dentro do app nem jogos de azar). O app não tem chat nem conteúdo público entre usuários                                                                                                                                                                                                                                       |
| E-mail de suporte                 | O mesmo de `SUPPORT_EMAIL` `[A CONFIRMAR]`                                                                                                                                                                                                                                                                                                                                                                                |
| Política de privacidade           | URL `https://` pública com o texto dos termos (checklist, seção 3)                                                                                                                                                                                                                                                                                                                                                        |
| Excluir a conta (Google)          | `https://<site>/account-deletion` (parte 19)                                                                                                                                                                                                                                                                                                                                                                              |
| Capturas de tela                  | Motorista: código, viagem com mapa, canhoto, carteira. Embarcador (site): não vão para a loja                                                                                                                                                                                                                                                                                                                             |

## 2. App Privacy (Apple)

Rastreamento ("tracking"): **não**. O app não tem anúncio, SDK de análise nem de erro, e nada é cruzado com dados
de outras empresas.

| Tipo de dado (nome na Apple)          | O que é no app                                                                      | Ligado à pessoa | Finalidade (nome na Apple)                 |
| ------------------------------------- | ----------------------------------------------------------------------------------- | --------------- | ------------------------------------------ |
| Contact Info → Name                   | Nome do cadastro                                                                    | Sim             | App Functionality                          |
| Contact Info → Email Address          | E-mail de login e dos avisos                                                        | Sim             | App Functionality                          |
| Location → Precise Location           | Pontos do rastreio, só durante uma carga                                            | Sim             | App Functionality                          |
| User Content → Photos or Videos       | Foto do canhoto (apagada 90 dias depois do fim da carga)                            | Sim             | App Functionality                          |
| Financial Info → Other Financial Info | CPF e chave Pix do motorista, para o saque; saldo da carteira                       | Sim             | App Functionality                          |
| Identifiers → User ID                 | Id da conta                                                                         | Sim             | App Functionality                          |
| Identifiers → Device ID               | Id de instalação sorteado pelo app (não é id do sistema), para suporte e antifraude | Sim             | App Functionality (inclui prevenir fraude) |
| Diagnostics → Other Diagnostic Data   | Plataforma, versão do app e do sistema                                              | Sim             | App Functionality                          |

Não coletamos: telefone, endereço da pessoa, contatos, histórico de navegação, compras, dados de uso, dados de
crash. Os endereços de coleta e entrega são da carga, não da pessoa `[A CONFIRMAR: o advogado pode preferir
declarar "Other Data"]`.

## 3. Segurança dos dados (Google Play)

- Coleta ou compartilha dados: **sim**. Compartilha com terceiros: **não** (provedor do Pix, de e-mail e de
  armazenamento são prestadores de serviço, que o Google não conta como compartilhamento).
- Dados criptografados em trânsito: **sim** (a API só aceita `https://` em produção).
- A pessoa pode pedir a exclusão: **sim**, no app e em `https://<site>/account-deletion`.

| Categoria → tipo (nome no Google)                            | Obrigatório ou opcional                   | Finalidades (nomes no Google)                            |
| ------------------------------------------------------------ | ----------------------------------------- | -------------------------------------------------------- |
| Localização → Localização exata                              | Obrigatório para o motorista rastrear     | Funcionalidade do app                                    |
| Informações pessoais → Nome                                  | Obrigatório                               | Funcionalidade do app, Gerenciamento da conta            |
| Informações pessoais → Endereço de e-mail                    | Obrigatório                               | Gerenciamento da conta, Comunicações do desenvolvedor    |
| Informações pessoais → IDs de usuário                        | Obrigatório                               | Gerenciamento da conta, Prevenção de fraudes e segurança |
| Informações pessoais → Outras informações                    | Opcional (só quem saca): CPF              | Funcionalidade do app, Prevenção de fraudes e segurança  |
| Informações financeiras → Outras informações financeiras     | Opcional (só quem saca): chave Pix, saldo | Funcionalidade do app                                    |
| Fotos e vídeos → Fotos                                       | Obrigatório para concluir a entrega       | Funcionalidade do app                                    |
| Informações e desempenho do app → Outros dados de desempenho | Obrigatório: versão do app e do sistema   | Funcionalidade do app, Prevenção de fraudes e segurança  |
| IDs do dispositivo ou outros IDs                             | Obrigatório: id de instalação do app      | Prevenção de fraudes e segurança                         |

Dados processados só no aparelho e não enviados (a fila offline antes do envio) não entram no formulário.

## 4. Localização em segundo plano

Só depois da parte 07 (rastreio com o app minimizado), que ainda espera o seu pedido. Até lá, tire
`UIBackgroundModes: ["location"]` e `isAndroidBackgroundLocationEnabled` do `app.config.ts` antes do primeiro envio,
ou a revisão pede a justificativa de algo que o app ainda não faz `[A CONFIRMAR]`.

Texto da declaração (Google) e da revisão (Apple), quando a parte 07 estiver pronta:

> O Rastreio Fácil é usado por motoristas de caminhão para mostrar ao embarcador onde está a carga. Depois que o
> motorista toca "Iniciar rastreio" numa carga, o app grava a posição a cada 5 minutos, também com a tela
> apagada e o app minimizado, porque a viagem dura horas e o motorista não pode usar o celular dirigindo. O
> rastreio para sozinho quando o canhoto da entrega é enviado ou a carga é encerrada. Fora de uma carga, o app
> não usa a localização.

Roteiro do vídeo (até 30 s, pedido pelo Google): login do motorista → colar o código → aviso de consentimento →
"Iniciar rastreio" → pedido de permissão "Permitir o tempo todo" → app minimizado com a notificação de
rastreio → volta ao app e envia o canhoto → rastreio parado.

## 5. Criptografia (App Store Connect)

O app só usa a criptografia do sistema (HTTPS e o Keychain/Keystore por meio do `expo-secure-store`), que está
isenta. Resposta: "Não usa criptografia além da isenta". Para não ter a pergunta a cada envio, o
`app.config.ts` declara `ITSAppUsesNonExemptEncryption: false`.

## 6. Conta de teste para a revisão

As duas lojas pedem login e senha que funcionem. Em produção, com o Pix real:

1. Crie uma conta de motorista `revisao-motorista@<domínio>` e uma de embarcador `revisao-embarcador@<domínio>`,
   com senhas só para isso, e confirme os dois e-mails.
2. Pelo site, como embarcador, crie uma carga com coleta e entrega perto de um endereço conhecido e pague o
   Pix (R$ 15).
3. Mande ao revisor o código da carga e os passos: entrar como motorista, colar o código, iniciar o rastreio e
   enviar a foto de qualquer papel como canhoto (o app exige estar a até 2 km do destino: use um destino perto
   de onde a Apple e o Google revisam `[A CONFIRMAR]`, ou explique que o canhoto pode ser pulado e o embarcador
   encerra a carga).
4. Depois da revisão, encerre a carga e troque as senhas.
