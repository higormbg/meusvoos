# Arquitetura e fluxos

Visão de como o Meus Voos funciona (versão 0.8.1). Os dados ficam numa planilha privada no Google Drive do dono; este repositório público guarda só código, documentação, a base de aeroportos e voos fictícios de teste.

## Componentes

```mermaid
flowchart LR
  subgraph Publico["GitHub (público)"]
    Repo["Repositório: código e docs"]
    Pages["GitHub Pages: o app"]
  end
  subgraph Google["Conta Google do dono (privado)"]
    API["Apps Script: API e rotinas"]
    Planilha[("Planilha: Voos, Avisos, Auditoria")]
    Gmail["Gmail (só leitura)"]
    Props["Propriedades do script: chaves e tokens"]
  end
  iPhone["iPhone: app (PWA)"]
  Cal["Calendário do iPhone"]
  Push["Push da Apple"]
  Voos["API de voos: Aviationstack / AeroDataBox"]
  Mapas["Mapas: EOX (satélite) e OpenFreeMap (ruas)"]
  Logos["Logos: Google, Kiwi.com, Aviasales"]
  Clima["Clima: Open-Meteo"]
  Familia["Família: página acompanhar.html"]
  Backup[("Planilha de backup (12 meses)")]

  Repo -- "publica (Actions)" --> Pages
  Repo -- "publica a API (clasp)" --> API
  Pages -- "baixa o app" --> iPhone
  iPhone -- "pedidos com login Google" --> API
  API -- "lê e grava" --> Planilha
  Gmail -- "confirmações e alterações" --> API
  API -- "usa" --> Props
  API -- "consulta o voo" --> Voos
  API -- "sinal sem conteúdo" --> Push --> iPhone
  Cal -- "GET ?cal=token" --> API
  Mapas -- "pedaços do mapa (só imagens)" --> iPhone
  Logos -- "logo pelo código da companhia" --> iPhone
  Clima -- "previsão pela coordenada do destino" --> iPhone
  Familia -- "GET ?acomp=token (só os trechos da viagem)" --> API
  API -- "cópia mensal" --> Backup
  API -- "alerta de segurança por e-mail" --> Dono["E-mail do dono"]
```

O globo das telas é pintado no próprio aparelho com as fotos da NASA (dia e noite) que vêm com o app; quando a rota é curta e o globo aproxima, ele busca na EOX só os pedaços nítidos da região na tela (no máximo 16 por camada, e sem rede segue com a foto do app). O mapa grande baixa a biblioteca MapLibre do próprio site na primeira vez e só pede aos servidores de mapa os pedaços que aparecem na tela; nada dos voos sai do aparelho.

## Onde fica cada dado

| Dado | Onde fica | Quem vê |
|---|---|---|
| Voos, localizadores, quem viajou, avisos, auditoria | Planilha no Drive do dono | Só o dono (e quem ele compartilhar) |
| E-mails das companhias | Gmail do dono; o script lê só por leitura e não guarda o corpo | Só o dono |
| Chaves da API de voos, segredo das sessões, push, token da agenda, e-mails autorizados | Propriedades do Apps Script | Só o dono do projeto |
| Credencial de publicação (clasp) | Segredo criptografado do GitHub | Só os workflows |
| Código, docs, aeroportos, voos fictícios | Este repositório e o GitHub Pages | Qualquer pessoa |
| Endereço da API e ID do login Google | `web/js/config.js` | Qualquer pessoa, sem efeito sem login autorizado |
| Cópia dos voos e sessão | Aparelho | Quem usa o aparelho; Sair apaga |
| Calendário | Link secreto `?cal=token` | Quem tiver o link; trocar o link invalida o antigo |
| Rotas no mapa e logos | Desenhados no aparelho | Os servidores de mapa veem só a região na tela; os de logos, só o código da companhia |
| Link da família | Propriedade `ACOMP` do script; página `acompanhar.html#t=token` | Quem tiver o link vê só os voos daquela viagem (sem nomes nem localizador), até 2 dias depois da volta |
| Backup | Planilha "Meus Voos — backup" no Drive do dono | Só o dono |

Detalhes em [SECURITY.md](../SECURITY.md).

## Cancelamento

```mermaid
flowchart LR
  A["Companhia cancela"] --> B{"Quem viu?"}
  B -- "API, perto do voo" --> C["Situação: Cancelado"]
  B -- "E-mail, a qualquer tempo" --> D["Situação: Conferir + voo novo citado no e-mail"]
  C --> E["Aviso no celular e por e-mail"]
  D --> E
  E --> F["Dono confirma com a companhia"]
  F --> G["Edita o voo com o número novo"]
  G --> H["Volta a Programado; nota guarda o voo antigo"]
```

