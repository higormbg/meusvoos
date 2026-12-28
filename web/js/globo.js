// Globo 3D em canvas, sem bibliotecas: projeção ortográfica pixel a pixel sobre as imagens da
// Terra da NASA (Blue Marble de dia, Black Marble de noite, equirretangulares 2048×1024), com o
// lado da noite onde o Sol está posto agora. Rotas em arco e aeroportos por cima.
// Arrastar para o lado gira o globo; para cima ou para baixo, a página rola normalmente (o globo
// pequeno não "prende" o dedo). Um toque ou a pinça abrem o mapa grande, que tem zoom de verdade.
// Sem aoTocar (ex.: computador com roda do mouse), a pinça e a roda aproximam o próprio globo.
// De perto (voo curto), a foto do mundo fica esticada: aí o globo suaviza a foto e busca só os
// pedaços nítidos da região na tela (mesmas imagens da NASA, servidas pela EOX, como no mapa grande).
// Se as imagens não carregarem, usa a máscara simples de terra e mar (data/terra.png).

import { pontoSubsolar } from './sol.js?v=1.20.2';

const RAD = Math.PI / 180;
let MASCARA = null; // { w, h, bits: Uint8Array }
let TEX = null; // { w, h, dia: Uint32Array, noite: Uint32Array }
let carregando = null;

const quadro = () => new Promise((ok) => { setTimeout(ok, 60); });

/**
 * Baixa uma imagem e devolve os pixels, só depois de TODA decodificada. O Safari às vezes avisa que
 * carregou com a foto pela metade: o resto vinha vazio e o mapa saía em faixas pretas (28/12/2026).
 * Foto não tem transparência: se a última linha veio vazia, espera e desenha de novo; se não
 * completar, conta como falha (quem chamou tenta outra vez ou usa a foto do app).
 */
export async function pixels(src, { deFora = false, opaca = true } = {}) {
  const img = new Image();
  if (deFora) img.crossOrigin = 'anonymous';
  const chegou = new Promise((ok, falha) => { img.onload = ok; img.onerror = () => falha(new Error(src)); });
  img.src = src;
  await chegou;
  if (img.decode) await img.decode().catch(() => { /* confere pelos pixels, abaixo */ });
  const c = document.createElement('canvas');
  const w = img.naturalWidth, h = img.naturalHeight;
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  try {
    for (let vez = 0; vez < 4; vez++) {
      if (vez) await quadro();
      g.drawImage(img, 0, 0);
      const fim = g.getImageData(0, h - 1, w, 1).data;
      let inteira = true;
      for (let k = 3; k < fim.length; k += 4) if (fim[k] !== 255) { inteira = false; break; }
      if (inteira || !opaca) return { w, h, data: g.getImageData(0, 0, w, h).data };
    }
  } finally { c.width = c.height = 0; } // o iPhone tem limite de memória para canvas: devolve já
  throw new Error(`imagem incompleta: ${src}`);
}

/** Imagem das luzes da noite (para a sombra do mapa grande), depois de carregarTerra(). */
export function texturaNoite() { return TEX ? { w: TEX.w, h: TEX.h, noite: TEX.noite } : null; }

/** Carrega as imagens da NASA (uma vez por sessão; o service worker guarda no aparelho). */
export function carregarTerra() {
  if (TEX || MASCARA) return Promise.resolve();
  if (!carregando) {
    carregando = Promise.all([pixels('data/terra-dia.jpg?v=1'), pixels('data/terra-noite.jpg?v=1')])
      .then(([d, n]) => {
        if (d.w !== n.w || d.h !== n.h) throw new Error('tamanhos');
        TEX = { w: d.w, h: d.h, dia: new Uint32Array(d.data.buffer), noite: new Uint32Array(n.data.buffer) };
      })
      .catch(() => pixels('data/terra.png', { opaca: false }).then((m) => {
        const bits = new Uint8Array(m.w * m.h);
        for (let i = 0; i < bits.length; i++) bits[i] = m.data[i * 4] > 127 ? 1 : 0;
        MASCARA = { w: m.w, h: m.h, bits };
      }))
      .catch((e) => { carregando = null; throw e; });
  }
  return carregando;
}

// ---------- Detalhe da região (só quando o globo está aproximado) ----------

const EOX = 'https://tiles.maps.eox.at/wmts/1.0.0';
const CAMADAS = { dia: 'bluemarble_3857', noite: 'blackmarble_3857' };
const PECA = 256, MAX_PECAS = 16;
const pecas = new Map(); // os últimos pedaços, para voltar à tela sem baixar de novo

const mercY = (senLat) => 0.5 - Math.log((1 + senLat) / (1 - senLat)) / (4 * Math.PI);

/**
 * Quais pedaços cobrem a vista. `amostras`: [{ lon, sen }] (lon contínua, sen = seno da latitude);
 * `pxGrau`: pixels por grau na tela. null quando a foto do mundo já basta.
 */
export function planoDetalhe(amostras, pxGrau) {
  if (pxGrau < 9 || !amostras.length) return null;
  const xs = amostras.map((a) => (a.lon + 180) / 360), ys = amostras.map((a) => mercY(Math.max(-0.996, Math.min(0.996, a.sen))));
  const x1 = Math.min(...xs), x2 = Math.max(...xs), y1 = Math.min(...ys), y2 = Math.max(...ys);
  for (let z = Math.min(8, Math.round(Math.log2(pxGrau * 360 / PECA))); z >= 4; z--) {
    const n = 2 ** z;
    const x0 = Math.floor(x1 * n), y0 = Math.max(0, Math.floor(y1 * n));
    const nx = Math.floor(x2 * n) - x0 + 1, ny = Math.min(n - 1, Math.floor(y2 * n)) - y0 + 1;
    if (nx * ny <= MAX_PECAS) return { z, x0, y0, nx, ny };
  }
  return null;
}

/** Um pedaço (256×256) como pixels. Fica na memória; no aparelho, quem guarda é o service worker. `vez` > 1: endereço novo, para não reler do navegador uma cópia cortada. */
function peca(camada, z, x, y, vez = 1) {
  const chave = `${camada}/${z}/${y}/${x}`;
  if (!pecas.has(chave)) {
    const p = pixels(`${EOX}/${CAMADAS[camada]}/default/g/${z}/${y}/${x}.jpg${vez > 1 ? `?v=${vez}` : ''}`, { deFora: true }).then((m) => {
      if (m.w !== PECA || m.h !== PECA) throw new Error('tamanho do pedaço');
      return new Uint32Array(m.data.buffer);
    });
    p.catch(() => pecas.delete(chave));
    pecas.set(chave, p);
    while (pecas.size > 60) pecas.delete(pecas.keys().next().value);
  }
  return pecas.get(chave);
}

