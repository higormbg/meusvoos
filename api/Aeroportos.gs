/**
 * Aeroportos no servidor: país e fuso de cada código IATA.
 * A fonte é a mesma base do app (data/aeroportos.json no GitHub Pages). O script baixa uma vez,
 * guarda uma versão compacta no cache por 6 h e, se a rede falhar, segue com o que conhece.
 * Usado para: validar códigos lidos nos e-mails, saber se o voo é internacional (lembretes)
 * e pôr a hora certa de cada aeroporto na agenda.
 */

var AEROPORTOS_MEM_ = null;

/** { 'POA': ['BR', 'America/Sao_Paulo'], ... } */
function aeroportos_() {
  if (AEROPORTOS_MEM_) return AEROPORTOS_MEM_;
  var cache = null;
  try { cache = CacheService.getScriptCache(); } catch (e) { cache = null; }
  var compacto = cache ? cache.get('AEROPORTOS_V1') : null;
  if (!compacto) {
    try {
      var r = UrlFetchApp.fetch(APP_URL + 'data/aeroportos.json', { muteHttpExceptions: true, followRedirects: true });
      if (r.getResponseCode() === 200) {
        compacto = compactarAeroportos_(JSON.parse(r.getContentText()));
        if (cache && compacto.length < 99000) cache.put('AEROPORTOS_V1', compacto, 21600);
      }
    } catch (e) {
      console.warn('Aeroportos: ' + e);
    }
  }
  AEROPORTOS_MEM_ = compacto ? expandirAeroportos_(compacto) : {};
  return AEROPORTOS_MEM_;
}

/** Base do app → "fuso1|fuso2…\nAAA PF 0\nAAC EG 1…" (cabe numa chave de cache). */
function compactarAeroportos_(base) {
  var fusos = [], idx = {}, linhas = [];
  Object.keys(base).forEach(function (cod) {
    var a = base[cod];
    if (!/^[A-Z]{3}$/.test(cod) || !a) return;
    var tz = str_(a[5]);
    if (!(tz in idx)) { idx[tz] = fusos.length; fusos.push(tz); }
    linhas.push(cod + ' ' + str_(a[2]) + ' ' + idx[tz]);
  });
  return fusos.join('|') + '\n' + linhas.join('\n');
}

function expandirAeroportos_(txt) {
  var partes = txt.split('\n');
  var fusos = partes.shift().split('|');
  var out = {};
  partes.forEach(function (l) { var x = l.split(' '); if (x.length === 3) out[x[0]] = [x[1], fusos[Number(x[2])] || '']; });
  return out;
}

function paisDe_(cod) { var a = aeroportos_()[str_(cod)]; return a ? a[0] : ''; }
function fusoDe_(cod) { var a = aeroportos_()[str_(cod)]; return a ? a[1] : ''; }
function aeroportoExiste_(cod) { return !!aeroportos_()[str_(cod)]; }

/** Voo internacional: países diferentes nas duas pontas (sem dado, trata como nacional). */
function internacional_(v) {
  var a = paisDe_(v.origem), b = paisDe_(v.destino);
  return !!(a && b && a !== b);
}
