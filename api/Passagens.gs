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
function serpapi_(params) { return serpapiTodas_([params])[0]; }

/** Várias buscas ao mesmo tempo, na mesma ordem. Cada uma conta na cota. */
function serpapiTodas_(lista) {
  var p = propsScript_();
  var u = usoPassagens_();
  if (u.usadas + lista.length > u.limite) throw apiError_('RATE_LIMITED', 'As buscas grátis de passagens deste mês acabaram. Voltam no mês que vem.');
  var urls = lista.map(function (params) {
    var q = { api_key: p.getProperty('SERPAPI_KEY'), hl: 'pt-br', gl: 'br', currency: 'BRL' };
    Object.keys(params).forEach(function (k) { q[k] = params[k]; });
    return PASSAGENS_URL_ + '?' + Object.keys(q).map(function (k) { return k + '=' + encodeURIComponent(q[k]); }).join('&');
  });
  var respostas;
  try {
    respostas = (urls.length === 1 ? [UrlFetchApp.fetch(urls[0], { muteHttpExceptions: true })]
      : UrlFetchApp.fetchAll(urls.map(function (x) { return { url: x, muteHttpExceptions: true }; })))
      .map(function (res) { return { cod: res.getResponseCode(), j: JSON.parse(res.getContentText()) }; });
  } catch (e) {
    throw apiError_('UNAVAILABLE', 'A busca de passagens não respondeu. Tente de novo em instantes.');
  }
  return respostas.map(function (r) { return lerSerpapi_(r.cod, r.j); });
}

