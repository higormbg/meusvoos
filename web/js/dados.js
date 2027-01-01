// Dados de referência (aeroportos, companhias, aeronaves) e todos os cálculos do app:
// distância, duração, fusos, estatísticas do Passaporte e agrupamento de viagens.
// Tudo roda no aparelho; a API só guarda e devolve os voos.

import { hojeIso } from './ui.js?v=1.24.1';
import { malaEntre } from './malas.js?v=1.24.1';

let AEROS = null;
let carregando = null;

/**
 * Base de aeroportos (data/aeroportos.json): IATA → [nome, cidade, país, lat, lon, fuso, UF].
 * Para ficar leve: nome vazio quando é igual à cidade; UF só nos aeroportos do Brasil.
 */
export function carregarAeroportos() {
  if (AEROS) return Promise.resolve(AEROS);
  if (!carregando) {
    carregando = fetch('data/aeroportos.json')
      .then((r) => { if (!r.ok) throw new Error('aeroportos'); return r.json(); })
      .then((j) => { AEROS = j; return j; })
      .catch((e) => { carregando = null; throw e; });
  }
  return carregando;
}

export function aero(code) {
  const c = String(code || '').trim().toUpperCase();
  const a = AEROS && AEROS[c];
  if (!a) return null;
  return { iata: c, nome: a[0] || a[1] || c, cidade: a[1] || c, pais: a[2], lat: a[3], lon: a[4], tz: a[5], uf: a[6] || '' };
}

/** Busca por código, cidade ou nome (para o campo de origem/destino). */
export function buscarAeroportos(texto, max = 6) {
  if (!AEROS) return [];
  const q = semAcento(String(texto || '').trim().toLowerCase());
  if (q.length < 2) return [];
  const exato = AEROS[q.toUpperCase()] ? [q.toUpperCase()] : [], cidade = [], resto = [];
  for (const [k, a] of Object.entries(AEROS)) {
    if (k === exato[0]) continue;
    if (semAcento(String(a[1]).toLowerCase()).startsWith(q)) cidade.push(k);
    else if (q.length >= 3 && ` ${semAcento(`${a[1]} ${a[0]}`.toLowerCase()).replace(/[-/(]/g, ' ')}`.includes(` ${q}`)) resto.push(k); // começo de palavra: "pto" não traz "Tipton"
    if (cidade.length >= max * 3) break;
  }
  return [...exato, ...cidade, ...resto].slice(0, max).map(aero);
}

const semAcento = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const PAISES = (() => {
  try { return new Intl.DisplayNames(['pt-BR'], { type: 'region' }); } catch { return null; }
})();
export const nomePais = (cc) => (PAISES && cc ? PAISES.of(cc) : cc) || cc;

// País (ISO) → continente, a partir do OurAirports, com América Central e Caribe separados.
const CONTINENTES = {"Europa": "AD AL AT BA BE BG BY CH CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM UA VA XK", "Oriente Médio": "AE BH IL IQ IR JO KW LB OM PS QA SA SY TR YE", "Ásia": "AF AM AZ BD BN BT CC CN CX CY GE HK ID IN IO JP KG KH KP KR KZ LA LK MM MN MO MV MY NP PH PK SG TH TJ TL TM TW UZ VN", "Caribe": "AG AI AW BB BL BQ BS CU CW DM DO GD GP HT JM KN KY LC MF MQ MS PR SX TC TT VC VG VI", "África": "AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TF TG TN TZ UG YT ZA ZM ZW ZZ", "Antártida": "AQ GS", "Am. do Sul": "AR BO BR CL CO EC FK GF GY PE PY SR UY VE", "Oceania": "AS AU CK FJ FM GU HM KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV UM VU WF WS", "Am. do Norte": "BM CA GL MX PM US", "Am. Central": "BZ CR GT HN NI PA SV"};
const CONTINENTE_DE = {};
Object.entries(CONTINENTES).forEach(([c, ps]) => ps.split(' ').forEach((p) => { CONTINENTE_DE[p] = c; }));
export const continente = (cc) => CONTINENTE_DE[cc] || 'Outros';

export const CIAS = {
  LA: 'LATAM', JJ: 'LATAM Brasil', G3: 'GOL', AD: 'Azul', '2Z': 'Voepass', TP: 'TAP', CM: 'Copa', AR: 'Aerolíneas Argentinas',
  H2: 'Sky', JA: 'JetSMART', AV: 'Avianca', AA: 'American', UA: 'United', DL: 'Delta', B6: 'JetBlue', NK: 'Spirit', WN: 'Southwest',
  AM: 'Aeroméxico', IB: 'Iberia', UX: 'Air Europa', AF: 'Air France', KL: 'KLM', LH: 'Lufthansa', AZ: 'ITA Airways', BA: 'British Airways',
  EK: 'Emirates', QR: 'Qatar Airways', TK: 'Turkish Airlines', ET: 'Ethiopian', LX: 'Swiss', VY: 'Vueling', FR: 'Ryanair', U2: 'easyJet',
  P5: 'Wingo', '4M': 'LATAM Argentina', XL: 'LATAM Equador', O6: 'Avianca Brasil', DM: 'Arajet', ZP: 'Paranair', '5Z': 'Cem Air',
};

