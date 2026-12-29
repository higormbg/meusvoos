# Meus Voos

App web (PWA) para acompanhar voos: próximos voos com contagem regressiva e conexões, histórico ilimitado por ano, Passaporte com globo e estatísticas, e **avisos automáticos** (push no iPhone + e-mail) quando um voo é cancelado, muda de horário, atrasa ou ganha portão.

> **Este repositório é público e contém apenas o código.** Nenhum voo real, chave de API, e-mail ou ID de planilha fica aqui. Os voos ficam numa planilha privada no Google e a API só responde a usuários autorizados. Veja [SECURITY.md](SECURITY.md).

Custo zero: GitHub Pages, Google Apps Script e plano grátis (sem cartão) de uma API de voos.

## Arquitetura

| Camada | Onde | Papel |
|---|---|---|
| Interface (PWA) | GitHub Pages (`web/`) | Telas, globo, estatísticas. Sem dados. |
| Globo | Canvas, no aparelho (`globo.js`, `sol.js`) | Foto da Terra da NASA com o dia e a noite de agora (posição real do Sol) e as luzes das cidades no lado escuro. Na tela inicial, a próxima viagem em destaque. |
| Avião no mapa | No aparelho (`posicaoEstimada` em `dados.js`) | Entre as consultas à API, o avião anda pela rota a cada minuto, no ritmo do pouso previsto (com o atraso da decolagem). Posição nova da API vira o novo ponto de partida. Com a API fora do ar na hora do voo, estima pelo horário previsto e avisa. |
| Mapa grande | MapLibre GL, carregado só ao abrir (`mapa.js`, `vendor/maplibre/`) | Zoom até a cidade e a pista: satélite Sentinel-2 sem nuvens (EOX), luzes da noite (NASA Black Marble) ou ruas (OpenFreeMap), com a sombra da noite, rotas, aeroportos e o avião ao vivo. Sem chave e sem cadastro. |
| Logos das companhias | Imagens públicas, carregadas no aparelho (`logos.js`) | Google, Kiwi.com e Aviasales, nessa ordem; se nenhuma tiver, fica o selo na cor da companhia. Nenhum logo fica no repositório. |
| Avião em tempo real | adsb.fi, sem chave (`AoVivo.gs`) | Posição, altitude e velocidade reais, pelo sinal do próprio avião, a cada minuto com a tela aberta. Não gasta a cota da API de voos. Sem sinal (oceano), o app estima pela rota. |
| Câmbio da viagem | Frankfurter, sem chave (`Cambio.gs`, `cambio.js`) | Cotação da moeda do destino, faixa de 30 dias e aviso quando chega no valor escolhido. |
| Clima no destino | Open-Meteo, chamado do aparelho (`clima.js`) | Previsão dia a dia quando faltam até 16 dias; antes disso, o clima típico dos mesmos dias nos 3 anos anteriores. Só a coordenada da cidade e as datas saem do aparelho. |
| Família acompanhando | Apps Script `GET ?acomp=<token>` + página `acompanhar.html` (`Acompanhar.gs`) | Link por viagem, sem login: número do voo, horários, situação, portão, esteira e o avião no mapa. Sem nomes nem localizador. Vence 2 dias depois da volta; dá para desativar. |
| Backup | Apps Script, no monitor, uma vez por mês (`Backup.gs`) | Copia as abas Voos e Avisos para a planilha "Meus Voos — backup" no Drive do dono e guarda 12 cópias (um ano). Usa só a permissão de planilhas que o script já tem. |
| API | Google Apps Script (`api/`) | Login Google, lista de acesso, lê e grava a planilha. |
| Passagens | SerpApi, plano grátis (`Passagens.gs`) | Busca por rota e data, quem vende cada voo e por quanto, por feriadão, para 1 ou 2 pessoas (e se compensa comprar as 2 separadas), promoções saindo de Porto Alegre , aviso de preço e aba Monitorar (destino sem data fixa), com preços do Google Flights. Busca quando alguém abre a tela e, sozinho, uma vez por semana para cada aviso de preço (até 5); teto de 240 por mês. Chave em `SERPAPI_KEY`. |
| Alertas de segurança | Apps Script (`Seguranca.gs`) | E-mail quando uma conta sem acesso tenta entrar, ou quando alguém insiste com sessão falsa ou endereço secreto errado. Os últimos aparecem em Mais › Segurança, com um botão de e-mail de teste. |
| Dados | Google Sheets (privado) | Abas Voos, Avisos e Auditoria. |
| Monitor | Apps Script, gatilho de hora em hora | Consulta a API de voos no ritmo certo e avisa quando muda algo. |
| E-mails das companhias | Apps Script, gatilho a cada 6 h | Lê (só leitura) e-mails de alteração/cancelamento e cruza com os voos. |
| Reservas pelo Gmail | Apps Script, junto com os e-mails | Lê confirmações de companhias e agências (e encaminhadas, ou com o marcador `meusvoos`), cadastra voos futuros e completa números de voos antigos (`Reservas.gs`). |
| Lembretes | Apps Script, no monitor | Check-in aberto (LATAM/GOL 48 h, Azul 72 h, outras 24 h) hora de ir para o aeroporto (3 h nacional, 4 h internacional) e resumo da viagem (às 7 h do dia; na véspera às 19 h se a saída é cedo; clima do Open-Meteo) (`Lembretes.gs`). |
| Apple Watch | Apps Script, `GET ?relogio=<token>` | Menu para o app Atalhos: próximo voo, viagem, avisos e consulta na hora (`Relogio.gs`). |
| Agenda | Apps Script, `GET ?cal=<token>` | Calendário iCalendar para assinar no iPhone ou no Google Agenda (`Agenda.gs`). |
| Sincronização | Propriedades do script (`Sync.gs`) | Resultado da última execução de cada rotina (monitor, Gmail, reservas, e-mail, push, agenda) e histórico do que aconteceu e dos erros, em Mais › Sincronização. |
| Avisos | Web Push (sem conteúdo) + e-mail | O app monta o texto da notificação no aparelho, pedindo os últimos avisos à API. |

