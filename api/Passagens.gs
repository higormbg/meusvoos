/**
 * Busca de passagens e promoções, com os preços do Google Flights (via SerpApi).
 *
 * Plano grátis da SerpApi: 250 buscas por mês, sem cartão. O app para sozinho em 240
 * (LIMITE_PASSAGENS muda). Busca quando alguém abre a tela ou toca em Buscar; sozinho, só o aviso
 * de preço, uma vez por semana por aviso (até 5).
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

// ---------- 1 ou 2 pessoas ----------
// A API não documenta se, para 2 pessoas, o preço vem somado (como na tela do Google) ou por pessoa.
// Na primeira busca para 2, o app compara com a mesma busca para 1 e guarda a resposta (propriedade
// PRECO_SOMADO_voos / _promos). Para apagar a dúvida de novo, basta apagar a propriedade.

function pessoas_(v) { return Number(v) === 2 ? 2 : 1; }

function precoSomado_(nome, lista, buscarPara1, chave) {
  var p = propsScript_(), k = 'PRECO_SOMADO_' + nome, g = p.getProperty(k);
  if (g) return g === '1';
  if (!lista.length) return true;
  var um = {}, razoes = [];
  try { buscarPara1().forEach(function (x) { um['_' + chave(x)] = x.preco; }); } catch (e) { return true; }
  lista.forEach(function (x) { var u = um['_' + chave(x)]; if (u) razoes.push(x.preco / u); });
  if (!razoes.length) return true;
  razoes.sort(function (a, b) { return a - b; });
  var somado = razoes[Math.floor(razoes.length / 2)] >= 1.5;
  p.setProperty(k, somado ? '1' : '0');
  return somado;
}

/** Deixa cada item com preco (por pessoa), normal (por pessoa) e total (de todos). */
function porPessoa_(lista, n, somado) {
  lista.forEach(function (x) {
    x.total = somado ? x.preco : x.preco * n;
    if (somado) { x.preco = Math.round(x.preco / n); if (x.normal) x.normal = Math.round(x.normal / n); }
  });
  return lista;
}