## Monitor e lembretes (gatilho de hora em hora)

```mermaid
flowchart TD
  M["monitorar()"] --> L["Lê a planilha"]
  L --> Q{"Hora de consultar?"}
  Q -- "mais de 30 h: não" --> R
  Q -- "30 h a 12 h: a cada 6 h; 12 h a 3 h: a cada 3 h; depois: 1 h" --> API["API de voos"]
  API --> V["Compara: cancelado, horário, atraso, portão; ao vivo: decolou, posição, pousou, esteira"]
  V --> C["Conexões em risco (UTC)"]
  C --> R["Lembretes: check-in (LATAM/GOL 48 h, Azul 72 h, outras 24 h) e saída (3 h nacional, 4 h internacional)"]
  R --> VG["Vigia: com a cota que sobra, horário de costume dos voos de 30 h a 45 dias"]
  VG --> S["registrarSync_('monitor')"]
  S --> N{"Avisos?"}
  N -- "sim" --> E["E-mail + push sem conteúdo"]
```

## Gmail (gatilho a cada 6 h)

```mermaid
flowchart TD
  G["lerEmails()"] --> A["E-mails de alteração das companhias (3 dias)"]
  A --> A1["Voo citado está na planilha: Conferir + aviso + voo novo sugerido"]
  G --> R["importarReservas_(): companhias, agências, encaminhados, marcador meusvoos"]
  R --> T["trechosDoTexto_: número, data, horários, aeroportos"]
  T --> F{"O trecho é..."}
  F -- "futuro e novo" --> N["Cadastra Programado (fonte gmail)"]
  F -- "já existe" --> C["Completa campos vazios"]
  F -- "antigo sem número, mesma rota ±1 dia" --> H["Completa o número"]
  F -- "outro número na mesma rota e dia" --> W["Aviso para conferir"]
```

## Notificação

```mermaid
sequenceDiagram
  participant AS as Apps Script
  participant AP as Push da Apple
  participant SW as Service worker (iPhone)
  AS->>AP: push vazio (VAPID, sem conteúdo)
  AP->>SW: evento push
  SW->>AS: avisos.ultimos (sessão do aparelho)
  AS-->>SW: últimos avisos
  SW->>SW: mostra título e texto do aviso
```

## Agenda

```mermaid
sequenceDiagram
  participant App as App (Mais)
  participant AS as Apps Script
  participant Cal as Calendário
  App->>AS: agenda.link (com login)
  AS-->>App: token (32 caracteres)
  App->>Cal: webcal://…/exec?cal=token
  loop atualização do calendário
    Cal->>AS: GET ?cal=token
    AS-->>Cal: iCalendar (UTC, cancelados fora)
  end
```

## Apple Watch (app Atalhos)

```mermaid
sequenceDiagram
  participant W as Apple Watch (atalho Meu voo)
  participant AS as Apps Script
  W->>AS: GET ?relogio=token
  AS-->>W: { "Próximo voo": texto, "Viagem": texto, "Avisos": texto }
  W->>W: Escolher da Lista (prévia: 1ª linha) › Mostrar Resultado
  W->>AS: GET ?relogio=token&q=consultar (atalho Consultar voo)
  AS-->>W: consulta a API agora (máx. a cada 15 min) e devolve o texto
```

## Publicação

```mermaid
flowchart LR
  P["git push main"] --> T["Checagem dos módulos + testes da API"]
  T --> W["GitHub Pages: app + instalar/codigo.txt"]
  P --> C["clasp push + nova versão"]
  C --> D["Mesma implantação: endereço da API não muda"]
```

## Sincronização

Cada rotina grava o resultado da última execução (`SYNC_<rotina>`) e, quando algo aconteceu ou deu erro, uma linha no histórico (`SYNC_LOG`). O app mostra em Mais › Sincronização: verde (ok), vermelho (erro), amarelo (monitor parado há mais de 2 h 30 ou Gmail há mais de 7 h; rode `configurar` no Apps Script) e cinza (ainda não rodou).

## Aviso de preço e direitos do passageiro

