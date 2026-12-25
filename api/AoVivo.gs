/**
 * Avião em tempo real, pelo sinal que ele mesmo transmite (ADS-B), captado por antenas de voluntários
 * e publicado em adsb.lol: grátis, sem chave, dados abertos (ODbL). Não gasta a cota da API de voos.
 *
 * Só consulta com o app (ou o link da família) aberto e o voo em horário de estar no ar; a resposta
 * vale 45 s para todos. No meio do oceano não há antena: aí o app segue estimando pela rota.
 * Para fora vai só o número do voo ou a matrícula do avião.
 */

var ADSB_URL_ = 'https://api.adsb.lol/v2/';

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

function adsb_(caminho) {
  var res = UrlFetchApp.fetch(ADSB_URL_ + caminho, { muteHttpExceptions: true, headers: { 'User-Agent': 'MeusVoos (+https://github.com/higormbg/meusvoos)' } });
  var c = res.getResponseCode();
  if (c === 404) return [];
  if (c !== 200) throw new Error(c === 429 ? 'limite do adsb.lol por agora' : 'adsb.lol respondeu ' + c);
  return JSON.parse(res.getContentText()).ac || [];
}

/** Resposta do adsb.lol → posição no formato do app (metros e km/h), ou null (no chão, sinal velho). */
function posicaoAdsb_(ac, agora) {
  for (var i = 0; i < ac.length; i++) {
    var a = ac[i], idade = Number(a.seen_pos) || 0;
    if (typeof a.lat !== 'number' || typeof a.lon !== 'number' || a.alt_baro === 'ground' || idade > 300) continue;
    return { lat: a.lat, lon: a.lon, alt: Math.round((Number(a.alt_baro) || Number(a.alt_geom) || 0) * 0.3048), vel: Math.round((Number(a.gs) || 0) * 1.852),
      dir: Math.round(Number(a.track) || 0), quando: new Date(agora - idade * 1000).toISOString(), fonte: 'adsb', reg: limpo_(a.r, 10), sinal: limpo_(a.flight, 10) };
  }
  return null;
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
  var pos = null, espera = 180;
  try {
    var cs = indicativos_(v.voo);
    for (var i = 0; i < cs.length && !pos; i++) pos = posicaoAdsb_(adsb_('callsign/' + cs[i]), agora);
    // Companhia que muda o código no rádio: procura pela matrícula. O app confere se está na rota.
    if (!pos && /^[A-Z0-9-]{4,8}$/.test(str_(v.matricula))) {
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
