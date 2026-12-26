// Globo 3D em canvas, sem bibliotecas: projeção ortográfica pixel a pixel sobre as imagens da
// Terra da NASA (Blue Marble de dia, Black Marble de noite, equirretangulares 2048×1024), com o
// lado da noite onde o Sol está posto agora. Rotas em arco e aeroportos por cima.
// Arrastar para o lado gira o globo; para cima ou para baixo, a página rola normalmente (o globo
// pequeno não "prende" o dedo). Um toque ou a pinça abrem o mapa grande, que tem zoom de verdade.
// Sem aoTocar (ex.: computador com roda do mouse), a pinça e a roda aproximam o próprio globo.
// Se as imagens não carregarem, usa a máscara simples de terra e mar (data/terra.png).

import { pontoSubsolar } from './sol.js?v=1.15.2';

const RAD = Math.PI / 180;
const LUT = 8192; // tabela seno da latitude → linha da imagem (evita um asin por pixel)
let MASCARA = null; // { w, h, bits: Uint8Array, linhaDe: Uint16Array }
let TEX = null; // { w, h, dia: Uint32Array, noite: Uint32Array, linhaDe: Uint16Array }
let carregando = null;

function tabelaLinhas(h) {
  const linhaDe = new Uint16Array(LUT + 1);
  for (let k = 0; k <= LUT; k++) {
    const lat = Math.asin(k / LUT * 2 - 1);
    linhaDe[k] = Math.min(h - 1, Math.floor((90 - lat / RAD) / 180 * h));
  }
  return linhaDe;
}

