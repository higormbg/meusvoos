/**
 * Avião em tempo real, pelo sinal que ele mesmo transmite (ADS-B), captado por antenas de voluntários
 * e publicado em adsb.fi: grátis, sem chave, uso pessoal, 1 consulta por segundo, com crédito e link.
 * Se falhar, tenta o adsb.lol (que costuma recusar consultas saídas do Google, por isso é o reserva).
 * Não gasta a cota da API de voos.
 *
 * Só consulta com o app (ou o link da família) aberto e o voo em horário de estar no ar; a resposta
 * vale 45 s para todos. No meio do oceano não há antena: aí o app segue estimando pela rota.
 * Para fora vai só o número do voo ou a matrícula do avião.
 */


/** Código da companhia na passagem (IATA) → no rádio (ICAO). A LATAM voa com mais de um. */
var ICAO_CIA_ = {
  LA: ['TAM', 'LAN'], JJ: ['TAM'], G3: ['GLO'], AD: ['AZU'], CM: ['CMP'], AV: ['AVA'], AR: ['ARG'], H2: ['SKU'], JA: ['JAT'],
  AA: ['AAL'], DL: ['DAL'], UA: ['UAL'], B6: ['JBU'], WN: ['SWA'], NK: ['NKS'], AC: ['ACA'], AM: ['AMX'],
  TP: ['TAP'], IB: ['IBE'], UX: ['AEA'], VY: ['VLG'], AF: ['AFR'], KL: ['KLM'], LH: ['DLH'], LX: ['SWR'], AZ: ['ITY'], BA: ['BAW'],
  FR: ['RYR'], U2: ['EZY'], W6: ['WZZ'], TK: ['THY'], EK: ['UAE'], QR: ['QTR'], ET: ['ETH'], EI: ['EIN'], OS: ['AUA'], SN: ['BEL'], SK: ['SAS'], AY: ['FIN'], A3: ['AEE'],
};

/** "LA 9001" → ["TAM9001", "LAN9001"]. */
function indicativos_(voo) {
  var m = /^([A-Z0-9]{2})\s*0*(\d{1,4})$/.exec(str_(voo).trim().toUpperCase());
  return m && ICAO_CIA_[m[1]] ? ICAO_CIA_[m[1]].map(function (c) { return c + m[2]; }) : [];
}

/** O serviço aceita 1 consulta por segundo. O globo, o mapa e o celular do outro pedem ao mesmo tempo: a fila vale para todos. */
function vezAdsb_() {
  var cache = CacheService.getScriptCache(), agora = Date.now(), vez = Math.max(agora, Number(cache.get('adsb:vez')) || 0);
  cache.put('adsb:vez', String(vez + 1200), 30);
  if (vez > agora) Utilities.sleep(Math.min(vez - agora, 6000));
}

/** Consulta { callsign/X | registration/X | lat/A/lon/B/dist/N } e devolve a lista de aviões. */
function adsb_(caminho) {
  var fi = 'https://opendata.adsb.fi/api/' + (/^lat/.test(caminho) ? 'v3/' : 'v2/') + caminho;
  var urls = [fi, fi, 'https://api.adsb.lol/v2/' + caminho], erro = '', limite = false; // a segunda vez, só se foi o limite por segundo
  for (var i = 0; i < urls.length; i++) {
    if (i === 1 && !limite) continue;
    try {
      if (i === 1) Utilities.sleep(800);
      if (i < 2) vezAdsb_();
      var res = UrlFetchApp.fetch(urls[i], { muteHttpExceptions: true, headers: { 'User-Agent': 'MeusVoos (+https://github.com/higormbg/meusvoos)' } });
      var c = res.getResponseCode();
      if (c === 200) return JSON.parse(res.getContentText()).ac || [];
      if (c === 404) return [];
      limite = c === 429;
      erro = erro || (c === 429 ? 'limite do serviço por agora' : 'o serviço respondeu ' + c);
    } catch (e) { erro = erro || e.message; }
  }
  throw new Error(erro);
}