### Ritmo das consultas (para caber no plano grátis)

| Falta para a partida | Aviationstack Free (principal) | AeroDataBox (teste de 7 dias, opcional) |
|---|---|---|
| mais de 30 dias | não consulta | 1 vez por semana |
| 7 a 30 dias | não consulta | a cada 3 dias |
| 2 a 7 dias | não consulta | 1 vez por dia |
| 12 a 48 h | a cada 6 h (a partir de 30 h) | a cada 6 h |
| 3 a 12 h | a cada 3 h | a cada 2 h |
| últimas 3 h | de hora em hora; na decolagem, 12 min depois da partida prevista e de 15 em 15 até confirmar | igual |
| em voo | no meio de voo longo, a cada 3 h; no pouso, 8 min depois do previsto e de 15 em 15 até confirmar; depois, mais duas para a esteira | igual |
| depois do pouso | uma consulta 40 min depois, só se a esteira ainda não apareceu | igual |

Cada consulta aproveita tudo o que a API devolve: decolagem e pouso reais (avisos "Decolou" e "Pousou"), portão e terminal de chegada, esteira da bagagem e a posição do avião no ar. A cota que sobra no mês vai para a **vigia de horário** (`Vigia.gs`): uma consulta por semana (de 2 em 2 dias na última semana) do horário de costume dos voos de 30 h a 45 dias à frente, avisando se o horário ou a rota mudaram, sem encostar na reserva dos dias de voo. A previsão por mês aparece em Mais.

Com as duas chaves, usa o AeroDataBox enquanto o teste valer e passa sozinho para o Aviationstack quando a chave é recusada (400 a 403; o fim do teste responde 400). Com 70% da cota gasta, só consulta voos das próximas 24 h. O app para sozinho antes do limite. Cancelamentos com antecedência chegam pelos e-mails da companhia.

Diagramas e fluxos: [docs/arquitetura.md](docs/arquitetura.md).

## Estrutura

```
web/                 PWA publicada no GitHub Pages
  js/config.js       Configuração pública (modo, Client ID, URL da API)
  js/api.js          Camada de dados: demo (fictício) ou live (API)
  js/dados.js        Aeroportos, fusos, distâncias, estatísticas, viagens e conexões
  js/globo.js        Globo 3D em canvas (sem bibliotecas), com dia e noite
  js/sol.js          Posição do Sol (lado do dia e da noite)
  js/mapa.js         Mapa grande com zoom (MapLibre GL, carregado sob demanda)
  js/logos.js        Logos das companhias com fontes de reserva
  js/clima.js        Clima no destino (Open-Meteo)
  js/aeronaves.js    Seus aviões: modelos, fabricantes, matrículas e silhuetas desenhadas em SVG
  js/passagens.js    Busca de passagens, aviso de preço e promoções
  js/feriados.js     Feriadões calculados no aparelho
  js/cambio.js       Câmbio do destino e aviso de queda
  js/direitos.js     O que pedir quando o voo atrasa ou é cancelado (ANAC e União Europeia, com a data da conferência)
  js/cartao.js       Cartão do trecho (app e página pública)
  js/acompanhar.js   Página pública de acompanhamento (acompanhar.html)
  vendor/maplibre/   MapLibre GL JS 5.24.2, versão "csp" (licença BSD-3, LICENSE.txt)
  js/telas.js        Próximos, Histórico, Passaporte, Voo, Cadastro, Mais
  js/app.js          Login, roteador e eventos
  data/aeroportos.json  ~4.500 aeroportos (OurAirports + OpenFlights, domínio público / ODbL)
  data/terra-dia.jpg, terra-noite.jpg  Terra de dia e de noite, 2048×1024 (NASA Blue Marble e Black Marble, domínio público)
  data/terra.png     Máscara de terra, reserva se as fotos não carregarem (Natural Earth, domínio público)
api/                 Apps Script (Main, Auth, Voos, Monitor, Gmail, Push, Setup)
tools/testes/        Testes do monitor e do app (Sol, mapa, logos, CSP) com dados fictícios
docs/instalacao.md   Passo a passo da instalação
```

## Rodar localmente

```bash
python3 -m http.server 8080 --directory web   # abre em modo demonstração
node --test tools/testes/*.test.mjs           # testes
```

## Modos

- `demo` (padrão): voos fictícios, sem login.
- `live`: API do Apps Script. Exige `API_URL` em `web/js/config.js`.

Instalação completa em [docs/instalacao.md](docs/instalacao.md).
