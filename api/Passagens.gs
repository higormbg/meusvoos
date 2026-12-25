/**
 * Busca de passagens e promoções, com os preços do Google Flights (via SerpApi).
 *
 * Plano grátis da SerpApi: 250 buscas por mês, sem cartão. O app para sozinho em 240
 * (LIMITE_PASSAGENS muda). Só busca quando alguém abre a tela ou toca em Buscar: nada roda sozinho.
 * As promoções ficam 6 h em cache e a mesma busca, 1 h, para os dois usarem sem gastar de novo.
 *
 * Chave: propriedade SERPAPI_KEY. Para fora só vão aeroportos e datas, nunca dados de vocês.
 */

var PASSAGENS_URL_ = 'https://serpapi.com/search.json';
var PASSAGENS_DURACAO_ = { semana: '1', fds: '2', quinzena: '3' };

function chaveUsoPassagens_() { return 'PASSAGENS_USO_' + Utilities.formatDate(new Date(), TZ, 'yyyyMM'); }

function usoPassagens_() {
  var p = propsScript_();
  return { usadas: Number(p.getProperty(chaveUsoPassagens_()) || 0), limite: Number(p.getProperty('LIMITE_PASSAGENS') || 240) };
}

/** Uma busca na SerpApi. Sem resultado volta {}. A URL (que leva a chave) nunca entra nas mensagens. */
function serpapi_(params) {
  var p = propsScript_();
  var u = usoPassagens_();
  if (u.usadas >= u.limite) throw apiError_('RATE_LIMITED', 'As buscas grátis de passagens deste mês acabaram. Voltam no mês que vem.');
  var q = { api_key: p.getProperty('SERPAPI_KEY'), hl: 'pt-br', gl: 'br', currency: 'BRL' };
  Object.keys(params).forEach(function (k) { q[k] = params[k]; });
  var url = PASSAGENS_URL_ + '?' + Object.keys(q).map(function (k) { return k + '=' + encodeURIComponent(q[k]); }).join('&');
  var cod, j;
  try {
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    cod = res.getResponseCode();
    j = JSON.parse(res.getContentText());
  } catch (e) {
    throw apiError_('UNAVAILABLE', 'A busca de passagens não respondeu. Tente de novo em instantes.');
  }
  if (cod === 401 || cod === 403) throw apiError_('MISCONFIGURED', 'A chave da SerpApi foi recusada. Confira SERPAPI_KEY no Apps Script.');
  if (cod === 429) throw apiError_('RATE_LIMITED', 'As buscas grátis de passagens acabaram por agora. Tente mais tarde.');
  if (cod !== 200 || !j) throw apiError_('UNAVAILABLE', 'A busca de passagens falhou (código ' + cod + '). Tente de novo.');
  if (j.error) {
    if (/any results/i.test(j.error)) return {};
    throw apiError_('UNAVAILABLE', 'O Google Flights não respondeu a esta busca. Tente de novo.');
  }
  p.setProperty(chaveUsoPassagens_(), String(u.usadas + 1));
  return j;
}

/** Guarda a resposta pronta. chave → fazer() só quando não está no cache. */
function comCachePassagens_(chave, segundos, fazer) {
  if (!propsScript_().getProperty('SERPAPI_KEY')) return { semChave: true };
  var cache = CacheService.getScriptCache(), k = 'psg:' + chave, r;
  var g = cache.get(k);
  if (g) r = JSON.parse(g);
  else {
    r = fazer();
    r.quando = new Date().toISOString();
    try { cache.put(k, JSON.stringify(r), segundos); } catch (e) { /* grande demais: segue sem cache */ }
  }
  var u = usoPassagens_();
  r.restam = Math.max(0, u.limite - u.usadas);
  return r;
}