/** Resposta do serviço → posição no formato do app (metros e km/h), ou null (no chão, sinal velho). */
function posicaoAdsb_(ac, agora) {
  for (var i = 0; i < ac.length; i++) {
    var a = ac[i], idade = Number(a.seen_pos) || 0;
    if (typeof a.lat !== 'number' || typeof a.lon !== 'number' || a.alt_baro === 'ground' || idade > 300) continue;
    return { lat: a.lat, lon: a.lon, alt: Math.round((Number(a.alt_baro) || Number(a.alt_geom) || 0) * 0.3048), vel: Math.round((Number(a.gs) || 0) * 1.852),
      dir: Math.round(Number(a.track) || 0), quando: new Date(agora - idade * 1000).toISOString(), fonte: 'adsb', reg: limpo_(a.r, 10), tipo: limpo_(a.t, 6), sinal: limpo_(a.flight, 10) };
  }
  return null;
}

/** Avião transmitindo do chão (taxiando depois do pouso): { lat, lon, quando } ou null. */
function noChaoAdsb_(ac, agora) {
  for (var i = 0; i < ac.length; i++) {
    var a = ac[i], idade = Number(a.seen_pos) || 0;
    if (typeof a.lat === 'number' && typeof a.lon === 'number' && a.alt_baro === 'ground' && idade <= 300) return { lat: a.lat, lon: a.lon, quando: new Date(agora - idade * 1000).toISOString() };
  }
  return null;
}

/** Minutos até pousar, pela distância que falta: descida mais lenta e cruzeiro a 800 km/h. Igual a restanteMin (dados.js). */
function restanteMin_(km) { return (km <= 150 ? km / 400 * 60 : 22.5 + (km - 150) / 800 * 60) + 2; }

/** Hora do pouso (ms) pela posição real do avião; sem sinal agora, a última conta (até 6 h); 0 = não sei. */
function etaPeloSinal_(v, agora) {
  if (!v.real_partida || v.real_chegada) return 0;
  var cache = CacheService.getScriptCache(), k = 'eta:' + v.id, p = posicaoAoVivo_(v, agora), d = p && coordDe_(v.destino);
  if (!d) return Number(cache.get(k)) || 0;
  var eta = Date.parse(p.quando) + Math.round(restanteMin_(distKm_([p.lat, p.lon], d)) * 60000);
  cache.put(k, String(eta), 21600);
  return eta;
}

/** O avião já está no chão do destino? Devolve a hora em que foi visto lá (o pouso foi um pouco antes), ou ''. */
function pousoPeloSinal_(v, agora) {
  if (agora < chegadaPrevistaMs_(v) - 45 * 60000) return ''; // cedo demais: nem pergunta
  if (posicaoAoVivo_(v, agora)) return '';
  var g = CacheService.getScriptCache().get('chao:' + v.id), c = g ? JSON.parse(g) : null, d = c && coordDe_(v.destino);
  return d && distKm_([c.lat, c.lon], d) < 8 ? c.quando : '';
}

/** O voo pode estar no ar agora? (de 15 min antes da partida até 3 h depois da chegada prevista) */
function podeEstarNoAr_(v, agora) {
  return v.status !== 'cancelado' && v.status !== 'realizado' && !v.real_chegada
    && agora > partidaMs_(v) - 15 * 60000 && agora < chegadaPrevistaMs_(v) + 3 * 3600e3;
}

/** Achado pela matrícula: é este voo, ou o avião ainda está fazendo o anterior? */
function mesmoVoo_(sinal, v) {
  var n = /(\d+)$/.exec(str_(v.voo)), s = /^[A-Z]{3}0*(\d+)$/.exec(str_(sinal));
  if (s) return !!n && s[1] === String(Number(n[1]));
  return !!v.real_partida; // código com letras (ou vazio): só vale se a decolagem já foi confirmada
}

/** Posição ao vivo de um voo, ou null. Cache de 45 s; sem achar, espera 3 min; com erro, 10 min. */
function posicaoAoVivo_(v, agora) {
  agora = agora || Date.now();
  if (!podeEstarNoAr_(v, agora)) return null;
  var cache = CacheService.getScriptCache(), k = 'pos:' + v.id, g = cache.get(k);
  if (g) return JSON.parse(g);
  var pos = null, chao = null, espera = 180;
  try {
    var cs = indicativos_(v.voo);
    for (var i = 0; i < cs.length && !pos && !chao; i++) {
      var ac = adsb_('callsign/' + cs[i]);
      pos = posicaoAdsb_(ac, agora);
      chao = pos ? null : noChaoAdsb_(ac, agora);
      if (chao) cache.put('chao:' + v.id, JSON.stringify(chao), 1800);
    }
    // Companhia que muda o código no rádio: procura pela matrícula. O app confere se está na rota.
    if (!pos && !chao && /^[A-Z0-9-]{4,8}$/.test(str_(v.matricula))) {
      pos = posicaoAdsb_(adsb_('registration/' + v.matricula), agora);
      if (pos && !mesmoVoo_(pos.sinal, v)) pos = null;
    }
    registrarSync_('posicao', true, pos ? 'avião localizado agora' : 'sem sinal do avião agora', false);
  } catch (e) {
    espera = 600;
    registrarSync_('posicao', false, e.message);
  }
  cache.put(k, JSON.stringify(pos), pos ? 45 : espera);
  return pos;
}

