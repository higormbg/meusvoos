// Globo 3D em canvas, sem bibliotecas: projeção ortográfica pixel a pixel sobre uma máscara de
// terra (data/terra.png, equirretangular 2048×1024), com rotas em arco e aeroportos por cima.
// Arrastar gira o globo; dois dedos (ou a roda do mouse) aproximam.

const RAD = Math.PI / 180;
let MASCARA = null; // { w, h, bits: Uint8Array, linhaDe: Uint16Array }
const LUT = 8192; // tabela seno da latitude → linha da máscara (evita um asin por pixel)
let carregandoMascara = null;

function carregarMascara() {
  if (MASCARA) return Promise.resolve(MASCARA);
  if (!carregandoMascara) {
    carregandoMascara = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, 0, 0);
        const px = g.getImageData(0, 0, c.width, c.height).data;
        const bits = new Uint8Array(c.width * c.height);
        for (let i = 0; i < bits.length; i++) bits[i] = px[i * 4] > 127 ? 1 : 0;
        const linhaDe = new Uint16Array(LUT + 1);
        for (let k = 0; k <= LUT; k++) {
          const lat = Math.asin(k / LUT * 2 - 1);
          linhaDe[k] = Math.min(c.height - 1, Math.floor((90 - lat / RAD) / 180 * c.height));
        }
        MASCARA = { w: c.width, h: c.height, bits, linhaDe };
        resolve(MASCARA);
      };
      img.onerror = () => { carregandoMascara = null; reject(new Error('mapa')); };
      img.src = 'data/terra.png';
    });
  }
  return carregandoMascara;
}

function cores() {
  const escuro = document.documentElement.dataset.theme === 'dark'
    || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  return escuro
    ? { escuro, mar: [14, 33, 58], terra: [52, 78, 104], borda: 'rgba(124,196,255,.35)', rota: '#8fd0ff', rotaFutura: 'rgba(143,208,255,.55)', ponto: '#ffffff', texto: 'rgba(235,241,250,.9)' }
    : { escuro, mar: [196, 222, 244], terra: [250, 248, 242], borda: 'rgba(23,105,194,.25)', rota: '#1769c2', rotaFutura: 'rgba(23,105,194,.5)', ponto: '#0b1220', texto: 'rgba(11,18,32,.85)' };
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

// Estrelas fixas (só no tema escuro), geradas por semente.
const ESTRELAS = (() => {
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: 140 }, () => ({ x: r(), y: r(), a: 0.2 + r() * 0.6, t: r() < 0.1 ? 1.4 : 0.8 }));
})();