function lerSerpapi_(cod, j) {
  if (cod === 401 || cod === 403) throw apiError_('MISCONFIGURED', 'A chave da SerpApi foi recusada. Confira SERPAPI_KEY no Apps Script.');
  if (cod === 429) throw apiError_('RATE_LIMITED', 'As buscas grátis de passagens acabaram por agora. Tente mais tarde.');
  if (cod !== 200 || !j) throw apiError_('UNAVAILABLE', 'A busca de passagens falhou (código ' + cod + '). Tente de novo.');
  if (j.error) {
    if (/any results/i.test(j.error)) return {};
    throw apiError_('UNAVAILABLE', 'O Google Flights não respondeu a esta busca. Tente de novo.');
  }
  propsScript_().setProperty(chaveUsoPassagens_(), String(usoPassagens_().usadas + 1));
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
  if (params.cidade === true) f.cidade = true; // vindo de Monitorar: todos os aeroportos da cidade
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
function buscarRota_(f) { return lerRota_(serpapi_(pedidoRota_(f)), f); }

function pedidoRota_(f) {
  var q = { engine: 'google_flights', departure_id: f.de, arrival_id: f.cidade ? destinoFlex_(f.para) : f.para, outbound_date: f.ida, type: f.volta ? '1' : '2', sort_by: '2', adults: String(pessoas_(f.pessoas)) };
  if (f.volta) q.return_date = f.volta;
  if (f.direto) q.stops = '1';
  return q;
}

function lerRota_(j, f) {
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
  return comCachePassagens_(['busca', f.de, f.para + (f.cidade ? '+' : ''), f.ida, f.volta, f.direto, f.pessoas].join(':'), 3600, function () {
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
function itensPara1_(f) {
  var g = { de: f.de, para: f.para, ida: f.ida, volta: f.volta, direto: f.direto === true, pessoas: 1, cidade: f.cidade };
  return comCachePassagens_(['busca', g.de, g.para + (g.cidade ? '+' : ''), g.ida, g.volta, g.direto, 1].join(':'), 3600, function () { return buscarRota_(g); }).itens;
}

/**
 * Quem vende um voo da busca e por quanto (companhia, Zupper, Decolar...). Gasta 1 busca na só ida e
 * 2 na ida e volta: a primeira escolhe a volta mais barata para aquela ida, a segunda traz os vendedores.
 */
function handlePassagensVendedores_(params) {
  var f = rotaValida_(params), tok = tokenOk_(params.tok);
  if (!tok) throw apiError_('BAD_REQUEST', 'Faça a busca de novo e toque no voo.');
  var chave = 'vend:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, [f.de, f.para, f.cidade, f.ida, f.volta, f.direto, f.pessoas, tok].join(':')));
  return comCachePassagens_(chave, 3600, function () {
    var pedir = function (campo, valor) {
      var q = { engine: 'google_flights', departure_id: f.de, arrival_id: f.cidade ? destinoFlex_(f.para) : f.para, outbound_date: f.ida, type: f.volta ? '1' : '2', adults: String(f.pessoas) };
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
// confere uma vez por semana e só avisa quando o preço chega no valor; depois, a cada preço menor.
// Toda mudança de preço vai para a aba "Precos" da planilha, e o aviso guarda o menor já visto (valor,
// dia e hora). "Já comprei" e "Pausar" param as conferências e os avisos, sem apagar o que foi visto.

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
  if (params.flex) return salvarFlex_(params, email);
  var f = rotaValida_(params), max = Math.round(Number(params.max));
  if (!(max >= 50 && max <= 100000)) throw apiError_('BAD_REQUEST', 'Informe o valor máximo por pessoa.');
  var l = mudarAlvos_(function (l) {
    var igual = function (x) { return !x.flex && x.de === f.de && x.para === f.para && x.ida === f.ida && x.volta === f.volta && x.direto === f.direto && pessoas_(x.pessoas) === f.pessoas; };
    l = l.filter(function (x) { return !igual(x); });
    if (l.length >= PRECO_MAX_) throw apiError_('BAD_REQUEST', 'Já são ' + PRECO_MAX_ + ' avisos de preço. Apague um para criar outro.');
    var atual = preco_(params.atual);
    l.push({ id: Utilities.getUuid().slice(0, 8), de: f.de, para: f.para, ida: f.ida, volta: f.volta, direto: f.direto, pessoas: f.pessoas, cidade: f.cidade, max: max,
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

/** "Já comprei" (ou voltar a conferir). O histórico fica. */
function handlePrecoComprado_(params, email) {
  var id = str_(params.id), sim = params.comprado !== false;
  var l = mudarAlvos_(function (l) { l.forEach(function (x) { if (x.id === id) { if (sim) { x.comprado = agoraIso_(); delete x.pausado; } else { delete x.comprado; x.avisado = 0; } } }); return l; });
  audit_(email, 'preco.comprado', id + (sim ? '' : ' (voltou a conferir)'));
  return { precos: l };
}

/** Pausar ou retomar: pausado não confere, não avisa e não gasta busca. O histórico fica. Ao retomar, confere na próxima rodada se já passou do prazo. */
function handlePrecoPausar_(params, email) {
  var id = str_(params.id), sim = params.pausado !== false;
  var l = mudarAlvos_(function (l) { l.forEach(function (x) { if (x.id === id) { if (sim) x.pausado = agoraIso_(); else delete x.pausado; } }); return l; });
  audit_(email, 'preco.pausar', id + (sim ? '' : ' (retomou)'));
  return { precos: l };
}

/** Não está em conferência: comprado ou pausado. */
function parado_(x) { return !!(x.comprado || x.pausado); }

var COLS_PRECOS = ['quando', 'id', 'rota', 'preco', 'ida', 'volta', 'antes', 'menor_visto'];

/** O menor preço já visto: { preco, quando, ida, volta }. Quem foi criado antes desta conta começa pelo último preço. */
function menorVisto_(x) {
  if (x.menor && x.menor.preco) return x.menor;
  if (!x.preco || !x.quando) return null;
  var p = x.melhor || x.mais || { ida: x.ida, volta: x.volta };
  return { preco: x.preco, quando: x.quando, ida: p.ida, volta: p.volta };
}

/** Guarda o preço desta conferência: só escreve se mudou. Devolve { menor, reg } para o aviso. */
function anotarPreco_(x, p, quando) {
  var menor = menorVisto_(x), reg = x.reg || (x.preco && x.quando ? [[x.quando, x.preco]] : []);
  if (!p || !p.preco) return { menor: menor, reg: reg };
  if (!menor || p.preco < menor.preco) menor = { preco: p.preco, quando: quando, ida: p.ida, volta: p.volta };
  var antes = reg.length ? reg[reg.length - 1][1] : null;
  if (p.preco !== antes) {
    reg = reg.concat([[quando, p.preco]]).slice(-10); // no app, as últimas; na planilha, todas
    try {
      aba_('Precos', COLS_PRECOS).appendRow([quando, x.id, x.de + '-' + x.para, p.preco, p.ida || '', p.volta || '', antes || '', menor.preco].map(seguro_));
    } catch (e) { console.warn('Precos: ' + e.message); }
  }
  return { menor: menor, reg: reg };
}

/** "28/12 às 17:32", na hora de casa. */
function diaHora_(iso) { var d = new Date(iso); return dataBr_(Utilities.formatDate(d, TZ, 'yyyy-MM-dd')) + ' às ' + Utilities.formatDate(d, TZ, 'HH:mm'); }

function reais_(n) { return 'R$ ' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }

/** Roda no monitor (de hora em hora): confere no máximo um aviso vencido por vez. Devolve os avisos. */
function vigiaPrecos_(agora) {
  var hoje = Utilities.formatDate(new Date(agora), TZ, 'yyyy-MM-dd');
  var l = lerAlvos_();
  if (!l.length || !propsScript_().getProperty('SERPAPI_KEY')) return [];
  // Monitoramento sem data (ida vazia) não vence.
  if (l.some(function (x) { return x.ida && x.ida <= hoje; })) l = mudarAlvos_(function (t) { return t.filter(function (x) { return !x.ida || x.ida > hoje; }); });
  var hora = Number(Utilities.formatDate(new Date(agora), TZ, 'HH:mm').slice(0, 2));
  if (hora < 8 || hora > 21) return []; // ninguém quer aviso de preço de madrugada
  var cota = usoPassagens_(), livres = cota.limite - cota.usadas, cada = diasFlex_(l);
  var x = l.filter(function (y) {
    if (parado_(y)) return false;
    if (y.flex && (!janelaFlex_(y, hoje) || livres - duracoesFlex_(y).length < FLEX_.folga)) return false;
    if (y.flex && y.quando && !y.preco && !y.semCal && !y.falha) return true; // calendário veio vazio: já tenta por datas
    return !y.quando || agora - Date.parse(y.quando) >= (y.flex ? cada : PRECO_DIAS_) * 864e5 - 1800e3;
  })[0];
  if (!x) return [];
  var r, avisos = [], atualiza = function (campos) {
    mudarAlvos_(function (t) { t.forEach(function (y) { if (y.id === x.id) Object.keys(campos).forEach(function (k) { y[k] = campos[k]; }); }); return t; });
  };
  if (x.flex) {
    try { r = conferirFlex_(x, hoje, new Date(agora).toISOString()); } catch (e) {
      atualiza({ quando: new Date(agora - (cada - 1) * 864e5).toISOString(), falha: str_(e.message).slice(0, 120) }); // tenta de novo amanhã
      registrarSync_('precos', false, e.message);
      return [];
    }
    r.campos.quando = new Date(agora).toISOString(); r.campos.falha = '';
    atualiza(r.campos);
    registrarSync_('precos', true, 'monitorou ' + x.de + '-' + x.para + (r.avisos.length ? ', 1 aviso' : ''), true);
    return r.avisos;
  }
  try { r = buscarRota_(x); } catch (e) {
    atualiza({ quando: new Date(agora - (PRECO_DIAS_ - 1) * 864e5).toISOString() }); // tenta de novo amanhã
    registrarSync_('precos', false, e.message);
    return [];
  }
  var menor = r.itens.length ? r.itens[0].preco : null, avisado = Number(x.avisado) || 0, quando = new Date(agora).toISOString();
  var antes = menorVisto_(x), nota = anotarPreco_(x, { preco: menor, ida: x.ida, volta: x.volta }, quando);
  if (menor && menor <= x.max && (!avisado || menor < avisado)) {
    avisos.push({ quando: agoraIso_(), id: '', voo: '', tipo: 'preco', fonte: 'google flights',
      mensagem: x.de + ' → ' + x.para + ', ' + dataBr_(x.ida) + (x.volta ? ' a ' + dataBr_(x.volta) : '') + ': ' + reais_(menor) + ' por pessoa' + (pessoas_(x.pessoas) > 1 ? ', com 2 lugares' : '') + ' (seu limite: ' + reais_(x.max) + ').'
        + recorde_(antes, menor) + ' Confira logo, o preço muda.' });
    avisado = menor;
  } else if (menor && menor > x.max) avisado = 0;
  atualiza({ quando: quando, preco: menor, avisado: avisado, menor: nota.menor, reg: nota.reg });
  registrarSync_('precos', true, 'conferiu 1 preço' + (avisos.length ? ', 1 aviso' : ''), true);
  return avisos;
}

// ---------- Monitorar um destino (datas flexíveis) ----------
// Destino, quantos dias e, se quiser, a janela de saída. Uma busca do calendário de preços traz a
// janela inteira para uma duração; então cada conferência gasta uma busca por duração (de 5 a 7 dias,
// mais as 2 extras = 5). Achou preço bom, confirma com uma busca normal antes de avisar.
// Mora na mesma lista dos avisos de preço (PRECO_ALVOS), com flex: 1. Avisa quando chega ao valor
// máximo (sem valor, 20% abaixo do comum nas últimas conferências) e toda vez que bate o menor já visto.

var FLEX_ = {
  extra: 2,        // olha até 2 dias além do máximo: só aparece se for bem mais barato
  janela: 180,     // sem datas: saídas dos próximos 6 meses (o calendário aceita até 200 dias)
  inicio: 15,      // ... a partir de 15 dias à frente
  horizonte: 330,  // as companhias vendem até uns 11 meses à frente
  verba: 110,      // buscas por mês para os monitoramentos, somados
  folga: 40,       // buscas que ficam guardadas para as consultas de vocês
  minimo: 5,       // conferências antes de o app saber o que é barato
};
// O calendário recebe um aeroporto ou a cidade. Nova York vai pela cidade (JFK, Newark e LaGuardia).
var CIDADE_FLEX_ = { JFK: '/m/02_286', EWR: '/m/02_286', LGA: '/m/02_286' };
function destinoFlex_(cod) { return CIDADE_FLEX_[cod] || cod; }

function salvarFlex_(params, email) {
  var hoje = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var x = { flex: 1, de: iata3_(params.de), para: iata3_(params.para), sai1: diaIso_(params.sai1), ida: diaIso_(params.sai2), volta: '',
    dmin: Math.round(Number(params.dmin)), dmax: Math.round(Number(params.dmax)), direto: params.direto === true, pessoas: pessoas_(params.pessoas), max: Math.round(Number(params.max) || 0) };
  if (!x.de || !x.para || destinoFlex_(x.de) === destinoFlex_(x.para)) throw apiError_('BAD_REQUEST', 'Escolha a origem e o destino.');
  if (!x.sai1 !== !x.ida) throw apiError_('BAD_REQUEST', 'Preencha as duas datas de saída, ou nenhuma.');
  if (x.ida && (x.ida < x.sai1 || x.ida <= hoje)) throw apiError_('BAD_REQUEST', 'Confira as datas de saída.');
  if (x.ida && diasEntre_(x.sai1, x.ida) > FLEX_.janela) throw apiError_('BAD_REQUEST', 'A janela de saída vai até 6 meses.');
  if (!(x.dmin >= 2 && x.dmax >= x.dmin && x.dmax <= 30 && x.dmax - x.dmin <= 4)) throw apiError_('BAD_REQUEST', 'Dias de viagem: de 2 a 30, com até 4 de diferença.');
  if (x.max && !(x.max >= 50 && x.max <= 100000)) throw apiError_('BAD_REQUEST', 'Informe o valor máximo por pessoa, ou deixe vazio.');
  var chave = function (y) { return [y.de, y.para, y.sai1, y.ida, y.dmin, y.dmax, y.direto, y.pessoas].join(); };
  var l = mudarAlvos_(function (l) {
    var igual = l.filter(function (y) { return y.flex && chave(y) === chave(x); })[0];
    if (igual) { igual.max = x.max; igual.avisado = 0; delete igual.pausado; return l; } // mesmo monitoramento: só troca o valor, sem perder o que já viu
    if (l.length >= PRECO_MAX_) throw apiError_('BAD_REQUEST', 'Já são ' + PRECO_MAX_ + ' avisos de preço. Apague um para criar outro.');
    x.id = Utilities.getUuid().slice(0, 8); x.preco = null; x.quando = ''; x.avisado = 0; x.hist = [];
    l.push(x);
    return l;
  });
  // Primeira conferência na hora, para quem criou já ver o preço. Se falhar, fica para o monitor.
  var novo = l.filter(function (y) { return y.id && y.id === x.id; })[0], cota = usoPassagens_();
  if (novo && propsScript_().getProperty('SERPAPI_KEY') && janelaFlex_(novo, hoje) && cota.limite - cota.usadas - duracoesFlex_(novo).length >= FLEX_.folga) {
    try {
      var agora = agoraIso_(), r = conferirFlex_(novo, hoje, agora);
      r.campos.quando = agora;
      l = mudarAlvos_(function (t) { t.forEach(function (y) { if (y.id === novo.id) Object.keys(r.campos).forEach(function (k) { y[k] = r.campos[k]; }); }); return t; });
      registrarSync_('precos', true, 'monitorou ' + x.de + '-' + x.para, true);
    } catch (e) { console.warn('Monitorar: ' + e.message); registrarSync_('precos', false, e.message); }
  }
  audit_(email, 'preco.monitorar', x.de + '-' + x.para + ' ' + x.dmin + ' a ' + x.dmax + ' dias' + (x.max ? ' até R$ ' + x.max : ''));
  return { precos: l };
}

/**
 * Monitoramento pedido pela planilha: uma linha na aba "Pedidos" (de, para, dmin, dmax; o resto é opcional)
 * vira um monitoramento na próxima rodada, com as mesmas conferências de quem cria no app. Só quem edita a
 * planilha consegue pedir. A situação é escrita na própria linha, e linha com situação não roda de novo.
 */
var COLS_PEDIDOS = ['de', 'para', 'dmin', 'dmax', 'sai1', 'sai2', 'pessoas', 'direto', 'max', 'situacao'];
function lerPedidos_() {
  var sh = planilha_().getSheetByName('Pedidos');
  if (!sh || sh.getLastRow() < 2) return 0;
  var feitos = 0, n = COLS_PEDIDOS.length, linhas = sh.getRange(2, 1, Math.min(sh.getLastRow() - 1, 50), n).getValues();
  linhas.forEach(function (l, i) {
    var x = {};
    COLS_PEDIDOS.forEach(function (c, j) { x[c] = str_(l[j]).trim(); });
    var marca = function (t) { if (t !== x.situacao) sh.getRange(i + 2, n, 1, 1).setValues([[seguro_(t)]]); };
    if (/^criado/.test(x.situacao)) { marca(situacaoPedido_(x)); return; } // acompanha: último preço ou o motivo de não ter
    if (x.situacao || !x.de || !x.para) return;
    marca('criando');
    try {
      salvarFlex_({ flex: true, de: x.de, para: x.para, dmin: x.dmin, dmax: x.dmax || x.dmin, sai1: x.sai1, sai2: x.sai2, pessoas: x.pessoas, direto: x.direto === 'sim', max: x.max }, 'planilha');
      x.situacao = 'criando'; marca('criado em ' + agoraIso_()); feitos += 1;
    } catch (e) { marca('erro: ' + e.message); }
  });
  return feitos;
}

/** "criado em …; conferido em …: R$ 1.780" / ": sem preço nessas datas" / ": falhou (motivo)". Não gasta busca. */
function situacaoPedido_(x) {
  var y = lerAlvos_().filter(function (a) { return a.flex && a.de === iata3_(x.de) && a.para === iata3_(x.para) && a.dmin === Number(x.dmin) && a.dmax === Number(x.dmax || x.dmin); })[0];
  var base = x.situacao.split(';')[0];
  if (!y) return base + '; apagado no app';
  return base + '; ' + (y.pausado ? 'pausado; ' : '') + (!y.quando ? 'ainda não conferido' : y.falha ? 'falhou: ' + y.falha : 'conferido em ' + y.quando + ': ' + (y.preco ? reais_(y.preco) : 'sem preço nessas datas'));
}

function duracoesFlex_(x) { var out = []; for (var d = x.dmin; d <= x.dmax + FLEX_.extra; d++) out.push(d); return out; }

/** De quantos em quantos dias conferir, para todos caberem na verba do mês (no mínimo 2). */
function diasFlex_(l) {
  var custo = l.filter(function (x) { return x.flex && !parado_(x); }).reduce(function (s, x) { return s + duracoesFlex_(x).length; }, 0);
  return Math.max(2, Math.ceil(custo * 30 / FLEX_.verba));
}

/** Saídas que já dá para pesquisar: { de, ate }; null enquanto as companhias ainda não vendem. */
function janelaFlex_(x, hoje) {
  var de = x.sai1 || somarDias_(hoje, FLEX_.inicio), ate = x.ida || somarDias_(hoje, FLEX_.inicio + FLEX_.janela);
  var lim = somarDias_(hoje, FLEX_.horizonte - x.dmin);
  if (de <= hoje) de = somarDias_(hoje, 1);
  if (ate > lim) ate = lim;
  return de > ate ? null : { de: de, ate: ate };
}

/** O pedido do calendário de preços para uma duração. */
function pedidoFlex_(x, j, dias) {
  var q = { engine: 'google_flights_calendar', departure_id: destinoFlex_(x.de), arrival_id: destinoFlex_(x.para), type: '1', adults: '1',
    date_range_start: j.de, date_range_end: j.ate, round_trip_days: String(dias) };
  if (x.direto) q.stops = '1';
  return q;
}

/** Preços do calendário: [{ ida, volta, preco, dias }], do mais barato para o mais caro (por pessoa). */
function calendarioFlex_(r, j, dias) {
  return (r.prices || []).map(function (p) {
    return { ida: diaIso_(p.outbound_date), volta: diaIso_(p.return_date), preco: preco_(p.price), dias: dias };
  }).filter(function (p) { return p.preco && p.ida >= j.de && p.ida <= j.ate && diasEntre_(p.ida, p.volta) === dias; })
    .sort(function (a, b) { return a.preco - b.preco; });
}

function mediana_(l) { var s = l.slice().sort(function (a, b) { return a - b; }); return s.length ? s[Math.floor(s.length / 2)] : 0; }

/** " É o menor preço já visto. Antes: R$ 8.972, em 28/12 às 17:32." ou vazio. */
function recorde_(antes, preco) {
  return antes && preco < antes.preco ? ' É o menor preço já visto. Antes: ' + reais_(antes.preco) + ', em ' + diaHora_(antes.quando) + '.' : '';
}

/**
 * Rota que o calendário do Google não cobre (cidade pequena, como POA → PTO em 01/01/2027: 5 buscas, tudo vazio).
 * Aí confere por datas, com buscas normais e o mesmo gasto: a melhor data já conhecida e outras, em rodízio,
 * espalhadas pela janela inteira e pelos dias da semana. Devolve { achados, vez (posição do rodízio) }.
 */
function porDatasFlex_(x, j, hoje) {
  var n = duracoesFlex_(x).length, vez = Number(x.vez) || 0, span = diasEntre_(j.de, j.ate) + 1, datas = [], tem = {};
  var poe = function (ida, dias) { var k = ida + dias; if (!tem[k]) { tem[k] = 1; datas.push({ ida: ida, volta: somarDias_(ida, dias), dias: dias }); } };
  var m = x.melhor || null;
  if (m && m.ida > hoje && m.ida >= (x.sai1 || '') && m.ida <= j.ate) poe(m.ida, m.dias);
  for (var i = 0; datas.length < n && i < n * 4; i++, vez++) poe(somarDias_(j.de, (vez * 37) % span), x.dmin + vez % (x.dmax - x.dmin + 1));
  var rota = function (p) { return { de: x.de, para: x.para, cidade: true, ida: p.ida, volta: p.volta, direto: x.direto, pessoas: x.pessoas }; };
  var rs = serpapiTodas_(datas.map(function (p) { return pedidoRota_(rota(p)); })), achados = [];
  datas.forEach(function (p, k) {
    var v = lerRota_(rs[k], rota(p)).itens[0];
    if (v) achados.push({ ida: p.ida, volta: p.volta, dias: p.dias, preco: v.preco, cia: v.cias.join(', ') });
  });
  achados.sort(function (a, b) { return a.preco - b.preco; });
  return { achados: achados, vez: vez };
}

/** O calendário já veio vazio há menos de 30 dias? Então nem pergunta (depois disso, tenta de novo). */
function semCalendario_(x, quando) {
  if (x.semCal) return Date.parse(quando) - Date.parse(x.semCal) < 30 * 864e5;
  return !!(x.quando && !x.preco && !x.falha);
}

/** Confere um monitoramento. Devolve { campos (para guardar), avisos }. */
function conferirFlex_(x, hoje, quando) {
  var j = janelaFlex_(x, hoje), melhor = null, mais = null;
  var sem = semCalendario_(x, quando), semCal = sem ? x.semCal || quando : '', vez = Number(x.vez) || 0;
  var ds = sem ? [] : duracoesFlex_(x), respostas = sem ? [] : serpapiTodas_(ds.map(function (d) { return pedidoFlex_(x, j, d); }));
  ds.forEach(function (d, i) {
    var p = calendarioFlex_(respostas[i], j, d)[0];
    if (!p) return;
    if (d <= x.dmax) { if (!melhor || p.preco < melhor.preco) melhor = p; } else if (!mais || p.preco < mais.preco) mais = p;
  });
  if (!melhor && !mais) {
    var pd = porDatasFlex_(x, j, hoje);
    melhor = pd.achados[0] || null; vez = pd.vez; semCal = semCal || quando;
  }
  if (melhor && mais && mais.preco > melhor.preco * 0.9) mais = null; // dias a mais só se compensar mesmo (10%)
  var hist = (x.hist || []).slice(-19), topo = melhor || mais, antes = menorVisto_(x);
  var costuma = hist.length >= FLEX_.minimo ? mediana_(hist) : 0;
  var limite = x.max || Math.round(costuma * 0.8), avisado = Number(x.avisado) || 0;
  var c = [melhor, mais].filter(function (p) { return p && p.preco <= limite; })[0];
  if (c && avisado && c.preco >= avisado * 0.97) c = null; // já avisou por este valor
  var bateu = topo && antes && topo.preco < antes.preco;
  var alvo = bateu ? topo : c, avisos = [];
  if (alvo) {
    // O calendário pode estar atrasado: confirma o preço de verdade, já com o número de pessoas.
    var v = null;
    if (semCal) v = { preco: alvo.preco, cias: [alvo.cia], para: x.para }; // por datas, o preço já é o da busca normal
    else try { v = buscarRota_({ de: x.de, para: x.para, cidade: true, ida: alvo.ida, volta: alvo.volta, direto: x.direto, pessoas: x.pessoas }).itens[0]; } catch (e) { console.warn('Monitorar: ' + e.message); }
    if (v) { alvo.preco = v.preco; alvo.cia = v.cias.join(', '); }
    var noLimite = limite && alvo.preco <= limite * 1.03 && (!avisado || alvo.preco < avisado * 0.97), recorde = antes && alvo === topo && alvo.preco < antes.preco;
    if (noLimite || recorde) {
      var trecho = function (p) { return p.dias + ' dias, de ' + dataBr_(p.ida) + ' a ' + dataBr_(p.volta); };
      var ref = noLimite && x.max ? 'seu limite: ' + reais_(x.max) : costuma ? 'costuma custar ' + reais_(costuma) : '';
      avisado = alvo.preco;
      avisos.push({ quando: agoraIso_(), id: '', voo: '', tipo: 'preco', fonte: 'google flights',
        mensagem: x.de + ' → ' + (v ? v.para : x.para) + ', ' + trecho(alvo) + ': ' + reais_(alvo.preco) + ' por pessoa' + (v && x.pessoas > 1 ? ', com 2 lugares' : '') + (alvo.cia ? ', ' + alvo.cia : '')
          + (ref ? ' (' + ref + ')' : '') + '.' + (recorde ? recorde_(antes, alvo.preco) : '')
          + (mais && alvo !== mais ? ' Ficando ' + trecho(mais) + ', sai por ' + reais_(mais.preco) + '.' : '') + ' Confira logo, o preço muda.' });
    }
  } else if (![melhor, mais].some(function (p) { return p && p.preco <= limite; })) avisado = 0; // saiu do limite: a próxima queda avisa de novo
  var nota = anotarPreco_(x, topo, quando);
  return { campos: { preco: topo ? topo.preco : null, melhor: melhor, mais: mais, hist: topo ? hist.concat(topo.preco) : hist, costuma: costuma, avisado: avisado, menor: nota.menor, reg: nota.reg, semCal: semCal, vez: vez }, avisos: avisos };
}