function pixels(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      resolve({ w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data });
    };
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });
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
        TEX = { w: d.w, h: d.h, dia: new Uint32Array(d.data.buffer), noite: new Uint32Array(n.data.buffer), linhaDe: tabelaLinhas(d.h) };
      })
      .catch(() => pixels('data/terra.png').then((m) => {
        const bits = new Uint8Array(m.w * m.h);
        for (let i = 0; i < bits.length; i++) bits[i] = m.data[i * 4] > 127 ? 1 : 0;
        MASCARA = { w: m.w, h: m.h, bits, linhaDe: tabelaLinhas(m.h) };
      }))
      .catch((e) => { carregando = null; throw e; });
  }
  return carregando;
}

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
  const st = { lon: c0.lon, lat: Math.max(-60, Math.min(60, c0.lat)), zoom: 1, arrastando: false, pedido: false, img: null, imgKey: '', buf: null };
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
  function pintarEsfera(R, escala) {
    const fonte = TEX || MASCARA;
    if (!fonte) return null;
    const sol = TEX ? pontoSubsolar(new Date()) : null;
    const lado = Math.ceil(2 * R * escala) + 2;
    const iw = Math.min(lado, Math.ceil(W * escala) + 2), ih = Math.min(lado, Math.ceil(H * escala) + 2);
    const key = `${iw}x${ih}|${lado}|${st.lon.toFixed(2)}|${st.lat.toFixed(2)}|${cor.escuro}|${sol ? `${sol.lon.toFixed(1)},${sol.lat.toFixed(1)}` : ''}`;
    if (st.img && st.imgKey === key) return st.img;
    // Reaproveita o mesmo buffer enquanto o tamanho não muda (menos memória e coleta de lixo no arraste).
    const img = st.buf && st.buf.width === iw && st.buf.height === ih ? st.buf : (st.buf = ctx.createImageData(iw, ih));
    const d = img.data, { w, linhaDe } = fonte;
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
    const mar = cor.mar || [0, 0, 0], terra = cor.terra || [0, 0, 0];
    for (let j = 0; j < ih; j++) {
      const y = (my - j - 0.5) / r;
      const ycp = y * cp, ysp = y * sp, y2 = y * y;
      for (let i = 0; i < iw; i++) {
        const x = (i + 0.5 - mx) / r;
        const rho2 = x * x + y2;
        const o = (j * iw + i) * 4;
        if (rho2 > 1.0004) { d[o + 3] = 0; continue; } // fora da esfera (o buffer é reaproveitado)
        const z = Math.sqrt(Math.max(0, 1 - rho2));
        const sl = Math.max(-1, Math.min(1, ycp + z * sp));
        let lon = l0 + Math.atan2(x, z * cp - ysp);
        lon = ((lon / RAD + 540) % 360) - 180;
        const u = Math.min(w - 1, Math.floor((lon + 180) * lw));
        const idx = linhaDe[Math.round((sl + 1) * 0.5 * LUT)] * w + u;
        if (TEX) {
          const s = x * sx + y * sy + z * sz; // seno da altura do Sol neste ponto
          let t = (s + 0.1) / 0.18; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const dia = t * t * (3 - 2 * t), noite = 1 - dia;
          const luz = (0.62 + 0.38 * Math.min(1, Math.max(0, s) * 1.6)) * (0.8 + 0.2 * z) * dia;
          const pd = TEX.dia[idx], pn = TEX.noite[idx];
          // Uint32 em little-endian: R no byte baixo.
          const lz = noite * 1.45;
          d[o] = (pd & 255) * luz + (pn & 255) * lz + 4 * noite;
          d[o + 1] = ((pd >>> 8) & 255) * luz + ((pn >>> 8) & 255) * lz + 7 * noite;
          d[o + 2] = ((pd >>> 16) & 255) * luz + ((pn >>> 16) & 255) * lz + 16 * noite;
        } else {
          const t = MASCARA.bits[idx];
          const luz = cor.escuro ? 0.55 + 0.45 * z : 0.82 + 0.18 * z;
          d[o] = (t ? terra[0] : mar[0]) * luz; d[o + 1] = (t ? terra[1] : mar[1]) * luz; d[o + 2] = (t ? terra[2] : mar[2]) * luz;
        }
        // Borda suave (antisserrilhado)
        const borda = (1 - Math.sqrt(rho2)) * r;
        d[o + 3] = borda >= 1 ? 255 : Math.max(0, borda) * 255;
      }
    }
    st.img = img; st.imgKey = key;
    return img;
  }

  const tmp = document.createElement('canvas');
  const tctx = tmp.getContext('2d');

  function desenhar() {
    st.pedido = false;
    if (!W || !H) return;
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
    const escala = st.arrastando ? Math.min(1, dpr) * 0.6 : Math.min(dpr, 1.5);
    const img = pintarEsfera(R, escala);
    if (img) {
      if (tmp.width !== img.width || tmp.height !== img.height) { tmp.width = img.width; tmp.height = img.height; }
      tctx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(tmp, cx - img.width / escala / 2, cy - img.height / escala / 2, img.width / escala, img.height / escala);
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
    st.img = null;
    pedir();
  }
  const ro = new ResizeObserver(medir);
  ro.observe(canvas);

  // Arrastar e pinça. Um toque rápido, sem arrastar, abre o mapa grande (quando há aoTocar).
  const toques = new Map();
  let pinca = 0, inicio = null;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    toques.set(e.pointerId, { x: e.clientX, y: e.clientY });
    st.arrastando = true;
    inicio = toques.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now(), moveu: false } : null;
    if (toques.size === 2) { const [a, b] = [...toques.values()]; pinca = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  canvas.addEventListener('pointermove', (e) => {
    const ant = toques.get(e.pointerId);
    if (!ant) return;
    const atual = { x: e.clientX, y: e.clientY };
    toques.set(e.pointerId, atual);
    if (inicio && Math.hypot(atual.x - inicio.x, atual.y - inicio.y) > 8) inicio.moveu = true;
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
      st.lon -= (atual.x - ant.x) / R / RAD;
      st.lat = Math.max(-80, Math.min(80, st.lat + (atual.y - ant.y) / R / RAD));
    }
    pedir();
  });
  const soltar = (e) => {
    toques.delete(e.pointerId);
    if (toques.size < 2) pinca = 0;
    if (!toques.size) {
      st.arrastando = false; st.img = null; setTimeout(pedir, 60);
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
    st.img = null; pedir();
  }, { passive: false });
  if (aoTocar) {
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'button');
    canvas.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); aoTocar({ lon: st.lon, lat: st.lat, zoom: st.zoom }); } });
  }

  const mq = matchMedia('(prefers-color-scheme: dark)');
  const trocouTema = () => { cor = cores(); st.img = null; pedir(); };
  mq.addEventListener('change', trocouTema);
  window.addEventListener('mv-tema', trocouTema);
  window.addEventListener('mv-posicao', pedir); // chegou posição real do avião

  // O Sol anda 0,25° por minuto: repinta a linha do dia e da noite a cada minuto (só se visível).
  // O avião estimado também anda a cada minuto.
  const relogio = setInterval(() => { if ((TEX || typeof aviao === 'function') && !document.hidden && canvas.isConnected) pedir(); }, 60000);

  carregarTerra().then(() => { cor = cores(); st.img = null; pedir(); }).catch(() => pedir());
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
    destruir() { clearInterval(relogio); ro.disconnect(); mq.removeEventListener('change', trocouTema); window.removeEventListener('mv-tema', trocouTema); window.removeEventListener('mv-posicao', pedir); st.buf = null; st.img = null; },
  };
}
