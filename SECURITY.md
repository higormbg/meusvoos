# Segurança

Mesmo modelo do Minhas Despesas: o repositório é público e nenhuma decisão de acesso acontece no front-end.

## O que pode ficar no repositório

- Google OAuth Client ID (público por natureza) e a URL `/exec` da API (inútil sem sessão válida).
- Código da interface e da API, aeroportos, mapa e **voos fictícios** da demonstração.

## O que nunca fica no repositório

- Voos reais (datas de viagem dizem quando a casa está vazia), reservas, assentos.
- `SESSION_SECRET`, chaves das APIs de voos (`ADB_KEY`, `AVS_KEY`), e-mails autorizados, ID da planilha.

## API

- Login com ID token do Google validado no `tokeninfo` (audiência, emissor, validade, e-mail verificado, lista `ALLOWED_EMAILS`), depois sessão própria HMAC de 7 dias, revalidando a lista a cada chamada.
- Toda escrita valida os campos no servidor, usa `LockService` e é registrada na aba Auditoria.
- Limite de requisições por usuário (`CacheService`).
- A chave da API de voos só é usada no servidor; o app nunca a vê.
- Requisições acima de 64 KB ou fora do formato são recusadas antes de qualquer processamento.
- Texto que começa com `=`, `+`, `-` ou `@` é gravado na planilha como texto, nunca como fórmula (dados da API de voos e de e-mails podem trazer qualquer coisa).

## App (navegador)

- CSP em meta tag: scripts só do próprio site e do login Google; sem estilos inline; conexões só com a API do Apps Script e o Google.
- Todo texto vindo da planilha passa por escape antes de entrar na tela.
- O app se recusa a abrir dentro de moldura de outro site (proteção contra clickjacking, já que o GitHub Pages não permite o cabeçalho `frame-ancestors`).
- A sessão e a cópia local dos voos ficam no aparelho só enquanto a sessão vale; sair apaga as duas e desliga os avisos daquele aparelho.
- O service worker guarda só o casco do app (HTML, CSS, JS, ícones, mapa, aeroportos), nunca respostas da API.

## Gmail

- Escopo **somente leitura** (`gmail.readonly`), usado só pelo gatilho de tempo `lerEmails`. Nenhuma ação da API web lê e-mails.
- Busca apenas remetentes de companhias aéreas com palavras de alteração/cancelamento.
- O corpo do e-mail nunca é gravado: só o assunto (cortado) vai para o aviso. Desligue com `GMAIL_MONITOR = 0`.

## Avisos no celular

Web Push com VAPID e **sem conteúdo**: nada sobre os voos passa pelo serviço de push da Apple ou do Google. O texto é fixo no `sw.js`; os detalhes estão no app e no e-mail.