/**
 * Monta uma camada da região. Cada pedaço entra assim que chega (chegou()); o que falhar é tentado
 * de novo três vezes (e a cada minuto) e, até lá, aquele canto segue com a foto do app.
 */
function montarCamada(camada, { z, x0, y0, nx, ny }, chegou, vivo, desistiu) {
  const w = nx * PECA, m = { px: new Uint32Array(w * ny * PECA), tem: new Uint8Array(nx * ny) }, n = 2 ** z;
  const pedir = (i, j, vez) => peca(camada, z, (((x0 + i) % n) + n) % n, y0 + j, vez).then((px) => {
    if (!vivo()) return;
    for (let l = 0; l < PECA; l++) m.px.set(px.subarray(l * PECA, (l + 1) * PECA), (j * PECA + l) * w + i * PECA);
    m.tem[j * nx + i] = 1;
    chegou();
  }).catch(() => { if (vez > 3) desistiu(); else setTimeout(() => { if (vivo()) pedir(i, j, vez + 1); }, vez * vez * 1000); });
  // Do centro para fora: a rota fica nítida primeiro.
  const ordem = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) ordem.push([i, j, Math.hypot(i - (nx - 1) / 2, j - (ny - 1) / 2)]);
  ordem.sort((p, q) => p[2] - q[2]).forEach(([i, j]) => pedir(i, j, 1));
  return m;
}

const adiantados = new Set();
/**
 * Deixa guardados os pedaços da outra metade do dia (de noite, os do dia; de dia, os da noite), um por
 * vez e só depois que os da tela chegaram. Assim o mapa já amanhece e anoitece nítido.
 */
async function adiantar(camada, plano, vivo) {
  const { z, x0, y0, nx, ny } = plano, n = 2 ** z, chave = [camada, z, x0, y0, nx, ny].join('/');
  if (adiantados.has(chave)) return;
  adiantados.add(chave);
  for (let k = 0; k < nx * ny; k++) {
    await new Promise((ok) => { setTimeout(ok, 150); });
    if (!vivo()) { adiantados.delete(chave); return; } // fechou a tela: continua na próxima
    await peca(camada, z, (((x0 + (k % nx)) % n) + n) % n, y0 + Math.floor(k / nx)).catch(() => { adiantados.delete(chave); });
  }
}

/** Cor num ponto entre pixels (mistura os 4 vizinhos). volta: a imagem emenda na horizontal. */
function misturar(px, w, h, fx, fy, volta, out) {
  let x = Math.floor(fx), y = Math.floor(fy);
  const ax = fx - x, ay = fy - y;
  let xb = x + 1;
  if (volta) { x = (x + w) % w; xb = (xb + w) % w; } else { x = x < 0 ? 0 : x >= w ? w - 1 : x; xb = xb < 0 ? 0 : xb >= w ? w - 1 : xb; }
  const yb = Math.max(0, Math.min(h - 1, y + 1)) * w; y = Math.max(0, Math.min(h - 1, y)) * w;
  const p = px[y + x], q = px[y + xb], r = px[yb + x], s = px[yb + xb];
  const a = (1 - ax) * (1 - ay), b = ax * (1 - ay), c = (1 - ax) * ay, d = ax * ay;
  out[0] = (p & 255) * a + (q & 255) * b + (r & 255) * c + (s & 255) * d;
  out[1] = ((p >>> 8) & 255) * a + ((q >>> 8) & 255) * b + ((r >>> 8) & 255) * c + ((s >>> 8) & 255) * d;
  out[2] = ((p >>> 16) & 255) * a + ((q >>> 16) & 255) * b + ((r >>> 16) & 255) * c + ((s >>> 16) & 255) * d;
}

/** Quanto é dia (0 a 1) num ponto, pelo seno da altura do Sol: crepúsculo suave entre os dois. */
function claridade(s) { let t = (s + 0.1) / 0.18; t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }

// As últimas pinturas prontas, por vista: reabrir a tela não começa borrado nem pinta de novo.
const prontas = new Map();
let ritmo = 1.3; // resolução do arraste (pixels por ponto); aprende com o aparelho

function cores() {
  const escuro = document.documentElement.dataset.theme === 'dark'
    || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  // Sobre a foto da Terra, as rotas ficam claras nos dois temas (como no Flighty).
  if (TEX) return { escuro, real: true, halo: escuro ? 'rgba(120,180,255,.30)' : 'rgba(60,130,220,.22)', rota: '#ffffff', rotaFutura: 'rgba(143,208,255,.95)', destaque: '#62b4ff', ponto: '#ffffff', pontoBorda: 'rgba(8,20,40,.85)', texto: '#ffffff', sombra: 'rgba(0,0,0,.75)', aviao: '#ffd166' };
  return escuro
    ? { escuro, mar: [14, 33, 58], terra: [52, 78, 104], halo: 'rgba(124,196,255,.28)', rota: '#8fd0ff', rotaFutura: 'rgba(143,208,255,.55)', destaque: '#ffd166', ponto: '#ffffff', pontoBorda: '#8fd0ff', texto: 'rgba(235,241,250,.9)', sombra: '', aviao: '#8fd0ff' }
    : { escuro, mar: [196, 222, 244], terra: [250, 248, 242], halo: 'rgba(23,105,194,.16)', rota: '#1769c2', rotaFutura: 'rgba(23,105,194,.5)', destaque: '#1769c2', ponto: '#0b1220', pontoBorda: '#1769c2', texto: 'rgba(11,18,32,.85)', sombra: '', aviao: '#1769c2' };
}

/** Centro sugerido: média dos aeroportos (vetores na esfera). */
function centroDe(pontos) {
  if (!pontos.length) return { lon: -50, lat: -15 };
  let x = 0, y = 0, z = 0;
  pontos.forEach((p) => {
    const la = p.lat * RAD, lo = p.lon * RAD;
    x += Math.cos(la) * Math.cos(lo); y += Math.cos(la) * Math.sin(lo); z += Math.sin(la);
  });
  const n = Math.hypot(x, y, z) || 1;
  return { lon: Math.atan2(y, x) / RAD, lat: Math.asin(z / n) / RAD };
}

