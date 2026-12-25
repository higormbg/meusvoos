/**
 * Câmbio da viagem (euro, dólar...), pelo Frankfurter: grátis, sem chave, taxas de bancos centrais,
 * uma por dia. É a cotação comercial; no cartão e na casa de câmbio entram imposto e margem.
 * O aviso confere uma vez por dia e só fala quando a moeda chega no valor (e de novo se cair mais 2%).
 */

var CAMBIO_MAX_ = 3;

function moeda3_(m) { m = str_(m).trim().toUpperCase(); return /^[A-Z]{3}$/.test(m) && m !== 'BRL' ? m : ''; }

/** { moeda, hoje, data, min, max } dos últimos 30 dias, em reais. Cache de 6 h. */
function cambio_(moeda) {
  var cache = CacheService.getScriptCache(), k = 'cambio:' + moeda, g = cache.get(k);
  if (g) return JSON.parse(g);
  var de = Utilities.formatDate(new Date(Date.now() - 30 * 864e5), TZ, 'yyyy-MM-dd'), l;
  try {
    var res = UrlFetchApp.fetch('https://api.frankfurter.dev/v2/rates?base=' + moeda + '&quotes=BRL&from=' + de, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('código ' + res.getResponseCode());
    l = JSON.parse(res.getContentText()).filter(function (x) { return x.quote === 'BRL' && Number(x.rate) > 0; });
    if (!l.length) throw new Error('sem cotação');
  } catch (e) { throw apiError_('UNAVAILABLE', 'A cotação não respondeu (' + e.message + ').'); }
  l.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  var v = l.map(function (x) { return Number(x.rate); });
  var r = { moeda: moeda, hoje: v[v.length - 1], data: diaIso_(l[l.length - 1].date), min: Math.min.apply(null, v), max: Math.max.apply(null, v) };
  cache.put(k, JSON.stringify(r), 21600);
  return r;
}

function lerCambio_() {
  try { var l = JSON.parse(propsScript_().getProperty('CAMBIO_ALVOS') || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; }
}
function mudarCambio_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try { var l = fn(lerCambio_()); propsScript_().setProperty('CAMBIO_ALVOS', JSON.stringify(l)); return l; } finally { lock.releaseLock(); }
}

function handleCambioVer_(params) {
  var m = moeda3_(params.moeda);
  if (!m) throw apiError_('BAD_REQUEST', 'Moeda inválida.');
  return cambio_(m);
}

/** Um aviso por moeda, até o dia da viagem: { moeda, max, ate }. */
function handleCambioSalvar_(params, email) {
  var m = moeda3_(params.moeda), max = Math.round(Number(params.max) * 100) / 100, ate = diaIso_(params.ate);
  if (!m || !ate) throw apiError_('BAD_REQUEST', 'Moeda ou data inválida.');
  if (!(max > 0 && max < 1000)) throw apiError_('BAD_REQUEST', 'Informe o valor em reais, por exemplo 5,80.');
  var hoje = cambio_(m).hoje;
  var l = mudarCambio_(function (l) {
    l = l.filter(function (x) { return x.moeda !== m; });
    if (l.length >= CAMBIO_MAX_) throw apiError_('BAD_REQUEST', 'Já são ' + CAMBIO_MAX_ + ' avisos de câmbio.');
    l.push({ moeda: m, max: max, ate: ate, avisado: hoje <= max ? hoje : 0 });
    return l;
  });
  audit_(email, 'cambio.salvar', m + ' até ' + max);
  return { cambio: l };
}

function handleCambioExcluir_(params, email) {
  var m = moeda3_(params.moeda);
  var l = mudarCambio_(function (l) { return l.filter(function (x) { return x.moeda !== m; }); });
  audit_(email, 'cambio.excluir', m);
  return { cambio: l };
}

function valorBr_(n) { return 'R$ ' + Number(n).toFixed(2).replace('.', ','); }

/** Pelo monitor: uma vez por dia, a partir das 10h. */
function vigiaCambio_(agora) {
  var l = lerCambio_();
  if (!l.length) return [];
  var p = propsScript_(), hoje = Utilities.formatDate(new Date(agora), TZ, 'yyyy-MM-dd');
  if (Number(Utilities.formatDate(new Date(agora), TZ, 'HH:mm').slice(0, 2)) < 10 || p.getProperty('CAMBIO_DIA') === hoje) return [];
  p.setProperty('CAMBIO_DIA', hoje);
  var avisos = [], novo = {}, erro = '';
  l.forEach(function (x) {
    if (x.ate < hoje) return;
    try {
      var c = cambio_(x.moeda), avisado = Number(x.avisado) || 0;
      if (c.hoje <= x.max && (!avisado || c.hoje < avisado * 0.98)) {
        avisos.push({ quando: agoraIso_(), id: '', voo: '', tipo: 'cambio', fonte: 'cambio',
          mensagem: x.moeda + ' chegou a ' + valorBr_(c.hoje) + ' (seu limite: ' + valorBr_(x.max) + '). É a cotação comercial.' });
        avisado = c.hoje;
      } else if (c.hoje > x.max) avisado = 0;
      novo[x.moeda] = avisado;
    } catch (e) { erro = e.message; }
  });
  mudarCambio_(function (t) {
    t = t.filter(function (x) { return x.ate >= hoje; });
    t.forEach(function (x) { if (novo[x.moeda] !== undefined) x.avisado = novo[x.moeda]; });
    return t;
  });
  registrarSync_('cambio', !erro, erro || 'cotação conferida', avisos.length > 0);
  return avisos;
}
