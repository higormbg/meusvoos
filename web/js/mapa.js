// Mapa grande, com zoom até a cidade e a pista do aeroporto (MapLibre GL, carregado só quando
// abre: ~1,4 MB, guardado no aparelho depois da primeira vez).
//   Satélite: Sentinel-2 sem nuvens (EOX) + nomes de cidades, fronteiras e pistas (OpenFreeMap).
//   Noite:    luzes das cidades (NASA Black Marble, pela EOX).
//   Mapa:     ruas do OpenFreeMap (claro ou escuro, conforme o tema).
// Por cima: a sombra da noite agora (com as luzes das cidades), as rotas, os aeroportos e o avião.
// Nada dos voos sai do aparelho: os servidores de mapa só recebem os pedaços (tiles) que aparecem
// na tela, como em qualquer mapa.

import { pontoSubsolar } from './sol.js?v=1.20.1';
import { fichaAviao, trechoDoAviao, pertoDeMim } from './aviao.js?v=1.20.1';
import { carregarTerra, texturaNoite, seguirReto } from './globo.js?v=1.20.1';

const MLV = '5.24.2';
const BASE = 'vendor/maplibre/';
const OFM = 'https://tiles.openfreemap.org';
const EOX = 'https://tiles.maps.eox.at/wmts/1.0.0';
const ANO_S2 = 2024;
const RAD = Math.PI / 180;
const MODOS = [['satelite', 'Satélite'], ['noite', 'Noite'], ['mapa', 'Mapa']];
// Texto de crédito pedido pela EOX (licença CC BY-NC-SA 4.0 para uso não comercial).
const CREDITO_S2 = `<a href="https://cloudless.eox.at" target="_blank" rel="noopener">EOxCloudless</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data ${ANO_S2})`;
const CREDITO_NASA = 'Luzes da noite: <a href="https://earthobservatory.nasa.gov/features/NightLights" target="_blank" rel="noopener">NASA Black Marble</a>';

let carregando = null;

/** Carrega a biblioteca do mapa (só na primeira vez que o mapa abre). */
export function carregarMapLibre() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  if (!carregando) {
    carregando = new Promise((resolve, reject) => {
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = `${BASE}maplibre-gl.css?v=${MLV}`;
      document.head.append(css);
      const s = document.createElement('script');
      s.src = `${BASE}maplibre-gl-csp.js?v=${MLV}`;
      s.onload = () => {
        if (!window.maplibregl) { reject(new Error('mapa')); return; }
        window.maplibregl.setWorkerUrl(new URL(`${BASE}maplibre-gl-csp-worker.js?v=${MLV}`, location.href).href);
        window.maplibregl.addProtocol('firme', baixarFirme);
        resolve(window.maplibregl);
      };
      s.onerror = () => { carregando = null; s.remove(); reject(new Error('mapa')); };
      document.head.append(s);
    });
  }
  return carregando;
}


/** Link que abre o Apple Maps do iPhone no lugar (grátis: é só um endereço, sem chave). */
export const appleMaps = ([lon, lat], nome) => `https://maps.apple.com/?ll=${Number(lat).toFixed(5)},${Number(lon).toFixed(5)}&q=${encodeURIComponent(nome)}`;

const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Arco de grande círculo entre dois aeroportos, com a longitude contínua (sem pular em ±180°). */
export function arcoGeo(a, b, passos = 96) {
  const v = (p) => [Math.cos(p.lat * RAD) * Math.cos(p.lon * RAD), Math.cos(p.lat * RAD) * Math.sin(p.lon * RAD), Math.sin(p.lat * RAD)];
  const A = v(a), B = v(b);
  const ang = Math.acos(Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])));
  const s = Math.sin(ang) || 1;
  const pts = [];
  let ant = null;
  for (let i = 0; i <= passos; i++) {
    const t = i / passos;
    const k1 = ang ? Math.sin((1 - t) * ang) / s : 1 - t, k2 = ang ? Math.sin(t * ang) / s : t;
    const x = k1 * A[0] + k2 * B[0], y = k1 * A[1] + k2 * B[1], z = k1 * A[2] + k2 * B[2];
    let lon = Math.atan2(y, x) / RAD;
    if (ant !== null) { while (lon - ant > 180) lon -= 360; while (lon - ant < -180) lon += 360; }
    ant = lon;
    pts.push([lon, Math.atan2(z, Math.hypot(x, y)) / RAD]);
  }
  return pts;
}

const aviaoGeo = (a) => ({ type: 'FeatureCollection', features: a ? [{ type: 'Feature', properties: { dir: Number(a.dir) || 0, estimada: Boolean(a.estimada) }, geometry: { type: 'Point', coordinates: [a.lon, a.lat] } }] : [] });

