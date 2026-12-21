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

- CSP em meta tag: scripts só do próprio site e do login Google; sem estilos inline; conexões só com a API do Apps Script, o Google e os dois servidores de mapa (`tiles.openfreemap.org`, `tiles.maps.eox.at`). Imagens também dos três serviços de logos (`*.gstatic.com`, `images.kiwi.com`, `pics.avs.io`). Um teste confere a CSP a cada publicação.
- O mapa grande usa a biblioteca MapLibre hospedada no próprio site, na versão própria para CSP (sem `eval` e sem worker em `blob:`). Os servidores de mapa e de logos só recebem pedidos de imagens (pedaços do mapa na tela e o código da companhia, como `LA`); nenhum voo, data, nome ou e-mail é enviado. O link "Abrir no app Mapas" leva só a coordenada do aeroporto.
- Todo texto vindo da planilha passa por escape antes de entrar na tela.
- O app se recusa a abrir dentro de moldura de outro site (proteção contra clickjacking, já que o GitHub Pages não permite o cabeçalho `frame-ancestors`).
- A sessão e a cópia local dos voos ficam no aparelho só enquanto a sessão vale; sair apaga as duas e desliga os avisos daquele aparelho.
- O service worker guarda só o casco do app (HTML, CSS, JS, ícones, mapa, aeroportos) e, num cache à parte (`mv-pesados`), a biblioteca do mapa e as fotos da Terra; nunca respostas da API.
- A sessão também fica no Cache Storage (`mv-sessao`), só para o service worker buscar o texto do aviso quando chega um push. Sair apaga.

## Gmail

- Escopo **somente leitura** (`gmail.readonly`), usado só pelo gatilho de tempo `lerEmails`. Nenhuma ação da API web lê e-mails.
- Busca apenas remetentes de companhias aéreas com palavras de alteração/cancelamento.
- O corpo do e-mail nunca é gravado: só o assunto (cortado) vai para o aviso. Desligue com `GMAIL_MONITOR = 0`.
- Reservas (`Reservas.gs`): confirmações de companhias e agências, e-mails encaminhados com palavras de reserva e o marcador `meusvoos`. Da reserva vão para a planilha só número, data, horários, aeroportos, localizador e quem viaja (nomes que já estão na planilha). Preço, documentos, e-ticket e pagamento nunca. E-mails de cancelamento não cadastram nada. Desligue só isso com `GMAIL_IMPORTAR = 0`.

## Agenda

- `GET ?cal=<token>` devolve os voos em iCalendar. O token tem 32 caracteres aleatórios, fica só nas propriedades do script, é comparado em tempo constante e tem limite de requisições. Token errado recebe "Not found", sem detalhe.
- Quem tiver o link vê os voos (como o "endereço secreto" do Google Agenda). Trocar o link no app invalida o anterior na hora. Voos cancelados e notas ficam de fora.

## Avisos no celular

Web Push com VAPID e **sem conteúdo**: nada sobre os voos passa pelo serviço de push da Apple ou do Google. Ao receber, o `sw.js` pede à API (com a sessão do aparelho) os últimos avisos e monta o texto ali; sem rede ou sem sessão, mostra um texto genérico. Os detalhes também chegam por e-mail.

## Apple Watch (Atalhos)

- `GET ?relogio=<token>` devolve o menu (próximo voo, viagem, avisos) e `&q=consultar` consulta a API de voos para o próximo voo (no máximo a cada 15 min e dentro da cota). Token próprio de 32 caracteres, separado do da agenda, comparado em tempo constante, com limite de requisições; "Trocar o endereço" no app invalida o anterior.
- Quem tiver o endereço vê os voos. Ele fica só nos atalhos do dono.

## Sincronização

O registro (`SYNC_*` e `SYNC_LOG` nas propriedades do script) guarda só data, sucesso ou erro e uma mensagem curta (contagens ou texto do erro). Nada de dados de voo, e-mail, token ou endereço de aparelho. Só aparece para quem entrou no app.