/** Pontos do arco de grande círculo entre a e b (vetores unitários). */
function arco(a, b, passos = 64) {
  const v = (p) => [Math.cos(p.lat * RAD) * Math.cos(p.lon * RAD), Math.cos(p.lat * RAD) * Math.sin(p.lon * RAD), Math.sin(p.lat * RAD)];
  const A = v(a), B = v(b);
  const dot = Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2]));
  const ang = Math.acos(dot);
  const s = Math.sin(ang) || 1;
  const out = [];
  for (let i = 0; i <= passos; i++) {
    const t = i / passos;
    const k1 = ang ? Math.sin((1 - t) * ang) / s : 1 - t, k2 = ang ? Math.sin(t * ang) / s : t;
    const x = k1 * A[0] + k2 * B[0], y = k1 * A[1] + k2 * B[1], z = k1 * A[2] + k2 * B[2];
    // Altura do arco: proporcional à distância, máxima no meio.
    const h = Math.min(0.12, ang * 0.09) * Math.sin(Math.PI * t);
    out.push({ lat: Math.atan2(z, Math.hypot(x, y)) / RAD, lon: Math.atan2(y, x) / RAD, h });
  }
  return out;
}

/** Onde estará (ou estava, com min negativo) um avião que segue reto: { lat, lon }. */
export function seguirReto(lat, lon, dir, kmh, min) {
  const d = (kmh * min) / 60 / 6371, la = lat * RAD, r = dir * RAD;
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(r));
  const lo2 = lon * RAD + Math.atan2(Math.sin(r) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
  return { lat: la2 / RAD, lon: ((lo2 / RAD + 540) % 360) - 180 };
}

/** Junta mais um grupo de aviões ({ quando, avioes }) aos que já havia, todos na posição de agora. */
export function juntarCeu(base, r, agora = Date.now()) {
  const mover = (x) => (x ? x.avioes.map(([la, lo, dir, vel, ...resto]) => { const p = seguirReto(la, lo, dir, vel, (agora - Date.parse(x.quando)) / 60000); return [p.lat, p.lon, dir, vel, ...resto]; }) : []);
  return { quando: new Date(agora).toISOString(), avioes: [...mover(base), ...mover(r)] };
}

// Entrada dos aviões reais no globo: os últimos 50 min de voo em 5 s, até a posição de agora. Dali
// em diante andam no tempo real, que nesta escala é quase parado (1 px a cada 3 min).
const CEU_MIN = 50, CEU_MS = 5000;

// Estrelas fixas (só no tema escuro), geradas por semente.
const ESTRELAS = (() => {
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: 140 }, () => ({ x: r(), y: r(), a: 0.2 + r() * 0.6, t: r() < 0.1 ? 1.4 : 0.8 }));
})();