/** Aviões reais (api.ceu) na posição de agora, andando reto desde o último sinal. */
export function ceuGeo(r, agora = Date.now()) {
  const t = Date.parse(r && r.quando), min = (agora - t) / 60000;
  return { type: 'FeatureCollection', features: t && min < 40 ? r.avioes.map(([lat, lon, dir, vel, voo = '', modelo = '', alt = 0, sinal = '', reg = '', sobe = 0]) => {
    // Pousando ou taxiando, seguir reto erra logo (passaria da pista): anda no máximo 20 s.
    const p = seguirReto(lat, lon, dir, vel, alt < 900 && modelo ? Math.min(min, 0.33) : min);
    return { type: 'Feature', properties: { dir, voo, modelo, alt, vel, sinal, reg, sobe }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } };
  }) : [] };
}

// Zoom a partir do qual vale olhar a região (cabe um estado na tela).
const ZOOM_REGIAO = 5.5;

/** Aviões da região na frente; da amostra geral, só os que não se repetem. */
export function juntarRegiao(geral, regiao) {
  if (!regiao || !regiao.features.length) return geral;
  const ja = new Set(regiao.features.map((f) => f.properties.voo).filter(Boolean));
  return { type: 'FeatureCollection', features: [...regiao.features, ...geral.features.filter((f) => !ja.has(f.properties.voo))] };
}

/** GeoJSON das rotas, dos aeroportos e do avião (aviao pode ser função: posição estimada). */
export function dadosGeo({ rotas = [], pontos = [], aviao = null }) {
  return {
    rotas: { type: 'FeatureCollection', features: rotas.map((r) => ({ type: 'Feature', properties: { n: r.n || 1, futura: Boolean(r.futura), destaque: Boolean(r.destaque) }, geometry: { type: 'LineString', coordinates: arcoGeo(r.a, r.b) } })) },
    aeros: { type: 'FeatureCollection', features: pontos.map((p) => ({ type: 'Feature', properties: { iata: p.iata, cidade: p.cidade || '', nome: p.nome || '', n: p.n || 0 }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })) },
    aviao: aviaoGeo(typeof aviao === 'function' ? aviao() : aviao),
  };
}

// ---------- Sombra da noite (com as luzes das cidades) ----------

// A imagem cobre o mundo em Mercator (o que o mapa usa por baixo, até 85° de latitude).
const SOMBRA_W = 2048, SOMBRA_H = 1536, LAT_MAX = 85.0511;
const CANTOS = [[-180, LAT_MAX], [180, LAT_MAX], [180, -LAT_MAX], [-180, -LAT_MAX]];

function pintarSombra(canvas, quando = new Date()) {
  const g = canvas.getContext('2d');
  const img = g.createImageData(SOMBRA_W, SOMBRA_H);
  const d = img.data;
  const sol = pontoSubsolar(quando);
  const sd = Math.sin(sol.lat * RAD), cd = Math.cos(sol.lat * RAD);
  const tex = texturaNoite();
  const cosH = new Float32Array(SOMBRA_W), colTex = new Uint16Array(SOMBRA_W);
  for (let i = 0; i < SOMBRA_W; i++) {
    const lon = -180 + (i + 0.5) / SOMBRA_W * 360;
    cosH[i] = Math.cos((lon - sol.lon) * RAD);
    if (tex) colTex[i] = Math.min(tex.w - 1, Math.floor((lon + 180) / 360 * tex.w));
  }
  for (let j = 0; j < SOMBRA_H; j++) {
    const yMerc = Math.PI * (1 - 2 * (j + 0.5) / SOMBRA_H); // 85,0511° é exatamente onde o Mercator chega a π
    const lat = Math.atan(Math.sinh(yMerc));
    const a = Math.sin(lat) * sd, b = Math.cos(lat) * cd;
    const linTex = tex ? Math.min(tex.h - 1, Math.floor((90 - lat / RAD) / 180 * tex.h)) * tex.w : 0;
    for (let i = 0; i < SOMBRA_W; i++) {
      const s = a + b * cosH[i];
      let t = (s + 0.1) / 0.18; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const noite = 1 - t * t * (3 - 2 * t);
      const o = (j * SOMBRA_W + i) * 4;
      if (noite < 0.004) { d[o + 3] = 0; continue; }
      if (tex) {
        const p = tex.noite[linTex + colTex[i]];
        d[o] = Math.min(255, (p & 255) * 1.6); d[o + 1] = Math.min(255, ((p >>> 8) & 255) * 1.6); d[o + 2] = Math.min(255, ((p >>> 16) & 255) * 1.6);
      } else { d[o] = 4; d[o + 1] = 8; d[o + 2] = 20; }
      d[o + 3] = noite * 190;
    }
  }
  g.putImageData(img, 0, 0);
}

// ---------- Continentes e oceanos (rótulos locais, como no globo do Flighty) ----------

const LUGARES = [
  ['América do Norte', -100, 45, 'c'], ['América do Sul', -60, -15, 'c'], ['Europa', 15, 52, 'c'], ['África', 20, 5, 'c'],
  ['Ásia', 90, 45, 'c'], ['Oceania', 134, -25, 'c'], ['Antártida', 0, -78, 'c'],
  ['Oceano Atlântico Norte', -40, 30, 'o'], ['Oceano Atlântico Sul', -15, -25, 'o'], ['Oceano Pacífico Norte', -150, 25, 'o'],
  ['Oceano Pacífico Sul', -120, -30, 'o'], ['Oceano Índico', 78, -20, 'o'], ['Oceano Ártico', 0, 84, 'o'],
];
const lugaresGeo = () => ({ type: 'FeatureCollection', features: LUGARES.map(([nome, lon, lat, tipo]) => ({ type: 'Feature', properties: { nome, tipo }, geometry: { type: 'Point', coordinates: [lon, lat] } })) });