function preco_(v) { var n = Number(v); return n > 0 ? Math.round(n) : null; }
function linkGoogle_(u) { u = str_(u); return /^https:\/\/www\.google\.com\//.test(u) && u.length < 3000 ? u : ''; }
function diaIso_(v) { v = str_(v).slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; }
function iata3_(v) { v = str_(v).trim().toUpperCase(); return /^[A-Z]{3}$/.test(v) ? v : ''; }

/** Promoções a partir de um aeroporto (padrão POA), do maior desconto para o menor. */
function handlePassagensPromos_(params) {
  var de = iata3_(params.de) || 'POA';
  var tipo = Object.prototype.hasOwnProperty.call(PASSAGENS_DURACAO_, params.tipo) ? params.tipo : 'semana';
  return comCachePassagens_('promo:' + de + ':' + tipo, 21600, function () {
    var j = serpapi_({ engine: 'google_flights_deals', departure_id: de, travel_duration: PASSAGENS_DURACAO_[tipo] });
    var l = (j.deals || []).map(function (d) {
      return {
        cidade: limpo_(d.name, 60), pais: limpo_(d.country, 60), para: iata3_(d.arrival_airport_code),
        preco: preco_(d.price), normal: preco_(d.average_price), desconto: Math.round(Number(d.discount_percentage) || 0),
        ida: diaIso_(d.outbound_date), volta: diaIso_(d.return_date),
        paradas: Number(d.stops) || 0, cia: limpo_(d.airline, 40), cod: limpo_(d.airline_code, 3), link: linkGoogle_(d.flight_link),
      };
    }).filter(function (d) { return d.preco && d.cidade; });
    l.sort(function (a, b) { return b.desconto - a.desconto || a.preco - b.preco; });
    return { itens: l.slice(0, 24) };
  });
}

/** Passagens de uma rota e data, da mais barata para a mais cara. */
function handlePassagensBuscar_(params) {
  var de = iata3_(params.de), para = iata3_(params.para), ida = diaIso_(params.ida), volta = diaIso_(params.volta);
  var hoje = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  if (!de || !para || de === para) throw apiError_('BAD_REQUEST', 'Escolha a origem e o destino.');
  if (!ida || ida < hoje) throw apiError_('BAD_REQUEST', 'Escolha uma data de ida a partir de hoje.');
  if (params.volta && (!volta || volta < ida)) throw apiError_('BAD_REQUEST', 'A volta precisa ser depois da ida.');
  var direto = params.direto === true;
  return comCachePassagens_(['busca', de, para, ida, volta, direto].join(':'), 3600, function () {
    var q = { engine: 'google_flights', departure_id: de, arrival_id: para, outbound_date: ida, type: volta ? '1' : '2', sort_by: '2' };
    if (volta) q.return_date = volta;
    if (direto) q.stops = '1';
    var j = serpapi_(q);
    var l = (j.best_flights || []).concat(j.other_flights || []).map(function (x) {
      var f = x.flights || [];
      if (!f.length) return null;
      var a = f[0].departure_airport || {}, b = f[f.length - 1].arrival_airport || {};
      return {
        preco: preco_(x.price), cias: f.map(function (s) { return limpo_(s.airline, 40); }).filter(function (c, i, t) { return c && t.indexOf(c) === i; }),
        cod: limpo_(f[0].flight_number, 10).split(' ')[0], voos: f.map(function (s) { return limpo_(s.flight_number, 10); }),
        de: iata3_(a.id), para: iata3_(b.id), sai: limpo_(a.time, 16), chega: limpo_(b.time, 16),
        duracao: Number(x.total_duration) || 0, conexoes: (x.layovers || []).map(function (c) { return iata3_(c.id); }).filter(String),
      };
    }).filter(function (x) { return x && x.preco; });
    l.sort(function (a, b) { return a.preco - b.preco || a.duracao - b.duracao; });
    var pi = j.price_insights || {}, faixa = pi.typical_price_range || [];
    return {
      itens: l.slice(0, 12), link: linkGoogle_((j.search_metadata || {}).google_flights_url),
      nivel: { low: 'baixo', typical: 'normal', high: 'alto' }[pi.price_level] || '', faixa: [preco_(faixa[0]), preco_(faixa[1])],
    };
  });
}