/** Promoções a partir de um aeroporto (padrão POA), do maior desconto para o menor. */
function handlePassagensPromos_(params) {
  var n = pessoas_(params.pessoas);
  var de = iata3_(params.de) || 'POA';
  var tipo = Object.prototype.hasOwnProperty.call(PASSAGENS_DURACAO_, params.tipo) ? params.tipo : 'semana';
  // Feriadão: saindo na véspera ou no primeiro dia livre, voltando no último dia ou um antes.
  var ida = '', volta = '';
  if (params.tipo === 'feriado') {
    ida = diaIso_(params.ida); volta = diaIso_(params.volta);
    var dias = diasEntre_(ida, volta);
    if (!ida || !volta || dias < 1 || dias > 10 || ida <= Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd')) throw apiError_('BAD_REQUEST', 'Datas do feriadão inválidas.');
    tipo = 'feriado:' + ida + ':' + volta;
  }
  return comCachePassagens_('promo:' + de + ':' + tipo + ':' + n, 21600, function () {
    var q = { engine: 'google_flights_deals', departure_id: de, adults: String(n) };
    if (ida) { q.outbound_date = somarDias_(ida, -1) + ',' + ida; q.return_date = somarDias_(volta, -1) + ',' + volta; }
    else q.travel_duration = PASSAGENS_DURACAO_[tipo];
    var j = serpapi_(q);
    var l = (j.deals || []).map(function (d) {
      return {
        cidade: limpo_(d.name, 60), pais: limpo_(d.country, 60), para: iata3_(d.arrival_airport_code),
        preco: preco_(d.price), normal: preco_(d.average_price), desconto: Math.round(Number(d.discount_percentage) || 0),
        ida: diaIso_(d.outbound_date), volta: diaIso_(d.return_date),
        paradas: Number(d.stops) || 0, cia: limpo_(d.airline, 40), cod: limpo_(d.airline_code, 3), link: linkGoogle_(d.flight_link),
      };
    }).filter(function (d) { return d.preco && d.cidade && (!ida || diasEntre_(d.ida, d.volta) >= 2); });
    if (n > 1) {
      porPessoa_(l, n, precoSomado_('promos', l, function () { return handlePassagensPromos_({ de: de, tipo: params.tipo, ida: ida, volta: volta }).itens; },
        function (x) { return [x.para, x.ida, x.volta, x.cod].join(); }));
    }
    l.sort(function (a, b) { return b.desconto - a.desconto || a.preco - b.preco; });
    return { itens: l.slice(0, 40) };
  });
}

/** Confere e normaliza a busca: { de, para, ida, volta, direto, pessoas }. */
function rotaValida_(params) {
  var f = { de: iata3_(params.de), para: iata3_(params.para), ida: diaIso_(params.ida), volta: diaIso_(params.volta), direto: params.direto === true, pessoas: pessoas_(params.pessoas) };
  if (!f.de || !f.para || f.de === f.para) throw apiError_('BAD_REQUEST', 'Escolha a origem e o destino.');
  if (!f.ida || f.ida < Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd')) throw apiError_('BAD_REQUEST', 'Escolha uma data de ida a partir de hoje.');
  if (params.volta && (!f.volta || f.volta < f.ida)) throw apiError_('BAD_REQUEST', 'A volta precisa ser depois da ida.');
  return f;
}

/** Voos de uma resposta do Google Flights, do mais barato para o mais caro. */
function voosDaBusca_(j) {
  return (j.best_flights || []).concat(j.other_flights || []).map(function (x) {
    var f = x.flights || [];
    if (!f.length) return null;
    var a = f[0].departure_airport || {}, b = f[f.length - 1].arrival_airport || {};
    return {
      preco: preco_(x.price), cias: f.map(function (s) { return limpo_(s.airline, 40); }).filter(function (c, i, t) { return c && t.indexOf(c) === i; }),
      cod: limpo_(f[0].flight_number, 10).split(' ')[0], voos: f.map(function (s) { return limpo_(s.flight_number, 10); }),
      de: iata3_(a.id), para: iata3_(b.id), sai: limpo_(a.time, 16), chega: limpo_(b.time, 16),
      duracao: Number(x.total_duration) || 0, conexoes: (x.layovers || []).map(function (c) { return iata3_(c.id); }).filter(String),
      // Para "Quem vende": c = voo completo (já dá para ver os vendedores), i = só a ida (falta a volta).
      tok: x.booking_token ? tokenOk_('c:' + x.booking_token) : x.departure_token ? tokenOk_('i:' + x.departure_token) : '',
    };
  }).filter(function (x) { return x && x.preco; }).sort(function (a, b) { return a.preco - b.preco || a.duracao - b.duracao; });
}

/** Código do voo no Google Flights: só letras, números e sinais de base64 (o Apps Script limita a URL a ~2 mil caracteres). */
function tokenOk_(t) { t = str_(t); return /^[ci]:[A-Za-z0-9+\/=_-]{10,1600}$/.test(t) ? t : ''; }

/** Na busca de voos, o preço para 2 vem somado? */
function voosSomados_(l, f) {
  return precoSomado_('voos', l, function () { return itensPara1_(f); }, chaveVoo_);
}

/** Passagens de uma rota e data, da mais barata para a mais cara (gasta 1 busca). */
function buscarRota_(f) {
  var q = { engine: 'google_flights', departure_id: f.de, arrival_id: f.para, outbound_date: f.ida, type: f.volta ? '1' : '2', sort_by: '2', adults: String(pessoas_(f.pessoas)) };
  if (f.volta) q.return_date = f.volta;
  if (f.direto) q.stops = '1';
  var j = serpapi_(q);
  var l = voosDaBusca_(j), n = pessoas_(f.pessoas);
  if (n > 1) porPessoa_(l, n, voosSomados_(l, f));
  var pi = j.price_insights || {}, faixa = pi.typical_price_range || [];
  return {
    itens: l.slice(0, 12), link: linkGoogle_((j.search_metadata || {}).google_flights_url),
    nivel: { low: 'baixo', typical: 'normal', high: 'alto' }[pi.price_level] || '', faixa: n > 1 ? [] : [preco_(faixa[0]), preco_(faixa[1])], // para 2, não dá para saber se a faixa é somada
  };
}

function handlePassagensBuscar_(params) {
  var f = rotaValida_(params);
  return comCachePassagens_(['busca', f.de, f.para, f.ida, f.volta, f.direto, f.pessoas].join(':'), 3600, function () {
    var r = buscarRota_(f);
    if (f.pessoas > 1) compararSeparado_(r, f);
    return r;
  });
}

/**
 * Vale comprar 2 passagens separadas no mesmo voo? Quando sobra 1 lugar na tarifa barata, a compra
 * junta cobra a tarifa seguinte nos dois. Separado: 1 na barata + 1 na seguinte, então a economia é
 * a diferença entre o preço por pessoa para 2 e o preço para 1. Gasta 1 busca (a de 1 pessoa, com cache).
 */
var SEPARADO_MINIMO_ = 50;
function compararSeparado_(r, f) {
  if (!r.itens.length) return;
  var um = {};
  try { itensPara1_(f).forEach(function (x) { um[chaveVoo_(x)] = x.preco; }); } catch (e) { return; } // sem cota: segue sem comparar
  r.itens.forEach(function (x) {
    var p = um[chaveVoo_(x)];
    if (!p) return;
    r.comparado = true;
    if (x.preco - p >= SEPARADO_MINIMO_) x.separado = { um: p, economia: x.preco - p };
  });
}
function chaveVoo_(x) { return '_' + x.voos.join('+') + ',' + x.sai; }
function itensPara1_(f) { return handlePassagensBuscar_({ de: f.de, para: f.para, ida: f.ida, volta: f.volta, direto: f.direto }).itens; }

/**
 * Quem vende um voo da busca e por quanto (companhia, Zupper, Decolar...). Gasta 1 busca na só ida e
 * 2 na ida e volta: a primeira escolhe a volta mais barata para aquela ida, a segunda traz os vendedores.
 */
function handlePassagensVendedores_(params) {
  var f = rotaValida_(params), tok = tokenOk_(params.tok);
  if (!tok) throw apiError_('BAD_REQUEST', 'Faça a busca de novo e toque no voo.');
  var chave = 'vend:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, [f.de, f.para, f.ida, f.volta, f.direto, f.pessoas, tok].join(':')));
  return comCachePassagens_(chave, 3600, function () {
    var pedir = function (campo, valor) {
      var q = { engine: 'google_flights', departure_id: f.de, arrival_id: f.para, outbound_date: f.ida, type: f.volta ? '1' : '2', adults: String(f.pessoas) };
      if (f.volta) q.return_date = f.volta;
      if (campo === 'departure_token') { q.sort_by = '2'; if (f.direto) q.stops = '1'; }
      q[campo] = valor;
      return serpapi_(q);
    };
    var volta = null;
    if (tok.charAt(0) === 'i') {
      volta = voosDaBusca_(pedir('departure_token', tok.slice(2))).filter(function (x) { return x.tok.charAt(0) === 'c'; })[0];
      if (!volta) return { itens: [], volta: null, link: '' };
      tok = volta.tok;
      delete volta.tok;
    }
    var j = pedir('booking_token', tok.slice(2)), vistos = {};
    var l = (j.booking_options || []).map(function (o) {
      var t = o.together || {}, a = o.departing || {}, b = o.returning || {};
      if (preco_(t.price)) return { nome: limpo_(t.book_with, 60), preco: preco_(t.price), cia: t.airline === true, separado: false };
      if (preco_(a.price) && preco_(b.price)) return { nome: limpo_(a.book_with, 40) + ' + ' + limpo_(b.book_with, 40), preco: preco_(a.price) + preco_(b.price), cia: a.airline === true && b.airline === true, separado: true };
      return null;
    }).filter(function (x) { return x && x.nome; }).sort(function (a, b) { return a.preco - b.preco; })
      .filter(function (x) { var k = '_' + x.nome; if (vistos[k]) return false; vistos[k] = true; return true; });
    if (f.pessoas > 1) porPessoa_(l, f.pessoas, propsScript_().getProperty('PRECO_SOMADO_voos') !== '0');
    return { itens: l.slice(0, 10), volta: volta, link: linkGoogle_((j.search_metadata || {}).google_flights_url) };
  });
}

// ---------- Aviso de preço ----------
// Cada aviso é uma rota com datas e um valor máximo (propriedade PRECO_ALVOS, até 5). O monitor
// confere uma vez por semana e só avisa quando o preço chega no valor; depois, só se cair mais.

var PRECO_MAX_ = 5;
var PRECO_DIAS_ = 7;

function lerAlvos_() {
  try { var l = JSON.parse(propsScript_().getProperty('PRECO_ALVOS') || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; }
}

/** Altera a lista com trava (o monitor e os dois usuários mexem nela). */
function mudarAlvos_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var l = fn(lerAlvos_());
    propsScript_().setProperty('PRECO_ALVOS', JSON.stringify(l));
    return l;
  } finally { lock.releaseLock(); }
}

function handlePrecoSalvar_(params, email) {
  var f = rotaValida_(params), max = Math.round(Number(params.max));
  if (!(max >= 50 && max <= 100000)) throw apiError_('BAD_REQUEST', 'Informe o valor máximo por pessoa.');
  var l = mudarAlvos_(function (l) {
    var igual = function (x) { return x.de === f.de && x.para === f.para && x.ida === f.ida && x.volta === f.volta && x.direto === f.direto && pessoas_(x.pessoas) === f.pessoas; };
    l = l.filter(function (x) { return !igual(x); });
    if (l.length >= PRECO_MAX_) throw apiError_('BAD_REQUEST', 'Já são ' + PRECO_MAX_ + ' avisos de preço. Apague um para criar outro.');
    var atual = preco_(params.atual);
    l.push({ id: Utilities.getUuid().slice(0, 8), de: f.de, para: f.para, ida: f.ida, volta: f.volta, direto: f.direto, pessoas: f.pessoas, max: max,
      preco: atual, quando: atual ? agoraIso_() : '', avisado: atual && atual <= max ? atual : 0 });
    return l;
  });
  audit_(email, 'preco.salvar', f.de + '-' + f.para + ' ' + f.ida + ' até R$ ' + max);
  return { precos: l };
}

function handlePrecoExcluir_(params, email) {
  var id = str_(params.id);
  var l = mudarAlvos_(function (l) { return l.filter(function (x) { return x.id !== id; }); });
  audit_(email, 'preco.excluir', id);
  return { precos: l };
}

function reais_(n) { return 'R$ ' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }

/** Roda no monitor (de hora em hora): confere no máximo um aviso vencido por vez. Devolve os avisos. */
function vigiaPrecos_(agora) {
  var hoje = Utilities.formatDate(new Date(agora), TZ, 'yyyy-MM-dd');
  var l = lerAlvos_();
  if (!l.length || !propsScript_().getProperty('SERPAPI_KEY')) return [];
  if (l.some(function (x) { return x.ida <= hoje; })) l = mudarAlvos_(function (t) { return t.filter(function (x) { return x.ida > hoje; }); });
  var hora = Number(Utilities.formatDate(new Date(agora), TZ, 'HH:mm').slice(0, 2));
  if (hora < 8 || hora > 21) return []; // ninguém quer aviso de preço de madrugada
  var x = l.filter(function (y) { return !y.quando || agora - Date.parse(y.quando) >= PRECO_DIAS_ * 864e5 - 1800e3; })[0];
  if (!x) return [];
  var r, avisos = [], atualiza = function (campos) {
    mudarAlvos_(function (t) { t.forEach(function (y) { if (y.id === x.id) Object.keys(campos).forEach(function (k) { y[k] = campos[k]; }); }); return t; });
  };
  try { r = buscarRota_(x); } catch (e) {
    atualiza({ quando: new Date(agora - (PRECO_DIAS_ - 1) * 864e5).toISOString() }); // tenta de novo amanhã
    registrarSync_('precos', false, e.message);
    return [];
  }
  var menor = r.itens.length ? r.itens[0].preco : null, avisado = Number(x.avisado) || 0;
  if (menor && menor <= x.max && (!avisado || menor < avisado * 0.97)) {
    avisos.push({ quando: agoraIso_(), id: '', voo: '', tipo: 'preco', fonte: 'google flights',
      mensagem: x.de + ' → ' + x.para + ', ' + dataBr_(x.ida) + (x.volta ? ' a ' + dataBr_(x.volta) : '') + ': ' + reais_(menor) + ' por pessoa' + (pessoas_(x.pessoas) > 1 ? ', com 2 lugares' : '') + ' (seu limite: ' + reais_(x.max) + '). Confira logo, o preço muda.' });
    avisado = menor;
  } else if (menor && menor > x.max) avisado = 0;
  atualiza({ quando: new Date(agora).toISOString(), preco: menor, avisado: avisado });
  registrarSync_('precos', true, 'conferiu 1 preço' + (avisos.length ? ', 1 aviso' : ''), true);
  return avisos;
}