// ---------- Estilos ----------

const CEU = { 'sky-color': '#0b1d33', 'horizon-color': '#4d8fd6', 'fog-color': '#0b1d33', 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 7, 0] };
const NOME = ['coalesce', ['get', 'name:pt'], ['get', 'name_int'], ['get', 'name']];

/**
 * Camadas de referência por cima das fotos: fronteiras, estradas, pistas e nomes de lugares.
 * Todas a partir do zoom 3: os pedaços do mapa do mundo inteiro (zoom 0 a 2) passam de 1 MB cada,
 * e no globo de longe a foto sozinha já basta (economiza dados móveis).
 */
function camadasReferencia(claro) {
  const txt = claro ? '#ffffff' : '#f2f5fa', halo = 'rgba(0,0,0,.75)';
  return [
    { id: 'ref-fronteira', type: 'line', source: 'omt', 'source-layer': 'boundary', minzoom: 3, filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': 'rgba(255,255,255,.55)', 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.5, 6, 1.2] } },
    { id: 'ref-estado', type: 'line', source: 'omt', 'source-layer': 'boundary', minzoom: 4, filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': 'rgba(255,255,255,.3)', 'line-dasharray': [3, 2], 'line-width': 0.8 } },
    { id: 'ref-estrada', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 8, filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]], paint: { 'line-color': 'rgba(255,236,190,.45)', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.6, 14, 2.5] } },
    { id: 'ref-rua', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 12, filter: ['in', ['get', 'class'], ['literal', ['secondary', 'tertiary', 'minor']]], paint: { 'line-color': 'rgba(255,255,255,.3)', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.4, 16, 2] } },
    { id: 'ref-pista', type: 'line', source: 'omt', 'source-layer': 'aeroway', minzoom: 10, filter: ['in', ['get', 'class'], ['literal', ['runway', 'taxiway']]], paint: { 'line-color': ['match', ['get', 'class'], 'runway', 'rgba(255,255,255,.85)', 'rgba(255,209,102,.7)'], 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 10, ['match', ['get', 'class'], 'runway', 1.2, 0.4], 16, ['match', ['get', 'class'], 'runway', 24, 6]] } },
    { id: 'ref-aeroporto', type: 'symbol', source: 'omt', 'source-layer': 'aerodrome_label', minzoom: 10, layout: { 'text-field': NOME, 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-offset': [0, 1.2], 'text-max-width': 9 }, paint: { 'text-color': '#ffd166', 'text-halo-color': halo, 'text-halo-width': 1.2 } },
    { id: 'ref-vila', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 11, filter: ['in', ['get', 'class'], ['literal', ['village', 'suburb', 'neighbourhood']]], layout: { 'text-field': NOME, 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-max-width': 8 }, paint: { 'text-color': txt, 'text-halo-color': halo, 'text-halo-width': 1.2 } },
    { id: 'ref-cidade-peq', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 7, filter: ['==', ['get', 'class'], 'town'], layout: { 'text-field': NOME, 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-max-width': 8 }, paint: { 'text-color': txt, 'text-halo-color': halo, 'text-halo-width': 1.2 } },
    { id: 'ref-cidade', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 3, filter: ['==', ['get', 'class'], 'city'], layout: { 'text-field': NOME, 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 3, 11, 10, 16], 'text-max-width': 8, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': txt, 'text-halo-color': halo, 'text-halo-width': 1.4 } },
    { id: 'ref-pais', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 3, maxzoom: 6, filter: ['==', ['get', 'class'], 'country'], layout: { 'text-field': NOME, 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 1, 10, 5, 14], 'text-transform': 'uppercase', 'text-letter-spacing': 0.08, 'text-max-width': 7 }, paint: { 'text-color': 'rgba(255,255,255,.85)', 'text-halo-color': halo, 'text-halo-width': 1.2 } },
  ];
}

/** Endereço firme://… : o mesmo https://…, com até 3 tentativas (internet de celular oscila). */
export async function baixarFirme({ url }, controle, espera = 1200) {
  const real = url.replace(/^firme:/, 'https:'), sinal = controle && controle.signal;
  for (let vez = 1; ; vez++) {
    try {
      const res = await fetch(real, { signal: sinal });
      if (!res.ok) throw new Error(`AJAXError: ${res.status}`);
      return { data: await res.arrayBuffer() };
    } catch (e) {
      if (vez >= 3 || (sinal && sinal.aborted) || navigator.onLine === false) throw e;
      await new Promise((ok) => { setTimeout(ok, vez * espera); });
      if (sinal && sinal.aborted) throw e;
    }
  }
}

function estiloFotos(modo) {
  const noite = modo === 'noite';
  return {
    version: 8,
    projection: { type: 'globe' },
    sky: CEU,
    glyphs: `${OFM}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      foto: noite
        ? { type: 'raster', tiles: [`firme://${EOX.slice(8)}/blackmarble_3857/default/g/{z}/{y}/{x}.jpg`], tileSize: 256, maxzoom: 8, attribution: 'Noite: NASA Earth Observatory, mapa por <a href="https://maps.eox.at" target="_blank" rel="noopener">EOX</a>' }
        : { type: 'raster', tiles: [`firme://${EOX.slice(8)}/s2cloudless-${ANO_S2}_3857/default/g/{z}/{y}/{x}.jpg`], tileSize: 256, maxzoom: 14, attribution: CREDITO_S2 },
      omt: { type: 'vector', url: `${OFM}/planet` },
    },
    layers: [
      { id: 'fundo', type: 'background', paint: { 'background-color': noite ? '#020409' : '#0b1d33' } },
      { id: 'foto', type: 'raster', source: 'foto', paint: { 'raster-fade-duration': 150 } },
      ...camadasReferencia(!noite),
    ],
  };
}

async function estiloRuas() {
  // Sempre o estilo claro: com a sombra da noite por cima, o lado do dia fica claro e o da noite
  // escuro com as luzes das cidades. (No estilo escuro, o dia parecia noite.)
  const nome = 'liberty';
  const res = await fetch(`${OFM}/styles/${nome}`);
  if (!res.ok) throw new Error(`estilo ${res.status}`);
  const st = await res.json();
  st.projection = { type: 'globe' };
  st.sky = CEU;
  return emPortugues(fotosFirmes(st));
}

/** As camadas de foto do estilo (o relevo) também baixam com nova tentativa. */
export function fotosFirmes(st) {
  for (const f of Object.values(st.sources || {})) if (f.type === 'raster' && Array.isArray(f.tiles)) f.tiles = f.tiles.map((t) => t.replace(/^https:/, 'firme:'));
  return st;
}

/** Nomes do mapa em português quando o OpenStreetMap tem (name:pt); senão, o nome original. */
export function emPortugues(st) {
  for (const l of st.layers || []) {
    const tf = l.layout && l.layout['text-field'];
    if (Array.isArray(tf) && JSON.stringify(tf).includes('"name')) l.layout['text-field'] = ['coalesce', ['get', 'name:pt'], tf];
  }
  return st;
}

// ---------- Mapa ----------

const TEXTOS = {
  'Map.Title': 'Mapa', 'AttributionControl.ToggleAttribution': 'Mostrar ou esconder os créditos', 'Popup.Close': 'Fechar', 'Marker.Title': 'Marcador',
};

/**
 * A noite some ao chegar perto: a imagem dela é do mundo inteiro (~20 km por ponto), então na
 * cidade virava um borrão escuro por cima da foto. Do zoom 7 em diante, a foto fica limpa.
 */
const opacidadeSombra = (max) => ['interpolate', ['linear'], ['zoom'], 4, max, 7, 0];

const TOQUE = 22;
/** Aeroporto mais perto do toque (features do mapa, ponto na tela, projeção lon/lat → tela). */
export function maisPerto(feats, ponto, projetar) {
  let melhor = null, menor = Infinity;
  (feats || []).forEach((f) => {
    const q = projetar(f.geometry.coordinates), d = Math.hypot(q.x - ponto.x, q.y - ponto.y);
    if (d < menor) { menor = d; melhor = f; }
  });
  return melhor;
}

/**
 * Abre o mapa dentro de `caixa`. ctx: { rotas, pontos, aviao, foco: [[lon,lat],...], visao: {lon,lat,zoom} }.
 * Devolve { destruir() }.
 */
export async function abrirMapa(caixa, ctx, { aoErro = () => {}, aoMudarModo = () => {}, buscarRegiao = null, buscarRota = null } = {}) {
  const [ml] = await Promise.all([carregarMapLibre(), carregarTerra().catch(() => {})]);
  if (!caixa.isConnected) return { destruir() {} };
  let modo = 'satelite';
  try { modo = localStorage.getItem('mv_mapa_modo') || 'satelite'; } catch { /* sem armazenamento */ }
  if (!MODOS.some(([m]) => m === modo)) modo = 'satelite';

  const geo = dadosGeo(ctx);
  const foco = ctx.foco && ctx.foco.length ? ctx.foco : (ctx.pontos || []).map((p) => [p.lon, p.lat]);
  const v = ctx.visao || { lon: -50, lat: -15, zoom: 1 };
  let estilo;
  if (modo === 'mapa') {
    // Sem o estilo das ruas, abre no satélite (e as cores das rotas e o botão acompanham).
    try { estilo = await estiloRuas(); } catch { modo = 'satelite'; }
    if (!caixa.isConnected) return { destruir() {} };
  }
  const map = new ml.Map({
    container: caixa,
    style: estilo || estiloFotos(modo),
    locale: TEXTOS,
    // Além disso as fotos só borram (14 é o detalhe máximo delas); de longe, o globo não vira um pontinho.
    minZoom: 0.3,
    maxZoom: 17,
    center: [v.lon, v.lat],
    // O globo pequeno com zoom 1 ocupa ~92% da largura; no MapLibre isso é perto do zoom 1,3 num celular.
    zoom: Math.max(0.6, Math.log2(Math.max(1, v.zoom)) + 1.1),
    attributionControl: { compact: true, customAttribution: CREDITO_NASA },
    pixelRatio: Math.min(2, window.devicePixelRatio || 1),
    maxPitch: 60,
    fadeDuration: 150,
  });
  map.touchZoomRotate.disableRotation();
  map.dragRotate.disable();

  const sombra = document.createElement('canvas');
  sombra.width = SOMBRA_W; sombra.height = SOMBRA_H;
  let sombraDe = 0; // quando foi pintada (custa ~3 milhões de pixels: só pinta se for aparecer)
  function atualizarSombra() {
    if (modo === 'noite' || Date.now() - sombraDe < 240000) return;
    pintarSombra(sombra);
    sombraDe = Date.now();
    const src = map.getSource('sombra');
    if (src && src.play) { src.play(); src.pause(); map.triggerRepaint(); }
  }

  function iconeAviao(fundo = '#ffd166') {
    const s = 56, c = document.createElement('canvas');
    c.width = s; c.height = s;
    const g = c.getContext('2d');
    g.translate(s / 2, s / 2);
    g.beginPath();
    // Silhueta simples: fuselagem, asas e cauda, apontando para cima (norte).
    g.moveTo(0, -24); g.quadraticCurveTo(3.5, -20, 3.5, -12); g.lineTo(3.5, -4); g.lineTo(22, 6); g.lineTo(22, 10); g.lineTo(3.5, 5);
    g.lineTo(3, 15); g.lineTo(9, 20); g.lineTo(9, 23); g.lineTo(0, 20.5); g.lineTo(-9, 23); g.lineTo(-9, 20); g.lineTo(-3, 15);
    g.lineTo(-3.5, 5); g.lineTo(-22, 10); g.lineTo(-22, 6); g.lineTo(-3.5, -4); g.lineTo(-3.5, -12); g.quadraticCurveTo(-3.5, -20, 0, -24); g.closePath();
    g.lineWidth = 3; g.strokeStyle = 'rgba(8,20,40,.9)'; g.stroke();
    g.fillStyle = fundo; g.fill();
    return g.getImageData(0, 0, s, s);
  }

  // Onde a pessoa está: só depois de tocar no botão, e só enquanto o mapa está aberto.
  let eu = null;
  const euGeo = () => ({ type: 'FeatureCollection', features: eu ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [eu.lon, eu.lat] } }] : [] });
  let ceu = null, regiao = null;
  const ceuDados = () => juntarRegiao(ceuGeo(ceu), regiao && map.getZoom() >= ZOOM_REGIAO ? ceuGeo(regiao) : null);
  function adicionarCamadas() {
    const ruas = modo === 'mapa';
    const claro = ruas;
    const primeiroTexto = (map.getStyle().layers || []).find((l) => l.type === 'symbol');
    if (modo !== 'noite') {
      atualizarSombra();
      map.addSource('sombra', { type: 'canvas', canvas: sombra, coordinates: CANTOS, animate: false });
      map.addLayer({ id: 'sombra', type: 'raster', source: 'sombra', paint: { 'raster-opacity': opacidadeSombra(ruas ? 0.9 : 1), 'raster-fade-duration': 0 } }, primeiroTexto && primeiroTexto.id);
    }
    if (!ruas) {
      map.addSource('lugares', { type: 'geojson', data: lugaresGeo() });
      const comum = { type: 'symbol', source: 'lugares', maxzoom: 3.2 };
      map.addLayer({ ...comum, id: 'lugares-continentes', filter: ['==', ['get', 'tipo'], 'c'],
        layout: { 'text-field': ['upcase', ['get', 'nome']], 'text-font': ['Noto Sans Bold'], 'text-size': 15, 'text-letter-spacing': 0.3, 'text-max-width': 8 },
        paint: { 'text-color': 'rgba(255,255,255,.92)', 'text-halo-color': 'rgba(0,0,0,.7)', 'text-halo-width': 1.2 } });
      map.addLayer({ ...comum, id: 'lugares-oceanos', filter: ['==', ['get', 'tipo'], 'o'],
        layout: { 'text-field': ['get', 'nome'], 'text-font': ['Noto Sans Italic'], 'text-size': 12, 'text-letter-spacing': 0.05, 'text-max-width': 7 },
        paint: { 'text-color': 'rgba(170,215,255,.9)', 'text-halo-color': 'rgba(0,0,0,.6)', 'text-halo-width': 1 } });
    }
    map.addSource('rotas', { type: 'geojson', data: geo.rotas });
    map.addSource('aeros', { type: 'geojson', data: geo.aeros });
    map.addSource('aviao', { type: 'geojson', data: geo.aviao });
    const linha = claro ? '#1769c2' : '#ffffff', futura = claro ? '#1769c2' : '#8fd0ff';
    // Aviões reais, atrás das rotas; o número do voo aparece com zoom.
    map.addSource('ceu', { type: 'geojson', data: ceuDados() });
    if (!map.hasImage('aviao-ceu')) map.addImage('aviao-ceu', iconeAviao('#ffffff'), { pixelRatio: 2 });
    map.addLayer({ id: 'ceu', type: 'symbol', source: 'ceu', layout: { 'icon-image': 'aviao-ceu', 'icon-size': ['interpolate', ['linear'], ['zoom'], 1, 0.4, 5, 0.7, 9, 1], 'icon-rotate': ['get', 'dir'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
      'text-field': ['step', ['zoom'], '', 4, ['get', 'voo']], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 1.4], 'text-anchor': 'top', 'text-optional': true },
    paint: { 'icon-opacity': 0.9, 'text-color': claro ? '#0b1220' : '#ffffff', 'text-halo-color': claro ? '#ffffff' : 'rgba(0,0,0,.8)', 'text-halo-width': 1.2 } });
    const largura = ['interpolate', ['linear'], ['zoom'], 1, ['+', 1.2, ['*', 0.35, ['ln', ['get', 'n']]]], 8, ['+', 2.5, ['*', 0.5, ['ln', ['get', 'n']]]]];
    map.addLayer({ id: 'rotas-sombra', type: 'line', source: 'rotas', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': claro ? 'rgba(255,255,255,.8)' : 'rgba(0,0,0,.45)', 'line-width': ['+', largura, 2], 'line-blur': 1.5 } });
    map.addLayer({ id: 'rotas', type: 'line', source: 'rotas', filter: ['all', ['!', ['get', 'futura']], ['!', ['get', 'destaque']]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': linha, 'line-width': largura, 'line-opacity': 0.95 } });
    map.addLayer({ id: 'rotas-futuras', type: 'line', source: 'rotas', filter: ['all', ['get', 'futura'], ['!', ['get', 'destaque']]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': futura, 'line-width': largura, 'line-dasharray': [2, 2] } });
    map.addLayer({ id: 'rotas-destaque', type: 'line', source: 'rotas', filter: ['get', 'destaque'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': claro ? '#1769c2' : '#62b4ff', 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 2.6, 8, 4.5] } });
    map.addLayer({ id: 'aeros', type: 'circle', source: 'aeros', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 3.5, 10, 7], 'circle-color': claro ? '#0b1220' : '#ffffff', 'circle-stroke-color': claro ? '#ffffff' : 'rgba(8,20,40,.9)', 'circle-stroke-width': 1.6 } });
    map.addLayer({ id: 'aeros-nome', type: 'symbol', source: 'aeros', layout: { 'text-field': ['get', 'iata'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-variable-anchor': ['bottom-left', 'top-left', 'bottom-right', 'top-right', 'left', 'right'], 'text-radial-offset': 0.55, 'text-justify': 'auto', 'symbol-sort-key': ['-', 0, ['get', 'n']] }, paint: { 'text-color': claro ? '#0b1220' : '#ffffff', 'text-halo-color': claro ? '#ffffff' : 'rgba(0,0,0,.8)', 'text-halo-width': 1.4 } });
    map.addSource('eu', { type: 'geojson', data: euGeo() });
    map.addLayer({ id: 'eu-halo', type: 'circle', source: 'eu', paint: { 'circle-radius': 18, 'circle-color': '#0a84ff', 'circle-opacity': 0.22 } });
    map.addLayer({ id: 'eu', type: 'circle', source: 'eu', paint: { 'circle-radius': 7, 'circle-color': '#0a84ff', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 } });
    if (!map.hasImage('aviao')) map.addImage('aviao', iconeAviao(), { pixelRatio: 2 });
    map.addLayer({ id: 'aviao', type: 'symbol', source: 'aviao', layout: { 'icon-image': 'aviao', 'icon-rotate': ['get', 'dir'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: { 'icon-opacity': ['case', ['get', 'estimada'], 0.85, 1] } });
  }

  map.on('style.load', adicionarCamadas);

  // Enquadra as rotas. Uma rota só: aproxima até caber; muitas: mostra o globo inteiro.
  function enquadrar(animar = true) {
    if (!foco.length) return;
    let w = Infinity, e = -Infinity, s = Infinity, n = -Infinity;
    foco.forEach(([lo, la]) => { w = Math.min(w, lo); e = Math.max(e, lo); s = Math.min(s, la); n = Math.max(n, la); });
    if (e - w > 180) { map.easeTo({ center: [-50, -10], zoom: 1, duration: animar ? 800 : 0 }); return; }
    map.fitBounds([[w, s], [e, n]], { padding: { top: 110, bottom: 90, left: 40, right: 40 }, maxZoom: 9, duration: animar ? 900 : 0 });
  }
  map.once('load', () => {
    // Créditos fechados no começo (um toque no "i" abre).
    const cred = caixa.querySelector('.maplibregl-ctrl-attrib');
    if (cred) cred.classList.remove('maplibregl-compact-show');
    if (ctx.enquadrar !== false) enquadrar(true);
  });

  // Toque num aeroporto: nome, cidade e quantas vezes voou dali.
  let popup = null;
  // Toque num avião real: o balão anda junto com ele e completa com a rota quando ela chega.
  let seguido = null; // { voo, rotas: null enquanto busca }
  const pintarAviao = (f) => {
    const [lon, lat] = f.geometry.coordinates, html = fichaAviao(f.properties, seguido.rotas && trechoDoAviao(seguido.rotas, { lat, lon, dir: f.properties.dir, alt: f.properties.alt }), { lat, lon, buscando: !seguido.rotas });
    popup.setLngLat([lon, lat]);
    if (html !== seguido.html) { seguido.html = html; popup.setHTML(html); }
  };
  async function abrirAviao(f) {
    const v = f.properties, meu = { voo: v.voo, rotas: buscarRota && /^[A-Z]{3}\d/.test(v.sinal || '') ? null : [], html: '' };
    const caixaPopup = new ml.Popup({ closeButton: false, offset: 12, maxWidth: '290px', className: 'mapa-popup' }).setLngLat(f.geometry.coordinates);
    seguido = meu; popup = caixaPopup;
    pintarAviao(f);
    popup.addTo(map);
    popup.on('close', () => { if (seguido === meu) seguido = null; });
    if (meu.rotas) return;
    try { meu.rotas = await buscarRota(v.sinal); } catch { meu.rotas = []; }
    if (seguido === meu && !fechado) pintarAviao(ceuDados().features.find((x) => x.properties.voo === meu.voo) || f);
  }
  // A bolinha tem uns 7 px; o dedo, uns 44: vale o aeroporto mais perto do toque.
  map.on('click', (e) => {
    if (!map.getLayer('aeros') || !map.getLayer('ceu')) return;
    const { x, y } = e.point;
    const perto = map.queryRenderedFeatures([[x - TOQUE, y - TOQUE], [x + TOQUE, y + TOQUE]], { layers: ['aeros', 'aeros-nome'] });
    const f = maisPerto(perto, e.point, (c) => map.project(c));
    if (popup) { popup.remove(); popup = null; }
    if (!f) {
      const a = maisPerto(map.queryRenderedFeatures([[x - TOQUE, y - TOQUE], [x + TOQUE, y + TOQUE]], { layers: ['ceu'] }), e.point, (c) => map.project(c));
      if (!a) return;
      abrirAviao(a);
      return;
    }
    const p = f.properties;
    popup = new ml.Popup({ closeButton: false, offset: 12, className: 'mapa-popup' })
      .setLngLat(f.geometry.coordinates)
      .setHTML(`<b>${escHtml(p.iata)}</b> · ${escHtml(p.cidade)}<br><span>${escHtml(p.nome)}</span>${Number(p.n) ? `<br><a href="#/lista/aeroporto/${encodeURIComponent(p.iata)}/todos">${escHtml(`${p.n} ${Number(p.n) === 1 ? 'voo' : 'voos'} · ver`)}</a>` : ''}<br><a href="${appleMaps(f.geometry.coordinates, p.nome || p.iata)}" target="_blank" rel="noopener">Abrir no app Mapas</a>`)
      .addTo(map);
  });
  map.on('mouseenter', 'aeros', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'aeros', () => { map.getCanvas().style.cursor = ''; });

  // Pedaço que não chegou (internet oscilando): as fotos já tentam de novo no download (firme://); os
  // desenhos do mapa são pedidos de novo aqui. (refreshTiles em foto que falhou derruba o MapLibre 5.)
  // Só avisa se o mesmo pedaço falhar até o fim, porque quase sempre a segunda resolve.
  let avisouErro = false;
  const falhas = new Map();
  map.on('error', (ev) => {
    const msg = String((ev && ev.error && ev.error.message) || '');
    if (!/AJAXError|Failed to fetch|NetworkError|Load failed/.test(msg)) return;
    const c = ev.tile && ev.tile.tileID && ev.tile.tileID.canonical, k = c ? `${ev.sourceId}/${c.z}/${c.x}/${c.y}` : msg.slice(0, 80);
    const n = (falhas.get(k) || 0) + 1;
    falhas.set(k, n);
    const fonte = map.getSource(ev.sourceId);
    if (c && fonte && fonte.type === 'vector' && n < 3 && navigator.onLine !== false) {
      setTimeout(() => { try { if (map.getSource(ev.sourceId)) map.refreshTiles(ev.sourceId, [{ z: c.z, x: c.x, y: c.y }]); } catch { /* mapa fechado ou trocado */ } }, n * 1500);
      return;
    }
    if (!avisouErro) { avisouErro = true; aoErro(navigator.onLine === false ? 'Sem internet: o mapa precisa de conexão.' : 'Parte do mapa não carregou. Tente de novo em instantes.'); }
  });

  // O avião estimado anda pela rota: atualiza a cada 30 s.
  const moverAviao = () => {
    const src = typeof ctx.aviao === 'function' && !document.hidden && map.getSource('aviao');
    if (src) src.setData(aviaoGeo(ctx.aviao()));
  };
  const relogioAviao = setInterval(moverAviao, 30000);
  // Os aviões reais andam a cada segundo com zoom (dá para ver) e a cada 10 s de longe.
  let ceuPasso = 0;
  const moverCeu = () => {
    const src = (ceu || regiao) && !document.hidden && (map.getZoom() >= 6 || ceuPasso++ % 10 === 0) && map.getSource('ceu');
    if (!src) return;
    const dados = ceuDados(), f = seguido && popup && dados.features.find((x) => x.properties.voo === seguido.voo);
    src.setData(dados);
    if (f) pintarAviao(f);
  };
  const relogioCeu = setInterval(moverCeu, 1000);

  // Com zoom, busca os aviões da região na tela: ao parar de mexer e a cada minuto.
  let regiaoEm = 0, regiaoOnde = null, regiaoVez = 0, regiaoBoa = false;
  async function verRegiao() {
    if (!buscarRegiao || document.hidden || map.getZoom() < ZOOM_REGIAO) return;
    const c = map.getCenter().wrap(), b = map.getBounds(), canto = b.getNorthEast();
    const raio = Math.min(250, Math.ceil(Math.hypot(canto.lat - c.lat, (canto.lng - map.getCenter().lng) * Math.cos(c.lat * RAD)) * 60));
    const longe = !regiaoOnde || Math.hypot(c.lat - regiaoOnde.lat, c.lng - regiaoOnde.lon) * 60 > regiaoOnde.raio * 0.4 || raio > regiaoOnde.raio * 1.3;
    if (!longe && Date.now() - regiaoEm < 55000) return;
    regiaoBoa = false; regiaoEm = Date.now(); regiaoOnde = { lat: c.lat, lon: c.lng, raio };
    const vez = ++regiaoVez;
    let r = null;
    try { r = await buscarRegiao({ lat: c.lat, lon: c.lng, raio }); } catch { return; }
    if (fechado || vez !== regiaoVez || !r || !r.quando) return;
    regiao = r; regiaoBoa = true; ceuPasso = 0; moverCeu();
  }
  let esperaRegiao = 0, contar = null;
  map.on('moveend', () => {
    clearTimeout(esperaRegiao);
    esperaRegiao = setTimeout(async () => {
      const c = contar; contar = null;
      await verRegiao();
      if (c && !fechado && eu) c(regiaoBoa ? pertoDeMim(ceuGeo(regiao).features.map((f) => ({ ...f.properties, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] })), eu) : 'Não deu para buscar os aviões agora. Tente de novo em instantes.');
    }, 700);
  });
  /** Vai até onde a pessoa está e conta os aviões em volta. aoContar recebe a frase pronta. */
  function localizar(p, aoContar) {
    if (fechado) return;
    eu = { lat: p.lat, lon: p.lon };
    const src = map.getSource('eu');
    if (src) src.setData(euGeo());
    if (popup) { popup.remove(); popup = null; }
    contar = aoContar;
    map.flyTo({ center: [p.lon, p.lat], zoom: 8.5, duration: 1600 });
  }
  const relogioRegiao = setInterval(verRegiao, 15000);
  window.addEventListener('mv-posicao', moverAviao);

  // A sombra da noite anda com o Sol: repinta a cada 5 minutos.
  const relogio = setInterval(() => { if (!document.hidden) atualizarSombra(); }, 300000);
  // Voltou para o app depois de um tempo: acerta o avião e a noite na hora, sem esperar o relógio.
  const voltou = () => { if (!document.hidden) { moverAviao(); atualizarSombra(); } };
  document.addEventListener('visibilitychange', voltou);

  let pedido = 0, fechado = false;
  async function trocarModo(novo) {
    if (!MODOS.some(([m]) => m === novo)) return;
    const meu = ++pedido; // toques seguidos: só vale o último
    aoMudarModo(novo);
    if (novo === modo) return;
    try {
      const st = novo === 'mapa' ? await estiloRuas() : estiloFotos(novo);
      if (meu !== pedido || fechado) return;
      if (popup) { popup.remove(); popup = null; }
      modo = novo;
      map.setStyle(st, { diff: false });
      try { localStorage.setItem('mv_mapa_modo', modo); } catch { /* sem armazenamento */ }
    } catch {
      if (meu !== pedido || fechado) return;
      aoErro('Não deu para trocar o mapa agora. Confira a internet.');
      aoMudarModo(modo);
    }
  }

  return {
    mapa: map,
    get modo() { return modo; },
    trocarModo,
    enquadrar,
    localizar,
    ceu(r) { if (fechado) return; ceu = r; ceuPasso = 0; moverCeu(); },
    destruir() { fechado = true; clearInterval(relogioCeu); clearInterval(relogioRegiao); clearTimeout(esperaRegiao); clearInterval(relogio); clearInterval(relogioAviao); window.removeEventListener('mv-posicao', moverAviao); document.removeEventListener('visibilitychange', voltou); if (popup) popup.remove(); map.remove(); },
  };
}

export const MODOS_MAPA = MODOS;