/**
 * Decolagem vista pelo sinal do avião: { quando (ISO, estimada), matricula, modelo } ou null. Se ele já
 * está no ar e na rota, volta no tempo pela distância até a origem (uns 450 km/h na subida, 820 depois;
 * conferido num voo POA → GRU: 144 km às 13:46 e 90 km às 13:41 dão as duas cerca de 13:28).
 */
function decolagemPeloSinal_(v, agora) {
  var p = posicaoAoVivo_(v, agora);
  if (!p) return null;
  var o = coordDe_(v.origem), d = coordDe_(v.destino);
  if (!o || !d) return null;
  var feito = distKm_(o, [p.lat, p.lon]);
  if (feito + distKm_([p.lat, p.lon], d) > distKm_(o, d) * 1.35 + 250) return null; // fora da rota: outro voo com o mesmo código
  var min = feito <= 150 ? feito / 450 * 60 : 20 + (feito - 150) / 820 * 60;
  return { quando: new Date(Math.max(Date.parse(p.quando) - min * 60000, partidaMs_(v) - 15 * 60000)).toISOString(), matricula: p.reg, modelo: p.tipo };
}

/** Ação do app: { id } → { pos }. */
function handlePosicao_(params) {
  var id = str_(params.id), g = CacheService.getScriptCache().get('pos:' + id);
  if (g) return { pos: JSON.parse(g) };
  var v = lerVoos_().filter(function (x) { return x.id === id; })[0];
  if (!v) throw apiError_('NOT_FOUND', 'Voo não encontrado.');
  return { pos: posicaoAoVivo_(v) };
}

/** Uma vez só, pelo monitor: confere se o serviço responde daqui. O resultado aparece em Mais › Sincronização. */
function testarAoVivo_() {
  if (propsScript_().getProperty('SYNC_posicao')) return;
  try {
    var n = adsb_('lat/-29.99/lon/-51.17/dist/150').length;
    registrarSync_('posicao', true, 'funcionando: ' + plural_(n, 'avião', 'aviões') + ' perto de Porto Alegre no teste', true);
  } catch (e) { registrarSync_('posicao', false, e.message); }
}

// ---------- Aviões no globo da tela inicial ----------
// Uma amostra pequena do que está voando agora em volta de 8 cidades, em 4 grupos de 2 (o serviço
// aceita 1 consulta por segundo; o app pede um grupo de cada vez e vai mostrando). Cada grupo vale
// 15 min para todos, com teto de 100 atualizações por dia.

var CEU_GRUPOS_ = [[[-23.4, -46.5], [-15.8, -47.9]], [[-8.1, -35], [-34.6, -58.5]], [[41.8, 12.3], [38.8, -9.1]], [[25.8, -80.3], [4.7, -74]]];
var CEU_POR_PONTO_ = 6;
var CEU_POR_DIA_ = 100;