- **Aviso de preço** (`Passagens.gs`): cada aviso guarda rota, datas e valor máximo em `PRECO_ALVOS`. O monitor confere cada um a cada 7 dias, entre 8h e 21h, no máximo um por hora, e gasta 1 busca da SerpApi por vez. Avisa quando o preço chega no limite e de novo só se cair mais 3%. O aviso some sozinho no dia da ida.
- **Monitorar um destino** (`Passagens.gs`, aba Monitorar): destino, dias de viagem e, se quiser, janela de saída e valor máximo. Mora em `PRECO_ALVOS` com `flex: 1`. Usa o calendário de preços do Google Flights (SerpApi `google_flights_calendar`): 1 busca por duração traz a janela inteira. Olha também 2 dias além do máximo, que só aparecem se forem 10% mais baratos. Confere de 2 em 2 dias, ou mais espaçado para caber em 110 buscas por mês, e para quando restam menos de 40. Janela que as companhias ainda não vendem (uns 330 dias à frente) espera sem gastar busca. Sem valor, avisa 20% abaixo da mediana dos menores preços vistos, depois de 5 conferências. Antes de avisar, confirma com uma busca normal. Rota sem calendário (cidade pequena): confere por datas, em rodízio, com buscas normais e o mesmo gasto (`porDatasFlex_`), e pergunta de novo pelo calendário a cada 30 dias. Também dá para pedir pela planilha: uma linha na aba `Pedidos` (de, para, dmin, dmax) vira monitoramento na rodada seguinte (`lerPedidos_`).
- **O que pedir** (`js/direitos.js`): painel na tela do voo, só com o voo cancelado ou com 1 hora ou mais de atraso. As regras ficam no código, com fonte e data da conferência no topo do arquivo. **Rever em outubro de 2027**, quando passa a valer a reforma europeia (Regulamento 2026/2202).
- **Quem vende** (`passagens.vendedores`): ao tocar num voo da busca, lista companhia e agências com o preço de cada uma. Gasta 1 busca na só ida e 2 na ida e volta (a primeira acha a volta mais barata). Fica 1 h em cache.
- **1 ou 2 pessoas**: o preço grande é sempre por pessoa, com o total embaixo. A SerpApi não documenta se o preço para 2 vem somado; na primeira busca para 2 o app compara com a de 1 e guarda a resposta em `PRECO_SOMADO_voos` e `PRECO_SOMADO_promos` (1 = somado).
- **Comprar separado**: a busca para 2 também faz a de 1 (2 buscas no total, 1 h de cache). Se o preço para 1 for pelo menos R$ 50 menor que o por pessoa para 2 no mesmo voo, o app mostra a economia. O aviso de preço não faz essa comparação, para gastar só 1 busca por semana.

## Avião em tempo real, feriadões e câmbio

- **Avião em tempo real** (`AoVivo.gs`): com a tela aberta, o app pede a posição a cada minuto. O servidor procura no adsb.fi pelo código do voo no rádio (LA 9001 vira TAM9001) e, se não achar, pela matrícula, conferindo se é o mesmo voo. Cache de 45 s com sinal, 3 min sem sinal, 10 min com erro. O app só aceita posição coerente com a rota.
- **Feriadões** (`js/feriados.js`): calculados no aparelho a partir da Páscoa e das datas fixas. Nas promoções, busca saída na véspera ou no primeiro dia livre e volta no último dia ou um antes.
- **Câmbio** (`Cambio.gs`): `CAMBIO_ALVOS` guarda um aviso por moeda, conferido uma vez por dia a partir das 10h; some no fim da viagem.
- **Aviões no globo** (`voos.ceu`): no globo da tela inicial e no mapa aberto por ele, amostra de até 48 aviões de linha em volta de 8 cidades, em 4 grupos pedidos um a um, cache de 15 min. Não roda com voo de vocês no ar. O adsb.lol é o reserva: em 25/12/2026 ele recusava (429) as consultas saídas do Google.
- **Mapa com zoom** (`voos.ceu` com `lat`, `lon`, `raio`): a partir do zoom 5,5 busca todos os aviões da região, inclusive baixos e no chão. Atualiza a cada minuto com o mapa aberto, cache de 50 s, teto de 600 por dia.
- **Minha localização** (botão no mapa): pede a posição ao aparelho só no toque, centraliza com zoom 8,5 e diz quantos aviões estão no ar a até 80 km e o mais perto. Não guarda nada.
- **Fila do adsb.fi** (`vezAdsb_`): 1 consulta por segundo somando todas as telas e aparelhos; se ainda assim vier 429, tenta mais uma vez antes do reserva. Falha nos aviões do globo só entra no histórico na terceira seguida.
- **Toque num avião** (`voos.rota`, `js/aviao.js`): mostra companhia, origem, destino, modelo, matrícula, se sobe ou desce e quanto falta, e o balão anda com ele. O avião não transmite a rota: ela vem da base do Virtual Radar Server (domínio público) e do adsbdb, pelo número do voo. Como às vezes estão velhas, o app só mostra o trecho que combina com a posição e a direção; senão, diz que não encontrou. Cache de 6 h, teto de 300 por dia.