export function criarGlobo(canvas, { rotas = [], pontos = [], rotulos = true, aviao = null, aoTocar = null, foco = null } = {}) {
  const ctx = canvas.getContext('2d');
  // Centro e zoom pelo foco (ex.: só a próxima viagem), mas mostrando todos os pontos.
  const alvo = foco && foco.length ? foco : pontos;
  const c0 = centroDe(alvo);
  const st = { lon: c0.lon, lat: Math.max(-60, Math.min(60, c0.lat)), zoom: 1, arrastando: false, pedido: false, pintada: null, obra: null, vista: '' };
  let W = 0, H = 0, dpr = 1, cor = cores();
  // Rotas em destaque (a próxima viagem) por último, para ficarem por cima.
  const arcos = rotas.map((r) => ({ ...r, pts: arco(r.a, r.b) })).sort((x, y) => Number(Boolean(x.destaque)) - Number(Boolean(y.destaque)));
  // Zoom inicial: aproxima quando todas as rotas são regionais.
  const maxAng = alvo.reduce((m, p) => Math.max(m, Math.acos(Math.max(-1, Math.min(1,
    Math.sin(p.lat * RAD) * Math.sin(st.lat * RAD) + Math.cos(p.lat * RAD) * Math.cos(st.lat * RAD) * Math.cos((p.lon - st.lon) * RAD))))), 0);
  // A rota ocupa uns 60% do quadro: voo curto (POA–GRU) aproxima bem; volta ao mundo fica inteira.
  st.zoom = Math.max(1, Math.min(6, 0.6 / Math.max(0.02, Math.sin(Math.min(Math.PI / 2, maxAng)))));

  function projetar(lat, lon, h = 0) {
    const la = lat * RAD, dl = (lon - st.lon) * RAD, p0 = st.lat * RAD;
    const x = Math.cos(la) * Math.sin(dl);
    const y = Math.cos(p0) * Math.sin(la) - Math.sin(p0) * Math.cos(la) * Math.cos(dl);
    const z = Math.sin(p0) * Math.sin(la) + Math.cos(p0) * Math.cos(la) * Math.cos(dl);
    const k = 1 + h;
    return { x: x * k, y: y * k, z, vis: z > 0 || (x * x + y * y) * k * k > 1 };
  }

  function raio() { return Math.min(W, H) * 0.46 * st.zoom; }

  /**
   * Pinta o globo pixel a pixel, só na parte que aparece na tela (com zoom alto, a esfera é bem
   * maior que o canvas). Em arraste, usa resolução menor. Com as imagens da NASA: dia onde o Sol
   * está acima do horizonte, luzes das cidades onde já é noite e um crepúsculo suave entre os dois.
   */
  /** De perto a foto do mundo tem menos detalhe que a tela? (pixels da tela por grau × pixels da foto) */
  const esticada = (R, escala) => Boolean(TEX) && R * escala * RAD > (TEX.w / 360) * 1.2;

  /** Busca os pedaços nítidos do que está na tela, só da parte que aparece (dia, noite ou os dois). */
  function detalhar(R) {
    if (!TEX || st.arrastando || (navigator.connection && navigator.connection.saveData)) return;
    const sol = pontoSubsolar(new Date()), p0 = st.lat * RAD, amostras = [];
    const precisa = { dia: false, noite: false };
    for (let j = 0; j <= 8; j++) for (let i = 0; i <= 8; i++) {
      const x = (i / 8 - 0.5) * W / R, y = (0.5 - j / 8) * H / R, rho2 = x * x + y * y;
      if (rho2 >= 1) return; // aparece a borda do globo: está longe, a foto do mundo basta
      const z = Math.sqrt(1 - rho2), sen = y * Math.cos(p0) + z * Math.sin(p0);
      const lon = st.lon + Math.atan2(x, z * Math.cos(p0) - y * Math.sin(p0)) / RAD;
      amostras.push({ lon, sen });
      const luz = claridade(sen * Math.sin(sol.lat * RAD) + Math.sqrt(1 - sen * sen) * Math.cos(sol.lat * RAD) * Math.cos((lon - sol.lon) * RAD));
      if (luz > 0) precisa.dia = true;
      if (luz < 1) precisa.noite = true;
    }
    const plano = planoDetalhe(amostras, R * dpr * RAD);
    const camadas = plano ? Object.keys(precisa).filter((c) => precisa[c]) : [];
    const chave = plano ? `${plano.z}/${plano.x0}/${plano.y0}/${plano.nx}/${plano.ny}/${camadas}` : '';
    if (st.detChave === chave) return;
    st.detChave = chave;
    if (!plano) { st.det = null; return; }
    const det = { ...plano, chave, v: 0, w: plano.nx * PECA, h: plano.ny * PECA };
    let espera = 0;
    const chegou = () => { // junta os que chegam colados, para não repintar um por um
      if (espera) return;
      espera = setTimeout(() => { espera = 0; if (st.detChave !== chave) return; det.v += 1; st.det = det; pedir();
        if (camadas.length === 1 && quantasPecas() === plano.nx * plano.ny) adiantar(camadas[0] === 'dia' ? 'noite' : 'dia', plano, () => st.detChave === chave && canvas.isConnected);
      }, det.v ? 500 : 150);
    };
    camadas.forEach((c) => { det[c] = montarCamada(c, plano, chegou, () => st.detChave === chave && canvas.isConnected, () => { st.faltou = true; }); });
  }

  /** O que faria a pintura mudar: vista, tamanho, tema, Sol e pedaços nítidos já chegados. */
  function chaveEsfera(R, escala) {
    const sol = TEX ? pontoSubsolar(new Date()) : null;
    return [W, H, escala, R.toFixed(1), st.lon.toFixed(2), st.lat.toFixed(2), cor.escuro, sol ? `${sol.lon.toFixed(1)},${sol.lat.toFixed(1)}` : '',
      st.det ? `${st.det.chave}#${quantasPecas()}` : '', Boolean(TEX)].join('|');
  }

  /**
   * Pinta a esfera por faixas: a cada faixa devolve a vez, para quem chama poder parar e seguir no
   * próximo quadro (nada trava). rapido: resolução baixa e sem suavizar, numa tacada só.
   */
  function* pintarEsfera(R, escala, rapido) {
    const fonte = TEX || MASCARA;
    const sol = TEX ? pontoSubsolar(new Date()) : null;
    const lado = Math.ceil(2 * R * escala) + 2;
    const iw = Math.min(lado, Math.ceil(W * escala) + 2), ih = Math.min(lado, Math.ceil(H * escala) + 2);
    const img = ctx.createImageData(iw, ih);
    const d = img.data, { w } = fonte;
    const lw = w / 360;
    const p0 = st.lat * RAD, sp = Math.sin(p0), cp = Math.cos(p0), l0 = st.lon * RAD;
    const r = R * escala, mx = iw / 2, my = ih / 2;
    // Sol no mesmo sistema de coordenadas da tela: a luz de cada pixel vira um produto escalar.
    let sx = 0, sy = 0, sz = 0;
    if (sol) {
      const la = sol.lat * RAD, dl = (sol.lon - st.lon) * RAD;
      sx = Math.cos(la) * Math.sin(dl);
      sy = cp * Math.sin(la) - sp * Math.cos(la) * Math.cos(dl);
      sz = sp * Math.sin(la) + cp * Math.cos(la) * Math.cos(dl);
    }
    // De perto, mistura os pixels vizinhos; no arraste não, para seguir o dedo sem travar.
    const suave = !rapido && esticada(R, escala), det = rapido ? null : st.det;
    const cd = [0, 0, 0], cn = [0, 0, 0];
    const mar = cor.mar || [0, 0, 0], terra = cor.terra || [0, 0, 0];
    const th = fonte.h, nDet = det ? 2 ** det.z : 0;
    const g = [0, 0, 0, 0, 0, 0];

    // Geografia de um ponto da tela, em g: posição na foto do mundo (x, y), seno da altura do Sol,
    // profundidade e posição na região nítida (x, y). Devolve a distância² ao centro (1 = borda).
    const geo = (x, y) => {
      const rho2 = x * x + y * y, z = Math.sqrt(Math.max(0, 1 - rho2));
      const sl = Math.max(-1, Math.min(1, y * cp + z * sp));
      const lon = (l0 + Math.atan2(x, z * cp - y * sp)) / RAD; // contínua (sem o salto em 180°)
      g[0] = (lon + 180) * lw - 0.5; g[1] = (0.5 - Math.asin(sl) / Math.PI) * th - 0.5;
      g[2] = x * sx + y * sy + z * sz; g[3] = z;
      if (det) { g[4] = ((lon + 180) / 360 * nDet - det.x0) * PECA - 0.5; g[5] = (mercY(Math.max(-0.9999, Math.min(0.9999, sl))) * nDet - det.y0) * PECA - 0.5; }
      return rho2;
    };

    // Cor de um pixel. Uint32 em little-endian: R no byte baixo.
    const pintar = (o, bx, by, sen, z, fx, fy) => {
      const u = ((Math.floor(bx + 0.5) % w) + w) % w, idx = Math.max(0, Math.min(th - 1, Math.floor(by + 0.5))) * w + u;
      if (!TEX) {
        const t = MASCARA.bits[idx], luz = cor.escuro ? 0.55 + 0.45 * z : 0.82 + 0.18 * z, c = t ? terra : mar;
        d[o] = c[0] * luz; d[o + 1] = c[1] * luz; d[o + 2] = c[2] * luz;
        return;
      }
      const dia = sen <= -0.1 ? 0 : sen >= 0.08 ? 1 : claridade(sen), noite = 1 - dia;
      const luz = dia && (0.62 + 0.38 * Math.min(1, Math.max(0, sen) * 1.6)) * (0.8 + 0.2 * z) * dia, lz = noite * 1.45;
      if (suave) {
        let qual = -1; // qual pedaço da região cobre este ponto
        if (det) { const pi = Math.floor((fx + 0.5) / PECA), pj = Math.floor((fy + 0.5) / PECA); if (pi >= 0 && pj >= 0 && pi < det.nx && pj < det.ny) qual = pj * det.nx + pi; }
        if (dia) { if (qual >= 0 && det.dia && det.dia.tem[qual]) misturar(det.dia.px, det.w, det.h, fx, fy, false, cd); else misturar(TEX.dia, w, th, bx, by, true, cd); }
        if (noite) { if (qual >= 0 && det.noite && det.noite.tem[qual]) misturar(det.noite.px, det.w, det.h, fx, fy, false, cn); else misturar(TEX.noite, w, th, bx, by, true, cn); }
      } else {
        const pd = TEX.dia[idx], pn = TEX.noite[idx];
        cd[0] = pd & 255; cd[1] = (pd >>> 8) & 255; cd[2] = (pd >>> 16) & 255;
        cn[0] = pn & 255; cn[1] = (pn >>> 8) & 255; cn[2] = (pn >>> 16) & 255;
      }
      d[o] = (dia ? cd[0] * luz : 0) + (noite ? cn[0] * lz + 4 * noite : 0);
      d[o + 1] = (dia ? cd[1] * luz : 0) + (noite ? cn[1] * lz + 7 * noite : 0);
      d[o + 2] = (dia ? cd[2] * luz : 0) + (noite ? cn[2] * lz + 16 * noite : 0);
    };

    // A conta da esfera é cara e muda devagar: faz só nos cantos de quadradinhos e, por dentro, segue
    // em linha reta. Na borda do globo e nos polos, onde a curva é forte, faz pixel a pixel.
    const d32 = new Uint32Array(d.buffer), NOITE = new Uint32Array(768);
    for (let c = 0; c < 256; c++) { // cor da noite já pronta, por canal
      NOITE[c] = Math.min(255, Math.round(c * 1.45 + 4)); NOITE[256 + c] = Math.min(255, Math.round(c * 1.45 + 7)) << 8; NOITE[512 + c] = (Math.min(255, Math.round(c * 1.45 + 16)) << 16) >>> 0;
    }
    const Q = suave ? 8 : 4, cols = Math.ceil(iw / Q) + 1, lins = Math.ceil(ih / Q) + 1;
    const nos = new Float64Array(cols * lins * 6), dentro = new Uint8Array(cols * lins);
    for (let j = 0; j < lins; j++) for (let i = 0; i < cols; i++) {
      const k = j * cols + i, rho2 = geo((i * Q + 0.5 - mx) / r, (my - j * Q - 0.5) / r);
      dentro[k] = rho2 < 0.9 ? 1 : 0;
      for (let c = 0; c < 6; c++) nos[k * 6 + c] = g[c];
    }
    const e = [0, 0, 0, 0, 0, 0], p = [0, 0, 0, 0, 0, 0];
    for (let cj = 0; cj < lins - 1; cj++) {
      if (cj) yield null;
      for (let ci = 0; ci < cols - 1; ci++) {
        const k = cj * cols + ci, A = k * 6, B = A + 6, C = (k + cols) * 6, D = C + 6;
        const i1 = Math.min(iw, (ci + 1) * Q), j1 = Math.min(ih, (cj + 1) * Q);
        const reto = dentro[k] && dentro[k + 1] && dentro[k + cols] && dentro[k + cols + 1]
          && Math.abs(nos[A] - nos[B]) + Math.abs(nos[C] - nos[D]) + Math.abs(nos[A] - nos[C]) < 60 * lw;
        const sn = [nos[A + 2], nos[B + 2], nos[C + 2], nos[D + 2]];
        const denoite = TEX && Math.max(...sn) <= -0.1, dedia = TEX && !denoite && Math.min(...sn) >= 0.08;
        if (reto && (denoite || dedia)) {
          // De onde vem a cor: um pedaço nítido, se cobre o quadradinho inteiro, ou a foto do mundo.
          let px = denoite ? TEX.noite : TEX.dia, pw = w, ph = th, q = 0;
          const cam = suave && det && (denoite ? det.noite : det.dia);
          if (cam) {
            const pi = Math.floor((Math.min(nos[A + 4], nos[C + 4]) + 0.5) / PECA), pj = Math.floor((Math.min(nos[A + 5], nos[B + 5]) + 0.5) / PECA);
            const pi2 = Math.floor((Math.max(nos[B + 4], nos[D + 4]) + 0.5) / PECA), pj2 = Math.floor((Math.max(nos[C + 5], nos[D + 5]) + 0.5) / PECA);
            if (pi === pi2 && pj === pj2 && pi >= 0 && pj >= 0 && pi < det.nx && pj < det.ny && cam.tem[pj * det.nx + pi]) { px = cam.px; pw = det.w; ph = det.h; q = 4; } else if (cam.tem.some(Boolean)) q = -1;
          }
          if (q >= 0) {
            const giro = q ? 0 : pw; // a foto do mundo emenda na horizontal
            for (let j = cj * Q; j < j1; j++) {
              const v = (j - cj * Q) / Q, ini = (c) => nos[A + c] + (nos[C + c] - nos[A + c]) * v, fim = (c) => nos[B + c] + (nos[D + c] - nos[B + c]) * v;
              let fx = ini(q), fy = ini(q + 1), sen = ini(2), z = ini(3);
              const ax = (fim(q) - fx) / Q, ay = (fim(q + 1) - fy) / Q, as = (fim(2) - sen) / Q, az = (fim(3) - z) / Q;
              for (let i = ci * Q, o = j * iw + i; i < i1; i++, o++) {
                let cor32;
                if (suave) {
                  let x0 = Math.floor(fx), y0 = Math.floor(fy);
                  const wx = ((fx - x0) * 256) | 0, wy = ((fy - y0) * 256) | 0;
                  let x1 = x0 + 1, y1 = y0 + 1;
                  if (giro) { x0 = ((x0 % pw) + pw) % pw; x1 = x0 + 1 === pw ? 0 : x0 + 1; } else { if (x0 < 0) x0 = 0; if (x1 < 0) x1 = 0; if (x1 >= pw) x1 = pw - 1; }
                  if (y0 < 0) y0 = 0; if (y1 < 0) y1 = 0; if (y1 >= ph) y1 = ph - 1; if (y0 >= ph) y0 = ph - 1;
                  const a = px[y0 * pw + x0], b = px[y0 * pw + x1], c = px[y1 * pw + x0], f = px[y1 * pw + x1];
                  // Dois canais por vez (vermelho+azul juntos, verde à parte), só com inteiros.
                  const ux = 256 - wx, uy = 256 - wy;
                  const rb1 = (((a & 0xff00ff) * ux + (b & 0xff00ff) * wx) >>> 8) & 0xff00ff, rb2 = (((c & 0xff00ff) * ux + (f & 0xff00ff) * wx) >>> 8) & 0xff00ff;
                  const g1 = ((a >>> 8) & 255) * ux + ((b >>> 8) & 255) * wx, g2 = ((c >>> 8) & 255) * ux + ((f >>> 8) & 255) * wx;
                  cor32 = (((rb1 * uy + rb2 * wy) >>> 8) & 0xff00ff) | (((g1 * uy + g2 * wy) >>> 8) & 0xff00);
                } else {
                  const u = Math.floor(fx + 0.5) % pw, y0 = Math.floor(fy + 0.5);
                  cor32 = px[(y0 < 0 ? 0 : y0 >= ph ? ph - 1 : y0) * pw + (u < 0 ? u + pw : u)];
                }
                if (denoite) d32[o] = (0xff000000 | NOITE[cor32 & 255] | NOITE[256 + ((cor32 >>> 8) & 255)] | NOITE[512 + ((cor32 >>> 16) & 255)]) >>> 0;
                else {
                  const luz = (0.62 + 0.38 * Math.min(1, sen * 1.6)) * (0.8 + 0.2 * z);
                  d32[o] = (0xff000000 | ((((cor32 >>> 16) & 255) * luz + 0.5) << 16) | ((((cor32 >>> 8) & 255) * luz + 0.5) << 8) | ((cor32 & 255) * luz + 0.5)) >>> 0;
                }
                fx += ax; fy += ay; sen += as; z += az;
              }
            }
            continue;
          }
        }
        if (reto) {
          for (let j = cj * Q; j < j1; j++) {
            const v = (j - cj * Q) / Q;
            for (let c = 0; c < 6; c++) { e[c] = nos[A + c] + (nos[C + c] - nos[A + c]) * v; p[c] = (nos[B + c] + (nos[D + c] - nos[B + c]) * v - e[c]) / Q; }
            let bx = e[0], by = e[1], sen = e[2], z = e[3], fx = e[4], fy = e[5];
            for (let i = ci * Q, o = (j * iw + i) * 4; i < i1; i++, o += 4) {
              pintar(o, bx, by, sen, z, fx, fy);
              d[o + 3] = 255;
              bx += p[0]; by += p[1]; sen += p[2]; z += p[3]; fx += p[4]; fy += p[5];
            }
          }
          continue;
        }
        for (let j = cj * Q; j < j1; j++) for (let i = ci * Q; i < i1; i++) {
          const o = (j * iw + i) * 4, x = (i + 0.5 - mx) / r, y = (my - j - 0.5) / r;
          if (x * x + y * y > 1.0004) { d[o + 3] = 0; continue; } // fora da esfera (o buffer é reaproveitado)
          const rho2 = geo(x, y);
          pintar(o, g[0], g[1], g[2], g[3], g[4], g[5]);
          const borda = (1 - Math.sqrt(rho2)) * r; // borda suave (antisserrilhado)
          d[o + 3] = borda >= 1 ? 255 : Math.max(0, borda) * 255;
        }
      }
    }
    return img;
  }

  const tmp = document.createElement('canvas');

  const quantasPecas = () => (st.det ? ['dia', 'noite'].reduce((n, c) => n + (st.det[c] ? st.det[c].tem.reduce((a, b) => a + b, 0) : 0), 0) : 0);

  /** Passa a pintura para um canvas. A boa ganha um canvas só dela e fica para a próxima vez que a tela abrir. */
  function guardar(img, e, key) {
    const c = key ? document.createElement('canvas') : tmp;
    if (c.width !== img.width || c.height !== img.height) { c.width = img.width; c.height = img.height; }
    c.getContext('2d').putImageData(img, 0, 0);
    st.pintada = { c, w: img.width, h: img.height, e, key, pecas: key ? quantasPecas() : 0, em: performance.now(), vista: st.vista };
    if (!key || st.arrastando) return;
    prontas.delete(st.vista); prontas.set(st.vista, st.pintada);
    while (prontas.size > 3) prontas.delete(prontas.keys().next().value);
  }

  /**
   * Deixa em st.pintada a melhor pintura possível agora. Tela reaberta: começa pela última pronta.
   * Arrastando ou na primeira vez, a rápida; a boa é feita aos poucos, uns 7 ms por quadro, e troca
   * de uma vez quando fica pronta.
   */
  function esfera(R, escala, rapida) {
    if (!TEX && !MASCARA) return;
    const vista = [W, H, R.toFixed(1), st.lon.toFixed(2), st.lat.toFixed(2), cor.escuro, Boolean(TEX)].join('|');
    if (st.arrastando || st.vista !== vista) {
      if (st.arrastando && st.vista === vista) return;
      st.vista = vista; st.obra = null;
      const pronta = !st.arrastando && prontas.get(vista);
      if (pronta) st.pintada = pronta;
      else if (st.arrastando || !st.pintada || st.pintada.vista !== vista) {
        // Tudo num quadro só. A resolução se ajusta para caber em uns 9 ms: nítida em celular bom, sem travar nos outros.
        const t = performance.now(), faz = pintarEsfera(R, st.arrastando ? ritmo : rapida, !st.arrastando);
        let p = faz.next();
        while (!p.done) p = faz.next();
        guardar(p.value, st.arrastando ? ritmo : rapida, '');
        const ms = performance.now() - t;
        if (st.arrastando) ritmo = Math.max(0.6, Math.min(escala, ms > 9 ? ritmo * 0.88 : ms < 6 ? ritmo * 1.06 : ritmo));
      }
      if (st.arrastando) return;
    }
    const key = chaveEsfera(R, escala);
    if (st.pintada.key === key) { st.obra = null; return; }
    // Os pedaços nítidos ainda estão voltando da memória: não troca uma pintura nítida por uma borrada.
    if (st.pintada.pecas > quantasPecas() && performance.now() - st.pintada.em < 10 * 60000) return;
    if (!st.obra || st.obra.key !== key) st.obra = { key, faz: pintarEsfera(R, escala, false) };
    const fim = performance.now() + 7;
    let p;
    do { p = st.obra.faz.next(); } while (!p.done && performance.now() < fim);
    if (p.done) { guardar(p.value, escala, key); st.obra = null; } else if (canvas.isConnected) pedir();
  }

  function desenhar() {
    st.pedido = false;
    if (st.morto || !W || !H) return; // a tela fechou no meio da pintura
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const R = raio(), cx = W / 2, cy = H / 2;
    if (cor.escuro) {
      ESTRELAS.forEach((s) => { ctx.fillStyle = `rgba(255,255,255,${s.a})`; ctx.fillRect(s.x * W, s.y * H, s.t, s.t); });
    }
    // Halo
    const halo = ctx.createRadialGradient(cx, cy, R * 0.98, cx, cy, R * 1.08);
    halo.addColorStop(0, cor.halo);
    halo.addColorStop(1, 'rgba(124,196,255,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.08, 0, Math.PI * 2); ctx.fill();

    // A máscara tem ~5,7 px por grau: pintar a esfera acima de 1,5× não mostra mais detalhe, só
    // custa tempo. Rotas e rótulos continuam na resolução da tela.
    // Com os pedaços nítidos da região, aí sim vale a resolução da tela.
    detalhar(R);
    const rapida = Math.min(1, dpr) * 0.6, escala = Math.min(dpr, st.det ? 2 : 1.5);
    esfera(R, escala, rapida);
    if (st.pintada) {
      const { c, w, h, e } = st.pintada;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(c, cx - w / e / 2, cy - h / e / 2, w / e, h / e);
    } else {
      ctx.fillStyle = cor.real ? '#0b1d33' : `rgb(${cor.mar.join(',')})`;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    }

    // Aviões reais voando agora, discretos e atrás das rotas de vocês.
    if (st.ceu) {
      const idade = (Date.now() - st.ceu.t) / 60000;
      let andando = false;
      const postos = []; // de longe, avião em cima de avião vira borrão: mostra um só
      ctx.fillStyle = cor.real || cor.escuro ? '#ffffff' : '#0b1220';
      st.ceu.avioes.forEach(([la, lo, dir, vel], i) => {
        const t = Math.min(1, (performance.now() - st.ceu.ini[i]) / CEU_MS), falta = CEU_MIN * (1 - t) ** 2;
        if (t < 1) andando = true;
        ctx.globalAlpha = 0.85 * Math.min(1, t * 5);
        const p = seguirReto(la, lo, dir, vel, idade - falta), f = seguirReto(la, lo, dir, vel, idade - falta + 8);
        const q = projetar(p.lat, p.lon), g = projetar(f.lat, f.lon);
        if (q.z <= 0.12 || postos.some((o) => Math.abs(o.x - q.x) * R < 8 && Math.abs(o.y - q.y) * R < 8)) return;
        postos.push(q);
        ctx.save();
        ctx.translate(cx + q.x * R, cy - q.y * R);
        ctx.rotate(Math.atan2(g.x - q.x, g.y - q.y));
        ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(3, 3.4); ctx.lineTo(0, 1.7); ctx.lineTo(-3, 3.4); ctx.closePath(); ctx.fill();
        ctx.restore();
      });
      ctx.globalAlpha = 1;
      if (andando && canvas.isConnected) pedir();
    }

    // Rotas
    ctx.lineCap = 'round';
    arcos.forEach((a) => {
      ctx.strokeStyle = a.destaque ? cor.destaque : a.futura ? cor.rotaFutura : cor.rota;
      ctx.lineWidth = a.destaque ? 2.8 : Math.min(3.2, 1.3 + Math.log2(a.n) * 0.6);
      ctx.setLineDash(a.futura && !a.destaque ? [5, 5] : []);
      ctx.beginPath();
      let dentro = false;
      a.pts.forEach((p) => {
        const q = projetar(p.lat, p.lon, p.h);
        const sx = cx + q.x * R, sy = cy - q.y * R;
        if (q.vis) { if (dentro) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy); dentro = true; } else dentro = false;
      });
      ctx.stroke();
    });
    ctx.setLineDash([]);

    // Aeroportos: primeiro todas as bolinhas, depois os nomes (os mais visitados escolhem lugar
    // primeiro), em quatro posições possíveis, sem cobrir outra bolinha nem outro nome.
    ctx.font = '600 11px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const vis = [];
    pontos.forEach((p) => {
      const q = projetar(p.lat, p.lon);
      if (q.z <= 0.02) return;
      const sx = cx + q.x * R, sy = cy - q.y * R;
      ctx.beginPath(); ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = cor.ponto; ctx.fill();
      ctx.lineWidth = 1.6; ctx.strokeStyle = cor.pontoBorda; ctx.stroke();
      vis.push({ p, sx, sy });
    });
    if (rotulos) {
      const ocupado = vis.map((v) => ({ x: v.sx - 5, y: v.sy - 5, w: 10, h: 10 }));
      const bate = (b) => ocupado.some((o) => b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y);
      ctx.fillStyle = cor.texto;
      if (cor.sombra) { ctx.shadowColor = cor.sombra; ctx.shadowBlur = 4; }
      [...vis].sort((a, b) => (b.p.n || 0) - (a.p.n || 0)).forEach((v) => {
        const tw = ctx.measureText(v.p.iata).width;
        const opcoes = [[6, -9], [6, 9], [-6 - tw, -9], [-6 - tw, 9], [7, 0], [-7 - tw, 0]];
        for (const [dx, dy] of opcoes) {
          const caixa = { x: v.sx + dx - 1, y: v.sy + dy - 6, w: tw + 2, h: 12 };
          if (bate(caixa)) continue;
          ocupado.push(caixa);
          ctx.fillText(v.p.iata, v.sx + dx, v.sy + dy);
          break;
        }
      });
      ctx.shadowBlur = 0;
    }

    // Avião: triângulo na direção do voo, com halo. `aviao` pode ser uma função (posição estimada,
    // recalculada a cada minuto); a estimada tem o halo tracejado.
    const av = typeof aviao === 'function' ? aviao() : aviao;
    if (av) {
      const q = projetar(av.lat, av.lon, 0.012);
      if (q.z > 0) {
        const sx = cx + q.x * R, sy = cy - q.y * R;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fillStyle = cor.aviao; ctx.globalAlpha = 0.3; ctx.fill(); ctx.globalAlpha = 1;
        if (av.estimada) { ctx.setLineDash([3, 3]); ctx.lineWidth = 1.2; ctx.strokeStyle = cor.aviao; ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
        ctx.rotate(((av.dir || 0) - 0) * RAD);
        ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.5, 6); ctx.closePath();
        ctx.fillStyle = cor.aviao; ctx.fill();
        ctx.restore();
      }
    }
  }

  function pedir() {
    if (st.pedido) return;
    st.pedido = true;
    requestAnimationFrame(desenhar);
  }

  function medir() {
    const r = canvas.getBoundingClientRect();
    W = r.width; H = r.height; dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    st.vista = '';
    pedir();
  }
  const ro = new ResizeObserver(medir);
  ro.observe(canvas);

  // Arrastar e pinça. Um toque rápido, sem arrastar, abre o mapa grande (quando há aoTocar).
  const toques = new Map();
  let pinca = 0, inicio = null;
  canvas.addEventListener('pointerdown', (e) => {
    toques.set(e.pointerId, { x: e.clientX, y: e.clientY });
    inicio = toques.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now(), moveu: false } : null;
    if (toques.size === 2) { const [a, b] = [...toques.values()]; pinca = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  canvas.addEventListener('pointermove', (e) => {
    const ant = toques.get(e.pointerId);
    if (!ant) return;
    const atual = { x: e.clientX, y: e.clientY };
    toques.set(e.pointerId, atual);
    if (inicio && !inicio.moveu) {
      const dx = Math.abs(atual.x - inicio.x), dy = Math.abs(atual.y - inicio.y);
      if (Math.hypot(dx, dy) > 8) { inicio.moveu = true; inicio.gira = e.pointerType === 'mouse' || dx > dy; if (inicio.gira) canvas.setPointerCapture(e.pointerId); }
    }
    // Dedo para cima ou para baixo é a página rolando: o globo fica parado (nem gira nem repinta).
    if (toques.size === 1 && !(inicio && inicio.gira)) return;
    st.arrastando = true;
    if (toques.size === 2) {
      const [a, b] = [...toques.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      // Pinça no globo pequeno: abre o mapa grande (o globo pequeno não tem detalhe para zoom).
      if (aoTocar && pinca && Math.abs(dist - pinca) > 12) {
        const visao = { lon: st.lon, lat: st.lat, zoom: Math.max(st.zoom, dist > pinca ? 2 : 1) };
        toques.clear(); pinca = 0; inicio = null; st.arrastando = false;
        aoTocar(visao);
        return;
      }
      if (!aoTocar && pinca) st.zoom = Math.max(0.8, Math.min(8, st.zoom * dist / pinca));
      if (!pinca || !aoTocar) pinca = dist;
    } else {
      const R = raio();
      st.lon = ((st.lon - (atual.x - ant.x) / R / RAD + 540) % 360) - 180;
      st.lat = Math.max(-80, Math.min(80, st.lat + (atual.y - ant.y) / R / RAD));
    }
    pedir();
  });
  const soltar = (e) => {
    toques.delete(e.pointerId);
    if (toques.size < 2) pinca = 0;
    if (!toques.size) {
      if (st.arrastando) { st.arrastando = false; pedir(); }
      const toque = inicio && !inicio.moveu && e.type === 'pointerup' && performance.now() - inicio.t < 350;
      inicio = null;
      if (toque && aoTocar) aoTocar({ lon: st.lon, lat: st.lat, zoom: st.zoom });
    }
  };
  canvas.addEventListener('pointerup', soltar);
  canvas.addEventListener('pointercancel', soltar);
  // Com mapa grande, a roda do mouse rola a página (o globo não prende, como no celular).
  if (!aoTocar) canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    st.zoom = Math.max(0.8, Math.min(8, st.zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
    pedir();
  }, { passive: false });
  if (aoTocar) {
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'button');
    canvas.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); aoTocar({ lon: st.lon, lat: st.lat, zoom: st.zoom }); } });
  }

  const mq = matchMedia('(prefers-color-scheme: dark)');
  const trocouTema = () => { cor = cores(); st.vista = ''; pedir(); };
  mq.addEventListener('change', trocouTema);
  window.addEventListener('mv-tema', trocouTema);
  window.addEventListener('mv-posicao', pedir); // chegou posição real do avião

  // O Sol anda 0,25° por minuto: repinta a linha do dia e da noite a cada minuto (só se visível).
  // O avião estimado também anda a cada minuto.
  const relogio = setInterval(() => { if (st.faltou) { st.faltou = false; st.detChave = ''; } if ((TEX || typeof aviao === 'function') && !document.hidden && canvas.isConnected) pedir(); }, 60000);

  carregarTerra().then(() => { cor = cores(); st.vista = ''; pedir(); }).catch(() => pedir());
  medir();

  return {
    /** Mostra aviões reais: { quando, avioes: [[lat, lon, dir, km/h]] }. Com mais de 40 min, não mostra. */
    ceu(r) {
      const t = Date.parse(r && r.quando);
      if (!t || !r.avioes.length || Date.now() - t > 40 * 60000) return;
      // Quem já estava segue; quem chegou agora faz a entrada.
      const ja = st.ceu ? st.ceu.ini : [], novo = performance.now() - (matchMedia('(prefers-reduced-motion: reduce)').matches ? CEU_MS : 0);
      st.ceu = { t, avioes: r.avioes, ini: r.avioes.map((_, i) => ja[i] ?? novo) };
      pedir();
    },
    destruir() { clearInterval(relogio); ro.disconnect(); mq.removeEventListener('change', trocouTema); window.removeEventListener('mv-tema', trocouTema); window.removeEventListener('mv-posicao', pedir); st.morto = true; st.obra = null; st.pintada = null; },
  };
}