/** { g: 0 a 3 } → { quando, avioes: [[lat, lon, direção, km/h, voo, modelo, altitude em m, código do rádio, matrícula, 1 subindo / -1 descendo], ...] } */
function handleCeu_(params) {
  if (params && params.raio) return ceuRegiao_(params);
  var grupo = Math.floor(Number(params && params.g) || 0), pontos = CEU_GRUPOS_[grupo];
  if (!pontos) throw apiError_('BAD_REQUEST', 'Grupo inválido.');
  var cache = CacheService.getScriptCache(), k = 'ceu:' + grupo, g = cache.get(k);
  if (g) return JSON.parse(g);
  var agora = Date.now(), r = { quando: '', avioes: [] }, erro = '';
  var p = propsScript_(), hoje = Utilities.formatDate(new Date(agora), TZ, 'yyyy-MM-dd');
  var uso = str_(p.getProperty('CEU_USO')).split('|'), n = uso[0] === hoje ? Number(uso[1]) || 0 : 0;
  // Voo de vocês no ar: a consulta fica só para ele.
  if (n >= CEU_POR_DIA_ || lerVoos_().some(function (v) { return podeEstarNoAr_(v, agora); })) { cache.put(k, JSON.stringify(r), 900); return r; }
  p.setProperty('CEU_USO', hoje + '|' + (n + 1));
  pontos.forEach(function (c) {
    if (erro) return;
    try { r.avioes = r.avioes.concat(amostraCeu_(adsb_('lat/' + c[0] + '/lon/' + c[1] + '/dist/250'))); } catch (e) { erro = e.message; }
  });
  if (r.avioes.length) r.quando = new Date().toISOString();
  // É enfeite e se refaz sozinho: só vira erro no histórico na terceira falha seguida.
  var falhas = erro ? (Number(cache.get('ceu:falhas')) || 0) + 1 : 0;
  cache.put('ceu:falhas', String(falhas), 21600);
  if (!erro) registrarSync_('posicao', true, 'funcionando: aviões do globo atualizados', false);
  else if (falhas === 3) registrarSync_('posicao', false, 'aviões do globo, 3 falhas seguidas: ' + erro);
  cache.put(k, JSON.stringify(r), erro ? 300 : 900);
  return r;
}

/**
 * Mapa com zoom: todos os aviões da região na tela, inclusive baixos e no chão do aeroporto.
 * { lat, lon, raio (milhas náuticas) }, arredondados para o cache servir a quem está vendo perto. Vale 50 s.
 */
var CEU_REGIAO_DIA_ = 600;
function ceuRegiao_(params) {
  var lat = Math.round(Number(params.lat) * 4) / 4, lon = Math.round(Number(params.lon) * 4) / 4, raio = Number(params.raio);
  if (!(Math.abs(lat) <= 85) || !(Math.abs(lon) <= 180) || !(raio > 0)) throw apiError_('BAD_REQUEST', 'Região inválida.');
  raio = raio <= 60 ? 60 : raio <= 130 ? 130 : 250;
  var cache = CacheService.getScriptCache(), k = ['ceur', lat, lon, raio].join(':'), g = cache.get(k), r = { quando: '', avioes: [] };
  if (g) return JSON.parse(g);
  var p = propsScript_(), hoje = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var uso = str_(p.getProperty('CEU_REGIAO')).split('|'), n = uso[0] === hoje ? Number(uso[1]) || 0 : 0;
  if (n >= CEU_REGIAO_DIA_) return r;
  p.setProperty('CEU_REGIAO', hoje + '|' + (n + 1));
  try {
    adsb_('lat/' + lat + '/lon/' + lon + '/dist/' + raio).forEach(function (a) {
      if (r.avioes.length >= 80 || typeof a.lat !== 'number' || typeof a.lon !== 'number' || Number(a.seen_pos) > 60 || /^C/.test(str_(a.category))) return; // C = carro da pista
      var chao = a.alt_baro === 'ground', dir = Number(a.track);
      if (isNaN(dir)) dir = Number(a.true_heading) || 0;
      r.avioes.push([Math.round(a.lat * 1e4) / 1e4, Math.round(a.lon * 1e4) / 1e4, Math.round(dir), Math.round((Number(a.gs) || 0) * 1.852), nomeVoo_(a.flight || a.r), limpo_(a.t, 6), chao ? 0 : Math.round((Number(a.alt_baro) || 0) * 0.3048)].concat(extrasCeu_(a)));
    });
    r.quando = new Date().toISOString();
    cache.put(k, JSON.stringify(r), 50);
  } catch (e) { cache.put(k, JSON.stringify(r), 120); }
  return r;
}

function extrasCeu_(a) {
  var v = Number(a.baro_rate) || Number(a.geom_rate) || 0;
  return [limpo_(a.flight, 10), limpo_(a.r, 10), v > 400 ? 1 : v < -400 ? -1 : 0];
}