export const AERONAVES = {
  A319: 'Airbus A319', A320: 'Airbus A320', A20N: 'Airbus A320neo', A321: 'Airbus A321', A21N: 'Airbus A321neo',
  A332: 'Airbus A330-200', A333: 'Airbus A330-300', A339: 'Airbus A330-900neo', A359: 'Airbus A350-900', A35K: 'Airbus A350-1000',
  A388: 'Airbus A380', B737: 'Boeing 737-700', B738: 'Boeing 737-800', B38M: 'Boeing 737 MAX 8', B39M: 'Boeing 737 MAX 9',
  B763: 'Boeing 767-300', B772: 'Boeing 777-200', B77W: 'Boeing 777-300ER', B788: 'Boeing 787-8', B789: 'Boeing 787-9',
  B78X: 'Boeing 787-10', B744: 'Boeing 747-400', B748: 'Boeing 747-8', E190: 'Embraer E190', E195: 'Embraer E195',
  E295: 'Embraer E195-E2', E290: 'Embraer E190-E2', AT76: 'ATR 72-600', AT72: 'ATR 72', AT45: 'ATR 42-500', BCS3: 'Airbus A220-300',
};

/** "la9001" / "LA 9001" → { cia: 'LA', numero: '9001', texto: 'LA 9001' } */
// Código ICAO (3 letras) → IATA, para quem digita como aparece no painel ou no Flightradar.
const ICAO_IATA = {
  GLO: 'G3', TAM: 'LA', LAN: 'LA', LPE: 'LA', LNE: 'XL', DSM: '4M', AZU: 'AD', PTB: '2Z', TAP: 'TP', CMP: 'CM', ARG: 'AR',
  SKU: 'H2', JAT: 'JA', AVA: 'AV', ONE: 'O6', AAL: 'AA', UAL: 'UA', DAL: 'DL', JBU: 'B6', NKS: 'NK', SWA: 'WN', AMX: 'AM',
  IBE: 'IB', AEA: 'UX', AFR: 'AF', KLM: 'KL', DLH: 'LH', ITY: 'AZ', BAW: 'BA', UAE: 'EK', QTR: 'QR', THY: 'TK', ETH: 'ET',
  SWR: 'LX', VLG: 'VY', RYR: 'FR', EZY: 'U2', RPB: 'P5', DWI: 'DM', UCR: 'ZP',
};
// Nome da companhia → IATA ("gol 1234", "latam 9120").
const NOME_IATA = {
  GOL: 'G3', LATAM: 'LA', TAM: 'LA', AZUL: 'AD', VOEPASS: '2Z', PASSAREDO: '2Z', TAP: 'TP', COPA: 'CM', AEROLINEAS: 'AR',
  SKY: 'H2', JETSMART: 'JA', AVIANCA: 'AV', AMERICAN: 'AA', UNITED: 'UA', DELTA: 'DL', JETBLUE: 'B6', IBERIA: 'IB',
  'AIR EUROPA': 'UX', 'AIR FRANCE': 'AF', AIRFRANCE: 'AF', KLM: 'KL', LUFTHANSA: 'LH', ITA: 'AZ', EMIRATES: 'EK',
  QATAR: 'QR', TURKISH: 'TK', ARAJET: 'DM', WINGO: 'P5', PARANAIR: 'ZP', AEROMEXICO: 'AM',
};

/**
 * Lê o número do voo do jeito que a pessoa digitar: "G3 1234", "g31234", "G3-1234", "GLO1234",
 * "gol 1234". Devolve { cia, numero, texto: 'G3 1234' } ou null.
 */
export function partesVoo(v) {
  const s = semAcento(String(v || '')).toUpperCase().replace(/[-./]/g, ' ').replace(/\s+/g, ' ').trim();
  let cia = '', numero = '';
  let m = /^([A-Z]{3}) ?0*(\d{1,4})$/.exec(s);
  if (m && ICAO_IATA[m[1]]) { cia = ICAO_IATA[m[1]]; numero = m[2]; }
  if (!cia && (m = /^([A-Z][A-Z ]*[A-Z]) ?0*(\d{1,4})$/.exec(s)) && NOME_IATA[m[1]]) { cia = NOME_IATA[m[1]]; numero = m[2]; }
  if (!cia && (m = /^([A-Z0-9]{2}) ?0*(\d{1,4})$/.exec(s)) && /[A-Z]/.test(m[1])) { cia = m[1]; numero = m[2]; }
  if (!cia || !numero || Number(numero) === 0) return null;
  return { cia, numero, texto: `${cia} ${numero}` };
}

/** Dica para o campo do voo enquanto a pessoa digita. */
export function dicaVoo(v) {
  const t = String(v || '').trim();
  if (!t) return '';
  const p = partesVoo(t);
  if (!p) return /^[A-Za-z0-9]{2}$/.test(t) && CIAS[t.toUpperCase()] ? `${CIAS[t.toUpperCase()]}: agora o número` : 'Código da companhia e número, como G3 1234';
  return CIAS[p.cia] ? `${CIAS[p.cia]} · ${p.texto}` : `${p.texto} · companhia ${p.cia}`;
}

export const nomeCia = (cia) => CIAS[cia] || cia;
export const nomeAeronave = (t) => AERONAVES[String(t || '').toUpperCase()] || t || '';

// ---------- Geometria ----------