export function criarGlobo(canvas, { rotas = [], pontos = [], rotulos = true, aviao = null } = {}) {
  const ctx = canvas.getContext('2d');
  const c0 = centroDe(pontos);
  const st = { lon: c0.lon, lat: Math.max(-60, Math.min(60, c0.lat)), zoom: 1, arrastando: false, pedido: false, img: null, imgKey: '', buf: null };
  let W = 0, H = 0, dpr = 1, cor = cores();
  const arcos = rotas.map((r) => ({ ...r, pts: arco(r.a, r.b) }));
  // Zoom inicial: aproxima quando todas as rotas são regionais.
  const maxAng = pontos.reduce((m, p) => Math.max(m, Math.acos(Math.max(-1, Math.min(1,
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
   * Pinta o globo (mar, terra, luz) pixel a pixel, só na parte que aparece na tela (com zoom alto,
   * a esfera é bem maior que o canvas). Em arraste, usa resolução menor.
   */
  function pintarEsfera(R, escala) {
    if (!MASCARA) return null;
    const lado = Math.ceil(2 * R * escala) + 2;
    const iw = Math.min(lado, Math.ceil(W * escala) + 2), ih = Math.min(lado, Math.ceil(H * escala) + 2);
    const key = `${iw}x${ih}|${lado}|${st.lon.toFixed(2)}|${st.lat.toFixed(2)}|${cor.escuro}`;
    if (st.img && st.imgKey === key) return st.img;
    // Reaproveita o mesmo buffer enquanto o tamanho não muda (menos memória e coleta de lixo no arraste).
    const img = st.buf && st.buf.width === iw && st.buf.height === ih ? st.buf : (st.buf = ctx.createImageData(iw, ih));
    const d = img.data, { w, bits, linhaDe } = MASCARA;
    const lw = w / 360;
    const p0 = st.lat * RAD, sp = Math.sin(p0), cp = Math.cos(p0), l0 = st.lon * RAD;
    const r = R * escala, mx = iw / 2, my = ih / 2;
    const [mr, mg, mb] = cor.mar, [tr, tg, tb] = cor.terra;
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
        const v = linhaDe[Math.round((sl + 1) * 0.5 * LUT)];
        const terra = bits[v * w + u];
        const luz = cor.escuro ? 0.55 + 0.45 * z : 0.82 + 0.18 * z;
        d[o] = (terra ? tr : mr) * luz; d[o + 1] = (terra ? tg : mg) * luz; d[o + 2] = (terra ? tb : mb) * luz;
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
    halo.addColorStop(0, cor.escuro ? 'rgba(124,196,255,.28)' : 'rgba(23,105,194,.16)');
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
      ctx.fillStyle = `rgb(${cor.mar.join(',')})`;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    }

    // Rotas
    ctx.lineCap = 'round';
    arcos.forEach((a) => {
      ctx.strokeStyle = a.futura ? cor.rotaFutura : cor.rota;
      ctx.lineWidth = Math.min(3.2, 1.3 + Math.log2(a.n) * 0.6);
      ctx.setLineDash(a.futura ? [5, 5] : []);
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

    // Aeroportos
    ctx.font = '600 11px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const usados = [];
    pontos.forEach((p) => {
      const q = projetar(p.lat, p.lon);
      if (q.z <= 0.02) return;
      const sx = cx + q.x * R, sy = cy - q.y * R;
      ctx.beginPath(); ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = cor.ponto; ctx.fill();
      ctx.lineWidth = 1.6; ctx.strokeStyle = cor.rota; ctx.stroke();
      if (!rotulos) return;
      // Rótulo só onde há espaço livre
      const bx = sx + 7, by = sy - 8, bw = ctx.measureText(p.iata).width + 2;
      if (usados.some((u) => bx < u.x + u.w && bx + bw > u.x && Math.abs(by - u.y) < 12)) return;
      usados.push({ x: bx, y: by, w: bw });
      ctx.fillStyle = cor.texto;
      ctx.fillText(p.iata, bx, by);
    });

    // Avião ao vivo: triângulo na direção do voo, com halo.
    if (aviao) {
      const q = projetar(aviao.lat, aviao.lon, 0.012);
      if (q.z > 0) {
        const sx = cx + q.x * R, sy = cy - q.y * R;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fillStyle = cor.rota; ctx.globalAlpha = 0.22; ctx.fill(); ctx.globalAlpha = 1;
        ctx.rotate(((aviao.dir || 0) - 0) * RAD);
        ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.5, 6); ctx.closePath();
        ctx.fillStyle = cor.rota; ctx.fill();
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

  // Arrastar e pinça
  const toques = new Map();
  let pinca = 0;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    toques.set(e.pointerId, { x: e.clientX, y: e.clientY });
    st.arrastando = true;
    if (toques.size === 2) { const [a, b] = [...toques.values()]; pinca = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  canvas.addEventListener('pointermove', (e) => {
    const ant = toques.get(e.pointerId);
    if (!ant) return;
    const atual = { x: e.clientX, y: e.clientY };
    toques.set(e.pointerId, atual);
    if (toques.size === 2) {
      const [a, b] = [...toques.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinca) st.zoom = Math.max(0.8, Math.min(8, st.zoom * dist / pinca));
      pinca = dist;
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
    if (!toques.size) { st.arrastando = false; st.img = null; setTimeout(pedir, 60); }
  };
  canvas.addEventListener('pointerup', soltar);
  canvas.addEventListener('pointercancel', soltar);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    st.zoom = Math.max(0.8, Math.min(8, st.zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
    st.img = null; pedir();
  }, { passive: false });

  const mq = matchMedia('(prefers-color-scheme: dark)');
  const trocouTema = () => { cor = cores(); st.img = null; pedir(); };
  mq.addEventListener('change', trocouTema);

  carregarMascara().then(() => { st.img = null; pedir(); }).catch(() => pedir());
  medir();

  return {
    destruir() { ro.disconnect(); mq.removeEventListener('change', trocouTema); st.buf = null; st.img = null; },
  };
}
