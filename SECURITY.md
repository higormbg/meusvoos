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
- Alertas por e-mail (`Seguranca.gs`), para `ALERT_EMAIL` ou o primeiro da lista de acesso:
  - conta Google fora da lista tentou entrar: na hora, com conta, nome e aparelho (o aparelho é o que o navegador informa, como "iPhone · Safari"); no máximo 1 por hora para a mesma conta;
  - sessão adulterada ou login inválido 5 vezes em 10 minutos;
  - endereço secreto errado (agenda, relógio ou link da família) 20 vezes em 10 minutos.
  A contagem fica no `CacheService`; só o alerta grava (Auditoria e `SEG_LOG`, últimos 15) e há teto de 8 e-mails de segurança por dia, para não gastar a cota do Gmail dos avisos de voo. `SEGURANCA_ALERTAS=0` desliga os e-mails. A função `revogarSessoes` (no editor) derruba todas as sessões.
- Busca de passagens (SerpApi): a chave fica só em `SERPAPI_KEY`, nas propriedades do script. Para fora vão só aeroportos e datas da busca, sem nome, e-mail ou reserva. Links de compra só abrem se forem de `www.google.com`.
- Senha errada do Google nunca chega até o app: a senha é conferida pelo Google, que manda os próprios alertas de segurança. Por isso a verificação em duas etapas da conta Google é a proteção principal.
- A chave da API de voos só é usada no servidor; o app nunca a vê.
- Requisições acima de 64 KB ou fora do formato são recusadas antes de qualquer processamento.
- Texto que começa com `=`, `+`, `-` ou `@` é gravado na planilha como texto, nunca como fórmula (dados da API de voos e de e-mails podem trazer qualquer coisa).

## App (navegador)

- Política de referência `strict-origin-when-cross-origin`: outros sites só recebem a origem (`https://higormbg.github.io`), nunca o caminho. O login do Google precisa dessa origem; com `no-referrer` o botão oficial não carrega. A página pública da família continua com `no-referrer`.
- CSP em meta tag: scripts só do próprio site e do login Google; sem estilos inline; conexões só com a API do Apps Script, o Google e os dois servidores de mapa (`tiles.openfreemap.org`, `tiles.maps.eox.at`). Imagens também dos três serviços de logos (`*.gstatic.com`, `images.kiwi.com`, `pics.avs.io`). Um teste confere a CSP a cada publicação.
- Avião em tempo real (adsb.fi): sai do servidor só o número do voo ou a matrícula do avião, e só com o voo em horário de estar no ar. Os aviões do globo e do mapa vêm de uma busca por região (a que está na tela, arredondada para uns 28 km). A localização do aparelho só é lida ao tocar no botão do mapa, depois que o celular pergunta: serve para centralizar a tela, não é guardada nem vai para a planilha, e o serviço de aviões recebe só a região arredondada. Como em qualquer mapa, o servidor das imagens recebe os pedaços que aparecem na tela. Ao tocar num avião do mapa, sai do servidor só o número daquele voo, para achar a rota (vrs-standing-data.adsb.lol e adsbdb.com). Câmbio (Frankfurter): só o código da moeda.
- O clima vem do Open-Meteo, chamado direto do aparelho: só vão a coordenada da cidade de destino e as datas.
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

## Link de acompanhamento (família)

- Criado no app, por viagem. O endereço é `acompanhar.html#t=<token>`: o token vai depois do `#`, então não chega ao GitHub; só a API recebe o token.
- Token aleatório de 128 bits (32 caracteres hexadecimais), comparado em tempo constante, com limite de 60 consultas por minuto.
- A resposta tem só os trechos daquela viagem e só os campos para acompanhar o voo (número, aeroportos, horários, situação, terminal, portão, esteira, horários reais e a posição do avião, se recente). Nunca vão quem viaja, localizador, assento, classe, notas ou e-mails. Um teste confere isso a cada publicação.
- Vence 2 dias depois do último pouso da viagem e pode ser desativado no app (Mais › Família acompanhando, ou na tela da viagem). No máximo 10 links ativos.
- A página pública tem CSP própria, mais fechada que a do app (sem o login do Google), e `noindex`.

## Backup

- Uma vez por mês, o monitor copia as abas Voos e Avisos para a planilha "Meus Voos — backup", criada pelo próprio script no Drive do dono (privada como a principal). Guarda as últimas 12 cópias.
- Não pede permissão nova: usa só o acesso a planilhas que o script já tinha.
- O link do backup aparece só no app, para quem entrou.