const RAD = Math.PI / 180;
export function distKm(a, b) {
  if (!a || !b) return 0;
  const dLat = (b.lat - a.lat) * RAD, dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// ---------- Fusos ----------

const fmtCache = {};
function offsetMs(tz, ms) {
  let f = fmtCache[tz];
  if (!f) {
    f = fmtCache[tz] = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
  }
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}

/** Minutos a leste de UTC num fuso, naquele instante (horário de verão incluso). Sem fuso: Brasília. */
export function offsetMin(tz, ms = Date.now()) {
  if (!tz) return -180;
  try { return Math.round(offsetMs(tz, ms) / 60000); } catch { return -180; }
}
/** -180 → "UTC−3"; 120 → "UTC+2"; 330 → "UTC+5:30" */
export function fusoTxt(min) {
  const a = Math.abs(min);
  return `UTC${min < 0 ? '−' : '+'}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, '0')}` : ''}`;
}
/** Diferença de fuso: 300 → "+5 h"; -60 → "−1 h"; 0 → "" */
export function difFuso(min) {
  if (!min) return '';
  const a = Math.abs(min), h = Math.floor(a / 60), m = a % 60;
  return `${min > 0 ? '+' : '−'}${h ? `${h} h` : ''}${m ? `${h ? ' ' : ''}${m} min` : ''}`;
}

/** Hora local ("13:00") de uma data num fuso IANA → milissegundos UTC. */
export function utcDe(dataIso, hhmm, tz, diasMais = 0) {
  const [y, m, d] = String(dataIso || '').split('-').map(Number);
  const [h, mi] = String(hhmm || '').split(':').map(Number);
  if (!y || !Number.isFinite(h)) return null;
  const guess = Date.UTC(y, m - 1, d + Number(diasMais || 0), h, mi || 0);
  if (!tz) return guess + 3 * 3600e3; // sem fuso: assume Brasília
  try {
    let t = guess - offsetMs(tz, guess);
    t = guess - offsetMs(tz, t);
    return t;
  } catch { return guess + 3 * 3600e3; }
}

// ---------- Voo enriquecido ----------

export const STATUS = {
  programado: { txt: 'Programado', cls: 'ok' },
  realizado: { txt: 'Realizado', cls: 'neutro' },
  cancelado: { txt: 'Cancelado', cls: 'ruim' },
  alterado: { txt: 'Horário alterado', cls: 'atencao' },
  atrasado: { txt: 'Atrasado', cls: 'atencao' },
  desviado: { txt: 'Desviado', cls: 'ruim' },
  verificar: { txt: 'Conferir', cls: 'atencao' },
  embarque: { txt: 'Embarque', cls: 'ok' },
  'em voo': { txt: 'Em voo', cls: 'ok' },
};

/** Acrescenta ao voo: aeroportos, distância, duração, horários UTC, companhia e situação. */
export function enriquecer(v, agora = Date.now()) {
  const o = aero(v.origem), d = aero(v.destino);
  const p = partesVoo(v.voo);
  const km = distKm(o, d);
  const depUtc = v.partida_utc ? Date.parse(v.partida_utc) : (v.partida ? utcDe(v.data, v.partida, o && o.tz) : null);
  let arrUtc = v.chegada_utc ? Date.parse(v.chegada_utc) : (v.chegada ? utcDe(v.data, v.chegada, d && d.tz, v.dias) : null);
  let dur = Number(v.duracao) || 0, durAprox = false;
  if (!dur && depUtc && arrUtc && arrUtc > depUtc) dur = Math.round((arrUtc - depUtc) / 60000);
  if (!dur && km) { dur = Math.round(km / 780 * 60 + 28); durAprox = true; }
  if (!arrUtc && depUtc && dur) arrUtc = depUtc + dur * 60000;
  // Sem horário: usa o fim do dia da partida para decidir se já passou.
  // Atraso já informado pela API conta: voo que sai 5 h depois não "passou" nem está no ar.
  const espera = depUtc ? Math.max(0, previsto(depUtc, v.partida, v.api_partida) - depUtc) : 0;
  const refFim = (arrUtc || (utcDe(v.data, '23:59', o && o.tz) ?? 0)) + espera;
  let status = String(v.status || '').toLowerCase() || 'programado';
  // Ao vivo (0.9): decolagem e pouso reais em UTC, posição do avião.
  const realDep = v.real_partida ? Date.parse(v.real_partida) || null : null;
  const realArr = v.real_chegada ? Date.parse(v.real_chegada) || null : null;
  let posApi = null;
  try { posApi = v.api_posicao ? JSON.parse(v.api_posicao) : null; } catch { posApi = null; }
  if (posApi && !(Number.isFinite(Number(posApi.lat)) && Number.isFinite(Number(posApi.lon)) && Date.parse(posApi.quando))) posApi = null;
  const emVoo = !!realDep && !realArr && status !== 'cancelado' && agora < (arrUtc || realDep) + 6 * 3600e3;
  // API fora do ar na hora do voo: sem decolagem confirmada e sem nenhuma consulta desde antes da
  // partida (o monitor consulta de hora em hora; 75 min sem resposta = API fora). Aí o avião é
  // estimado pelo horário previsto, marcado como tal.
  const checado = Date.parse(v.api_checado) || 0;
  const voandoPrevisto = !realDep && !realArr && !['cancelado', 'realizado', 'desviado'].includes(status) && !!depUtc && !!arrUtc
    && agora > depUtc + espera + 15 * 60000 && agora < arrUtc + espera + 30 * 60000 && checado < depUtc && agora - checado > 75 * 60000;
  const passou = emVoo || voandoPrevisto ? false : realArr ? realArr < agora : refFim < agora;
  if (emVoo && ['programado', 'embarque'].includes(status)) status = 'em voo';
  if (passou && ['programado', 'atrasado', 'alterado', 'verificar', 'embarque', 'em voo'].includes(status)) status = 'realizado';
  // Fuso de cada ponta no dia do voo (horários são sempre locais de cada aeroporto).
  const fusoO = o ? offsetMin(o.tz, depUtc || refFim) : null;
  const fusoD = d ? offsetMin(d.tz, arrUtc || refFim) : null;
  // Sinal do avião recebido há pouco: está no ar, mesmo que a API de voos ainda não tenha confirmado.
  const visto = !!posApi && posApi.fonte === 'adsb' && !!o && !!d && !realArr && !passou && status !== 'cancelado'
    && agora - Date.parse(posApi.quando) < 20 * 60000 && posPlausivel(posApi, { o, d });
  if (visto && ['programado', 'embarque', 'alterado'].includes(status)) status = 'em voo';
  const out = {
    ...v, visto, o, d, km, dur, durAprox, depUtc, arrUtc, status, passou, fusoO, fusoD, pessoas: pessoasDe(v.quem),
    realDep, realArr, emVoo, voandoPrevisto: voandoPrevisto || (visto && !emVoo), posApi, espera: Math.round(espera / 60000),
    atrasoPartida: realDep && depUtc ? Math.round((realDep - depUtc) / 60000) : null,
    atrasoChegada: realArr && arrUtc && !(Number(v.real_aprox) & 2) ? Math.round((realArr - arrUtc) / 60000) : null,
    fusoDif: fusoO !== null && fusoD !== null ? fusoD - fusoO : 0,
    cia: p ? p.cia : '', vooTxt: p ? p.texto : String(v.voo || ''), ciaNome: p ? nomeCia(p.cia) : '',
    ano: String(v.data || '').slice(0, 4),
    conta: status !== 'cancelado',
  };
  // Pouso esperado: o que a API previu; senão, o programado mais o atraso (até 15 min de táxi já estão no horário).
  out.pousoPrev = !arrUtc ? null : v.api_chegada ? previsto(arrUtc, v.chegada, v.api_chegada) : arrUtc + Math.max(0, (out.atrasoPartida || 0) - 15) * 60000;
  out.aproxDep = !!(Number(v.real_aprox) & 1); out.aproxArr = !!(Number(v.real_aprox) & 2);
  out.decolouTxt = out.aproxDep ? 'saiu por volta de' : 'decolou';
  // Pousou agora há pouco: ainda tem a bagagem. Segue em Próximos por 1h30 (internacional, 2h30, por causa da imigração).
  out.desembarque = !!realArr && status !== 'cancelado' && agora >= realArr && agora - realArr < (o && d && o.pais !== d.pais ? 150 : 90) * 60000;
  out.pos = posicaoEstimada(out, agora);
  return out;
}

// ---------- Avião no mapa: posição estimada entre as consultas à API ----------

/** Ponto a uma fração f do arco de grande círculo entre a e b. */
export function pontoNoArco(a, b, f) {
  const v = (p) => [Math.cos(p.lat * RAD) * Math.cos(p.lon * RAD), Math.cos(p.lat * RAD) * Math.sin(p.lon * RAD), Math.sin(p.lat * RAD)];
  const A = v(a), B = v(b);
  const ang = Math.acos(Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])));
  if (ang < 1e-9) return { lat: a.lat, lon: a.lon };
  const s = Math.sin(ang), k1 = Math.sin((1 - f) * ang) / s, k2 = Math.sin(f * ang) / s;
  const x = k1 * A[0] + k2 * B[0], y = k1 * A[1] + k2 * B[1], z = k1 * A[2] + k2 * B[2];
  return { lat: Math.atan2(z, Math.hypot(x, y)) / RAD, lon: Math.atan2(y, x) / RAD };
}

/** Rumo (graus, 0 = norte) de a para b. */
export function rumo(a, b) {
  const la1 = a.lat * RAD, la2 = b.lat * RAD, dl = (b.lon - a.lon) * RAD;
  const y = Math.sin(dl) * Math.cos(la2), x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dl);
  return Math.round((Math.atan2(y, x) / RAD + 360) % 360);
}

/**
 * Onde o avião deve estar agora. Ponto de partida (o mais recente que houver):
 *   1. a última posição informada pela API (se for deste voo);
 *   2. senão, o aeroporto de origem na hora da decolagem real;
 *   3. senão (API fora do ar), o aeroporto de origem 15 min depois da partida prevista.
 * Dali, segue pela rota até o destino no ritmo que leva ao pouso previsto (com o atraso da
 * decolagem). Quando a API manda posição nova, ela vira o ponto de partida e a conta recomeça.
 * Devolve { lat, lon, dir, estimada, base: 'api'|'decolagem'|'horario', alt, vel, media, quandoReal }.
 */
/** Minutos até pousar, pela distância que falta (igual a restanteMin_ em api/AoVivo.gs; conferido num voo real POA → CGH: a 200 km dava 20:49, e foi). */
export const restanteMin = (km) => (km <= 150 ? (km / 400) * 60 : 22.5 + ((km - 150) / 800) * 60) + 2;

/** Hora do pouso (ms): pela posição real do avião, se foi vista há pouco; senão, a prevista. */
export function chegadaViva(v, agora = Date.now()) {
  const p = v.posApi;
  if (p && p.fonte === 'adsb' && v.d && agora - Date.parse(p.quando) < 10 * 60000) return Math.max(agora + 60000, Date.parse(p.quando) + restanteMin(distKm(p, v.d)) * 60000);
  return v.pousoPrev || 0;
}

/** Já na reta final: baixo e perto do destino. */
export const pousando = (v, agora = Date.now()) => Boolean(v.posApi && v.posApi.fonte === 'adsb' && v.d && agora - Date.parse(v.posApi.quando) < 5 * 60000 && Number(v.posApi.alt) < 2500 && distKm(v.posApi, v.d) < 30);

export function posicaoEstimada(v, agora = Date.now()) {
  if (!v || !v.o || !v.d || !(v.emVoo || v.voandoPrevisto)) return null;
  const decolou = v.realDep || (v.depUtc + 15 * 60000);
  const durMs = (v.dur || Math.round(distKm(v.o, v.d) / 780 * 60 + 28)) * 60000;
  const pouso = chegadaViva(v, agora) || (v.arrUtc || decolou + durMs) + (v.atrasoPartida > 0 ? v.atrasoPartida * 60000 : 0);
  let base = v.o, t0 = decolou, tipo = v.realDep ? 'decolagem' : 'horario', real = null;
  const p = v.posApi;
  if (p && posPlausivel(p, v)) {
    const tp = Date.parse(p.quando);
    if (tp >= decolou - 30 * 60000 && tp <= agora + 5 * 60000) { real = p; base = { lat: Number(p.lat), lon: Number(p.lon) }; t0 = tp; tipo = 'api'; }
  }
  const fim = Math.max(pouso, t0 + 10 * 60000); // atrasado além do previsto: ainda faltam uns minutos
  const f = Math.max(0, Math.min(0.995, (agora - t0) / (fim - t0)));
  const ponto = pontoNoArco(base, v.d, f);
  const media = Math.round(distKm(v.o, v.d) / Math.max(0.25, (pouso - decolou) / 3600e3));
  const fresca = real && agora - t0 < 20 * 60000;
  return {
    lat: ponto.lat, lon: ponto.lon, dir: fresca && real.fonte === 'adsb' ? Number(real.dir) || 0 : distKm(ponto, v.d) > 1 ? rumo(ponto, v.d) : (real ? Number(real.dir) || 0 : 0),
    estimada: !fresca, base: tipo, alt: real ? Number(real.alt) || null : null,
    vel: fresca && Number(real.vel) ? Number(real.vel) : media, media: !(fresca && Number(real.vel)),
    quandoReal: real ? real.quando : '', fonte: real ? real.fonte || 'api' : '', quando: new Date(agora).toISOString(),
  };
}

/** A posição faz sentido para esta rota? Evita mostrar outro voo do mesmo avião ou com o mesmo código. */
export function posPlausivel(p, v) {
  if (p.fonte !== 'adsb') return true;
  const direto = distKm(v.o, v.d);
  return distKm(v.o, p) + distKm(p, v.d) <= direto * 1.35 + 250;
}

/** Pode estar no ar agora? É quando vale perguntar a posição ao vivo. */
export function talvezNoAr(v, agora = Date.now()) {
  return !!(v && v.o && v.d && v.depUtc && v.arrUtc && !v.realArr && !v.passou && !['cancelado', 'realizado', 'desviado'].includes(v.status) && agora > v.depUtc - 10 * 60000);
}

/** Guarda no voo a posição que chegou (se fizer sentido) e recalcula. Devolve true se mudou algo. */
export function receberPosicao(v, p, agora = Date.now()) {
  if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon) || !posPlausivel(p, v)) return false;
  v.posApi = p;
  v.visto = true;
  if (!v.emVoo) v.voandoPrevisto = true;
  if (['programado', 'embarque', 'alterado'].includes(v.status)) v.status = 'em voo';
  v.pos = posicaoEstimada(v, agora);
  return true;
}

export function ordenarPorData(voos, desc = false) {
  const chave = (v) => v.depUtc || Date.parse(`${v.data}T12:00:00Z`) || 0;
  return [...voos].sort((a, b) => (desc ? chave(b) - chave(a) : chave(a) - chave(b)));
}

/**
 * Próximos voos agrupados em viagens: um trecho entra na mesma viagem quando sai do aeroporto
 * (ou da mesma cidade) onde o anterior chegou, em até 24 h. Devolve conexões calculadas.
 */
export function viagens(voos) {
  const futuros = ordenarPorData(voos.filter((v) => !v.passou));
  const grupos = [];
  for (const v of futuros) {
    const g = grupos[grupos.length - 1];
    const ult = g && g.trechos[g.trechos.length - 1];
    const mesmaCidade = ult && (ult.destino === v.origem || (ult.d && v.o && ult.d.cidade === v.o.cidade));
    const perto = ult && ult.arrUtc && v.depUtc && v.depUtc - ult.arrUtc < 24 * 3600e3 && v.depUtc >= ult.arrUtc - 3600e3;
    if (g && mesmaCidade && perto) {
      g.conexoes.push({ apos: ult.id, min: Math.round((v.depUtc - ult.arrUtc) / 60000), em: v.origem, troca: ult.destino !== v.origem });
      g.trechos.push(v);
    } else {
      grupos.push({ trechos: [v], conexoes: [] });
    }
  }
  return grupos;
}

/** Dias inteiros até a data (no calendário do aparelho). */
export function diasAte(dataIso) {
  const [y, m, d] = String(dataIso).split('-').map(Number);
  const [hy, hm, hd] = hojeIso().split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(hy, hm - 1, hd)) / 86400e3);
}

/** Estatísticas do Passaporte (só voos realizados; cancelados ficam de fora). */
export function estatisticas(voos) {
  const feitos = ordenarPorData(voos.filter((v) => v.passou && v.conta));
  const n = feitos.length;
  const conta = (f, peso = () => 1) => {
    const m = new Map();
    feitos.forEach((v) => { const k = f(v); if (k) m.set(k, (m.get(k) || 0) + peso(v)); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const km = feitos.reduce((s, v) => s + v.km, 0);
  const min = feitos.reduce((s, v) => s + v.dur, 0);
  const porDist = feitos.filter((v) => v.km).sort((a, b) => b.km - a.km);
  const comTempo = feitos.filter((v) => v.dur && !v.durAprox).sort((a, b) => b.dur - a.dur);

  // Visitas a aeroportos: conexão de menos de 8 h conta como uma visita só (regra do Flighty).
  const visitas = new Map();
  const soma = (c) => visitas.set(c, (visitas.get(c) || 0) + 1);
  feitos.forEach((v, i) => {
    const ant = feitos[i - 1];
    const gap = ant && ant.arrUtc && v.depUtc ? v.depUtc - ant.arrUtc : (ant && ant.data === v.data ? 0 : Infinity);
    if (!(ant && ant.destino === v.origem && gap >= 0 && gap < 8 * 3600e3)) soma(v.origem);
    soma(v.destino);
  });

  const paises = conta((v) => (v.d ? v.d.pais : null));
  const todosPaises = new Set(); feitos.forEach((v) => [v.o, v.d].forEach((a) => a && todosPaises.add(a.pais)));
  const continentes = new Map();
  todosPaises.forEach((p) => { const c = continente(p); continentes.set(c, (continentes.get(c) || 0) + 1); });
  const ufs = new Set(); const cidades = new Set();
  feitos.forEach((v) => [v.o, v.d].forEach((a) => { if (!a) return; cidades.add(`${a.cidade}|${a.pais}`); if (a.pais === 'BR' && a.uf) ufs.add(a.uf); }));

  const porMes = Array(12).fill(0), porSemana = Array(7).fill(0), periodo = { madrugada: 0, manha: 0, tarde: 0, noite: 0 };
  feitos.forEach((v) => {
    const [y, m, d] = v.data.split('-').map(Number);
    porMes[m - 1] += 1; porSemana[new Date(y, m - 1, d).getDay()] += 1;
    const h = Number(String(v.partida || '').slice(0, 2));
    if (v.partida) periodo[h < 6 ? 'madrugada' : h < 12 ? 'manha' : h < 18 ? 'tarde' : 'noite'] += 1;
  });
  const assentos = { janela: 0, meio: 0, corredor: 0 };
  feitos.forEach((v) => {
    const l = (String(v.assento || '').match(/[A-K]$/i) || [''])[0].toUpperCase();
    if ('AFK'.includes(l) && l) assentos.janela += 1; else if ('BEJ'.includes(l) && l) assentos.meio += 1; else if ('CDGH'.includes(l) && l) assentos.corredor += 1;
  });
  const mesmaAeronave = conta((v) => v.matricula).filter(([, q]) => q > 1);
  const meses = conta((v) => v.data.slice(0, 7));
  // Viagens: cada saída da cidade de casa (a cidade mais visitada) abre uma viagem nova.
  const casa = (() => {
    const m = new Map();
    feitos.forEach((v) => [v.o, v.d].forEach((a) => a && m.set(a.cidade, (m.get(a.cidade) || 0) + 1)));
    return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  })();
  const viagensFeitas = feitos.filter((v) => v.o && v.o.cidade === casa).length;
  const anosAtivos = new Set(feitos.map((v) => v.ano)).size;
  const dom = feitos.filter((v) => v.o && v.d && v.o.pais === v.d.pais).length;
  // Pontualidade: chegada até 15 min depois do horário conta como no horário (padrão do setor).
  const medidos = feitos.filter((v) => v.atrasoChegada !== null && v.atrasoChegada !== undefined);
  const pontoDe = (xs) => ({ n: xs.length, noHorario: xs.filter((v) => v.atrasoChegada <= 15).length, media: xs.length ? Math.round(xs.reduce((s2, v) => s2 + Math.max(0, v.atrasoChegada), 0) / xs.length) : 0 });
  const porCia = new Map();
  medidos.forEach((v) => { if (!porCia.has(v.ciaNome)) porCia.set(v.ciaNome, []); porCia.get(v.ciaNome).push(v); });
  const pontual = { ...pontoDe(medidos), porCia: [...porCia.entries()].map(([c, xs]) => [c, pontoDe(xs)]).sort((a, b) => b[1].n - a[1].n), pior: [...medidos].sort((a, b) => b.atrasoChegada - a.atrasoChegada)[0] || null };
  return {
    voos: n, km, voltas: km / 40075, lua: km / 384400, sol: km / 940e6, mediaKm: n ? km / n : 0,
    horas: min / 60, dias: min / 1440, mediaMin: n ? min / n : 0,
    aprox: feitos.some((v) => v.durAprox),
    domesticos: dom, internacionais: n - dom, longos: feitos.filter((v) => v.dur >= 360).length,
    aeroportos: [...visitas.entries()].sort((a, b) => b[1] - a[1]),
    paises: [...todosPaises], paisesVoos: paises, continentes: [...continentes.entries()].sort((a, b) => b[1] - a[1]),
    ufs: [...ufs].sort(), cidades: cidades.size,
    cias: conta((v) => v.ciaNome), ciasKm: conta((v) => v.ciaNome, (v) => v.km),
    aeronaves: conta((v) => v.aeronave && nomeAeronave(v.aeronave)),
    rotas: conta((v) => [v.origem, v.destino].sort().join(' ⇄ ')),
    maisLongo: porDist[0] || null, maisCurto: porDist[porDist.length - 1] || null,
    maisLongoTempo: comTempo[0] || null, maisCurtoTempo: comTempo[comTempo.length - 1] || null,
    porAno: conta((v) => v.ano).sort((a, b) => a[0].localeCompare(b[0])),
    porMes, porSemana, periodo, assentos, mesmaAeronave, recordeMes: meses[0] || null,
    pontual,
    primeiro: feitos[0] || null, viagens: viagensFeitas, casa, kmAno: anosAtivos ? km / anosAtivos : 0, anosAtivos, co2: km * 0.115 / 1000,
  };
}

/** No ar: quanto falta, em km e em fração do caminho (pela posição da API). */
export function progressoVoo(v) {
  if (!v || !v.pos || !v.o || !v.d) return null;
  const feito = distKm(v.o, v.pos), falta = distKm(v.pos, v.d);
  return { falta: Math.round(falta), frac: feito + falta ? feito / (feito + falta) : 0 };
}

/** Rotas e aeroportos para o globo. */
export function paraGlobo(voos) {
  const rotas = new Map(), pts = new Map();
  voos.filter((v) => v.conta && v.o && v.d).forEach((v) => {
    const k = [v.origem, v.destino].sort().join('-');
    const r = rotas.get(k) || { a: v.o, b: v.d, n: 0, futura: true };
    r.n += 1;
    if (v.passou) r.futura = false;
    rotas.set(k, r);
    [v.o, v.d].forEach((a) => pts.set(a.iata, { ...a, n: ((pts.get(a.iata) || {}).n || 0) + 1 }));
  });
  return { rotas: [...rotas.values()], pontos: [...pts.values()] };
}

// ---------- Quem voou ----------

export const pessoasDe = (q) => String(q || '').split(',').map((x) => x.trim()).filter(Boolean);
/** ["Ana"] → "Ana"; ["Ana", "Beto"] → "Ana e Beto"; ["Ana", "Beto", "Caio"] → "Ana, Beto e Caio" */
export const quemTxt = (lista) => (lista.length > 1 ? `${lista.slice(0, -1).join(', ')} e ${lista[lista.length - 1]}` : lista[0] || '');
/** Todas as pessoas que aparecem nos voos, da mais frequente para a menos. */
export function viajantes(voos) {
  const n = new Map();
  voos.forEach((v) => pessoasDe(v.quem).forEach((p) => n.set(p, (n.get(p) || 0) + 1)));
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p);
}

// ---------- Conexões e viagens ----------

/** Desloca um horário UTC pela diferença entre a hora local prevista e a programada (atraso). */
function previsto(utc, programada, prevista) {
  if (!utc || !programada || !prevista) return utc;
  const m = (t) => { const [h, mi] = String(t).split(':').map(Number); return h * 60 + mi; };
  let dif = m(prevista) - m(programada);
  if (dif < -720) dif += 1440; else if (dif > 720) dif -= 1440;
  return utc + dif * 60000;
}

/**
 * Conexão entre dois trechos, sempre em UTC (cada horário é local do seu aeroporto, então a conta
 * em hora local erraria quando o fuso muda). Mínimo: 50 min doméstico, 2 h internacional, 3 h com
 * troca de aeroporto. Com atraso informado pela API, refaz a conta com os horários previstos.
 */
export function conexao(a, b) {
  if (!a || !b || !a.arrUtc || !b.depUtc) return null;
  const min = Math.round((b.depUtc - a.arrUtc) / 60000);
  const troca = a.destino !== b.origem;
  const intl = [a, b].some((t) => t.o && t.d && t.o.pais !== t.d.pais);
  const minimo = troca ? 180 : intl ? 120 : 50;
  const chegaPrev = previsto(a.arrUtc, a.chegada, a.api_chegada);
  const saiPrev = previsto(b.depUtc, b.partida, b.api_partida);
  const minPrev = Math.round((saiPrev - chegaPrev) / 60000);
  return {
    min, minPrev, troca, intl, minimo, em: b.origem, de: a.destino,
    curta: min < minimo, risco: minPrev !== min && minPrev < Math.min(minimo, 60), perdida: minPrev < 0,
    diaSeguinte: a.arrUtc && b.depUtc && new Date(b.depUtc).toISOString().slice(0, 10) !== new Date(a.arrUtc).toISOString().slice(0, 10) && min > 6 * 60,
  };
}

/** Cidade de casa: a que mais aparece como origem. */
export function cidadeCasa(voos) {
  const n = new Map();
  voos.forEach((v) => { if (v.o && v.conta) n.set(v.o.cidade, (n.get(v.o.cidade) || 0) + 1); });
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

const ehStopover = (t) => /stop[\s-]?over/i.test(t.notas || '');

/**
 * Viagens completas: de quando sai de casa (ou da cidade de onde a viagem começou) até voltar.
 * Paradas são as cidades onde ficou 20 h ou mais (pernoite de conexão não conta como destino). Cada trecho ganha a parte: Ida, Volta ou Entre cidades.
 */
/** Marca quem pousa e segue noutro voo em até 24 h, com a regra da mala (malas.js). */
export function marcarConexoes(viagens) {
  viagens.forEach((vg) => vg.trechos.forEach((t, i) => {
    const seg = vg.trechos.slice(i + 1).find((x) => x.status !== 'cancelado');
    t.mala = malaEntre(t, seg);
    t.segue = !!t.mala;
  }));
  return viagens;
}

export function agruparViagens(voos, casa = cidadeCasa(voos)) {
  const validos = ordenarTrechos(voos.filter((v) => v.o && v.d && v.conta));
  const grupos = [];
  let cur = null;
  for (const v of validos) {
    const longe = cur && cur.fimUtc && v.depUtc && v.depUtc - cur.fimUtc > 40 * 864e5;
    if (!cur || cur.fechada || longe) { cur = { trechos: [], fechada: false, fimUtc: 0, inicio: v.o.cidade }; grupos.push(cur); }
    cur.trechos.push(v);
    cur.fimUtc = v.arrUtc || v.depUtc || cur.fimUtc;
    if (v.d.cidade === casa || v.d.cidade === cur.inicio) cur.fechada = true;
  }
  // Trecho cancelado não abre nem fecha viagem: entra na viagem de datas mais próximas.
  const dist = (g, t) => (t.data < g.trechos[0].data ? diasEntre(t.data, g.trechos[0].data) : t.data > g.trechos[g.trechos.length - 1].data ? diasEntre(g.trechos[g.trechos.length - 1].data, t.data) : 0);
  voos.filter((v) => v.o && v.d && !v.conta).forEach((t) => {
    const g = grupos.reduce((m, x) => (!m || dist(x, t) < dist(m, t) ? x : m), null);
    if (g && dist(g, t) <= 3) g.cancelados = [...(g.cancelados || []), t];
    else grupos.push({ trechos: [], cancelados: [t], fechada: false, inicio: t.o.cidade });
  });
  return grupos.map((vg) => {
    const ok = vg.trechos;
    const paradas = [], stopovers = [];
    const add = (c) => { if (c && c !== casa && c !== vg.inicio && !paradas.includes(c)) paradas.push(c); };
    ok.forEach((t, i) => {
      const prox = ok[i + 1];
      if (!prox) { if (!vg.fechada) add(t.d.cidade); return; }
      if (prox.o.cidade !== t.d.cidade) { add(t.d.cidade); add(prox.o.cidade); return; } // foi de outro jeito (carro, ônibus)
      const fica = prox.depUtc && t.arrUtc ? prox.depUtc - t.arrUtc >= 20 * 3600e3 : diasEntre(t.data, prox.data) >= 2;
      // "Stopover" nas notas do trecho que chega: parada no caminho, não é destino da viagem.
      if (fica && ehStopover(t)) { if (!stopovers.includes(t.d.cidade)) stopovers.push(t.d.cidade); } else if (fica) add(t.d.cidade);
    });
    if (!paradas.length && ok.length) {
      const longe = ok.reduce((m, t) => (distKm(ok[0].o, t.d) > distKm(ok[0].o, m.d) ? t : m), ok[0]);
      add(longe.d.cidade);
    }
    const primeira = ok.findIndex((t) => t.d.cidade === paradas[0]);
    let ultimaSaida = -1;
    for (let i = ok.length - 1; i >= 0; i--) if (ok[i].o.cidade === paradas[paradas.length - 1]) { ultimaSaida = i; break; }
    const parteOk = (i) => {
      // Só a volta para casa está cadastrada (falta a ida): não é "Ida".
      if (primeira < 0 && ok[ok.length - 1].d.cidade === casa && ok[0].o.cidade !== casa) return 'Volta';
      if (primeira < 0 || i <= primeira) return 'Ida';
      if (vg.fechada && ultimaSaida >= 0 && i >= ultimaSaida) return 'Volta';
      return 'Entre cidades';
    };
    const parte = {};
    ok.forEach((t, i) => { parte[t.id] = parteOk(i); });
    (vg.cancelados || []).forEach((t) => {
      const viz = ok.reduce((m, x) => (!m || Math.abs((x.depUtc || 0) - (t.depUtc || 0)) < Math.abs((m.depUtc || 0) - (t.depUtc || 0)) ? x : m), null);
      parte[t.id] = viz ? parte[viz.id] : 'Ida';
    });
    const todos = ordenarTrechos([...ok, ...(vg.cancelados || [])]);
    const nomes = paradas.length > 3 ? `${paradas.slice(0, 2).join(', ')} e mais ${paradas.length - 2}`
      : paradas.length > 1 ? `${paradas.slice(0, -1).join(', ')} e ${paradas[paradas.length - 1]}` : (paradas[0] || vg.inicio);
    const ini = todos[0], fim = todos[todos.length - 1];
    return {
      id: ini.id, titulo: nomes, paradas, stopovers, fechada: vg.fechada, trechos: todos,
      inicio: ini.data, fim: fim.data, dias: diasEntre(ini.data, fim.data) + 1, parte,
    };
  });
}

/**
 * Ordem real dos trechos. Com horário, pelo horário UTC; no mesmo dia sem horário (voos antigos),
 * pela corrente: quem chega numa cidade vem antes de quem sai dela.
 */
export function ordenarTrechos(voos) {
  const porDia = new Map();
  voos.forEach((v) => { if (!porDia.has(v.data)) porDia.set(v.data, []); porDia.get(v.data).push(v); });
  return [...porDia.keys()].sort().flatMap((dia) => {
    const g = porDia.get(dia);
    if (g.length < 2) return g;
    if (g.every((v) => v.depUtc)) return g.sort((a, b) => a.depUtc - b.depUtc);
    const resto = [...g].sort((a, b) => (a.depUtc || 0) - (b.depUtc || 0));
    const saida = [];
    const cid = (a) => (a ? a.cidade : '');
    while (resto.length) {
      const ult = saida[saida.length - 1];
      let i = ult ? resto.findIndex((v) => cid(v.o) === cid(ult.d)) : -1;
      if (i < 0) i = resto.findIndex((v) => !resto.some((w) => w !== v && cid(w.d) === cid(v.o)));
      if (i < 0) i = 0;
      saida.push(resto.splice(i, 1)[0]);
    }
    return saida;
  });
}

function diasEntre(a, b) {
  return Math.round((Date.UTC(...b.split('-').map((x, i) => Number(x) - (i === 1 ? 1 : 0))) - Date.UTC(...a.split('-').map((x, i) => Number(x) - (i === 1 ? 1 : 0)))) / 864e5);
}