// ---------- De onde vem e para onde vai ----------
// O avião não transmite a rota. Duas bases abertas dizem por onde cada número de voo costuma passar:
// Virtual Radar Server (domínio público, publicada pelo adsb.lol) e adsbdb. Às vezes estão velhas,
// então as duas respostas vão para o app, que só mostra a que combina com a posição do avião.

var ROTAS_POR_DIA_ = 300;

function rotaVrs_(s) {
  var r = jsonAberto_('https://vrs-standing-data.adsb.lol/routes/' + s.slice(0, 2) + '/' + s + '.json');
  return r ? str_(r._airport_codes_iata).split('-') : [];
}
function rotaAdsbdb_(s) {
  var r = jsonAberto_('https://api.adsbdb.com/v0/callsign/' + s), f = r && r.response && r.response.flightroute;
  return f ? [f.origin, f.midpoint, f.destination].filter(Boolean).map(function (x) { return x.iata_code; }) : [];
}
/** JSON da página, ou null se não existe (404). Outro erro vira exceção. */
function jsonAberto_(url) {
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { 'User-Agent': 'MeusVoos (+https://github.com/higormbg/meusvoos)' } }), c = res.getResponseCode();
  if (c === 404) return null;
  if (c !== 200) throw new Error('rotas: ' + url.split('/')[2] + ' respondeu ' + c);
  return JSON.parse(res.getContentText());
}

/** { sinal: 'TAM9001' } → { rotas: [['POA', 'GRU'], ...] }, a mais confiável primeiro. Vale 6 h; com erro, 10 min. */
function handleRota_(params) {
  var s = str_(params.sinal).trim().toUpperCase();
  if (!/^[A-Z]{3}\d[A-Z0-9]{0,4}$/.test(s)) throw apiError_('BAD_REQUEST', 'Voo inválido.');
  var cache = CacheService.getScriptCache(), g = cache.get('rota:' + s);
  if (g) return JSON.parse(g);
  var p = propsScript_(), hoje = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var uso = str_(p.getProperty('ROTAS_USO')).split('|'), n = uso[0] === hoje ? Number(uso[1]) || 0 : 0, r = { rotas: [] }, erro = '';
  if (n >= ROTAS_POR_DIA_) return r;
  p.setProperty('ROTAS_USO', hoje + '|' + (n + 1));
  [rotaVrs_, rotaAdsbdb_].forEach(function (f) {
    try {
      var a = f(s).map(function (x) { return str_(x).toUpperCase(); }).filter(function (x) { return /^[A-Z]{3}$/.test(x); });
      if (a.length > 1 && !r.rotas.some(function (b) { return b.join() === a.join(); })) r.rotas.push(a);
    } catch (e) { erro = e.message; }
  });
  if (erro) registrarSync_('posicao', false, erro);
  cache.put('rota:' + s, JSON.stringify(r), erro ? 600 : 21600);
  return r;
}

/** Código do rádio → número do voo como na passagem: "TAM3410" → "LA 3410". Companhia fora da lista fica como está. */
function nomeVoo_(sinal) {
  var s = limpo_(sinal, 10).toUpperCase(), m = /^([A-Z]{3})0*(\d+)$/.exec(s), achou = '';
  if (m) Object.keys(ICAO_CIA_).some(function (k) { if (ICAO_CIA_[k].indexOf(m[1]) < 0) return false; achou = k + ' ' + m[2]; return true; });
  return achou || s;
}

/** Só avião de linha em cruzeiro, com sinal recente e longe um do outro (para não amontoar). */
function amostraCeu_(ac) {
  var s = [];
  ac.forEach(function (a) {
    var alt = Number(a.alt_baro), vel = Number(a.gs), dir = Number(a.track);
    if (s.length >= CEU_POR_PONTO_ || !(alt >= 20000) || !(vel >= 330) || isNaN(dir) || typeof a.lat !== 'number' || typeof a.lon !== 'number' || Number(a.seen_pos) > 60) return;
    if (s.some(function (b) { return Math.abs(b[0] - a.lat) + Math.abs(b[1] - a.lon) < 3.5; })) return;
    s.push([Math.round(a.lat * 100) / 100, Math.round(a.lon * 100) / 100, Math.round(dir), Math.round(vel * 1.852), nomeVoo_(a.flight), limpo_(a.t, 6), Math.round(alt * 0.3048)].concat(extrasCeu_(a)));
  });
  return s;
}
