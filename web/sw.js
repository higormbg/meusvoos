// Service worker: guarda só o "casco" do app (HTML, CSS, JS, ícones, mapa e aeroportos).
// Nunca guarda respostas da API.

// Mantenha igual a CONFIG.VERSION (js/config.js). Mudar este valor publica uma versão nova.
const VERSION = 'mv-1.24.1';
// Sessão do aparelho (o app grava aqui) para buscar o texto do aviso quando chega um push.
const SESSAO = 'mv-sessao';
// Arquivos grandes que mudam pouco (biblioteca do mapa e imagens da Terra): ficam guardados entre
// versões do app, pelo endereço completo (com ?v=), e só baixam de novo quando o ?v= muda.
const PESADOS = 'mv-pesados';
// Pedaços nítidos do globo (imagens da Terra, NASA/EOX): baixam uma vez e ficam no aparelho.
const MAPAS = 'mv-mapas';
const MAPAS_MAX = 150;
const EH_MAPA = /^https:\/\/tiles\.maps\.eox\.at\/wmts\/1\.0\.0\/(blue|black)marble_3857\//;
const EH_PESADO = /\/(vendor\/maplibre\/|data\/terra-(dia|noite)\.jpg)/;
const SHELL = [
  './', './index.html', './manifest.webmanifest', './css/app.css', './fonts/inter.woff2',
  './js/tema.js', './js/app.js', './js/telas.js', './js/dados.js', './js/globo.js', './js/aviao.js', './js/malas.js', './js/api.js', './js/ui.js', './js/config.js', './js/demo.js',
  './js/sol.js', './js/mapa.js', './js/logos.js', './js/cartao.js', './js/clima.js', './js/aeronaves.js', './js/passagens.js', './js/direitos.js', './js/feriados.js', './js/cambio.js',
  './data/aeroportos.json', './data/terra.png', './assets/icons/icon-192.png', './assets/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await Promise.all(SHELL.map(async (u) => {
      const res = await fetch(new Request(`${u}${u.includes('?') ? '&' : '?'}v=${VERSION}`, { cache: 'reload' }));
      if (!res.ok) throw new Error(`${u}: ${res.status}`);
      await cache.put(u, res);
    }));
    await self.skipWaiting();
  })());
});

// Os outros apps moram no mesmo endereço e dividem este espaço: só apaga o que é deste app (mv-).
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('mv-') && k !== VERSION && k !== SESSAO && k !== PESADOS && k !== MAPAS).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'GET' && event.request.mode === 'cors' && EH_MAPA.test(url.href)) {
    event.respondWith(caches.open(MAPAS).then(async (cache) => {
      const salvo = await cache.match(event.request.url);
      if (salvo) return salvo;
      const res = await fetch(event.request);
      if (res.ok) {
        const chaves = await cache.keys();
        if (chaves.length >= MAPAS_MAX) await Promise.all(chaves.slice(0, 30).map((r) => cache.delete(r))); // sai o mais antigo
        await cache.put(event.request.url, res.clone());
      }
      return res;
    }));
    return;
  }
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.endsWith('/sw.js')) return;
  if (EH_PESADO.test(url.pathname)) {
    event.respondWith(caches.open(PESADOS).then(async (cache) => {
      const salvo = await cache.match(event.request);
      if (salvo) return salvo;
      const res = await fetch(event.request);
      if (res.ok) {
        // Guarda a versão nova e apaga as antigas do mesmo arquivo.
        const velhos = (await cache.keys()).filter((r) => new URL(r.url).pathname === url.pathname);
        await Promise.all(velhos.map((r) => cache.delete(r)));
        await cache.put(event.request, res.clone());
      }
      return res;
    }));
    return;
  }
  event.respondWith(caches.open(VERSION).then(async (cache) => (await cache.match(event.request, { ignoreSearch: true })) || fetch(event.request)));
});

// Aviso (Web Push). Chega sem conteúdo, de propósito: nada sobre os voos passa pelo serviço de push
// da Apple/Google. Aqui, com a sessão do aparelho, o app pede à API os últimos avisos e monta o texto.
const TITULOS = {
  cancelado: 'Voo cancelado', horario: 'Horário mudou', atraso: 'Voo atrasado', portao: 'Portão do voo', desviado: 'Voo desviado',
  sumiu: 'Confira seu voo', email: 'E-mail da companhia', conexao: 'Conexão em risco', checkin: 'Check-in aberto',
  saida: 'Hora de ir para o aeroporto', resumo: 'Resumo da viagem', importado: 'Voo novo pelo e-mail', completado: 'Histórico completado',
  decolou: 'Decolou', pousou: 'Pousou', esteira: 'Bagagem na esteira', preco: 'Passagem no seu preço', cambio: 'Câmbio no seu valor',
};

async function avisosRecentes() {
  try {
    const cache = await caches.open(SESSAO);
    const r = await cache.match('./__sessao');
    if (!r) return null;
    const { api, s } = await r.json();
    if (!api || !s) return null;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 7000);
    const res = await fetch(api, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow', signal: ctrl.signal,
      body: JSON.stringify({ action: 'avisos.ultimos', params: {}, session: s }),
    });
    clearTimeout(t);
    const d = await res.json();
    if (!d.ok) return null;
    if (typeof d.session === 'string' && d.session.length < 2048) await cache.put('./__sessao', new Response(JSON.stringify({ api, s: d.session })));
    const agora = Date.now();
    // Só os que saíram juntos: um aviso de horas antes não entra na conta do "(+1 aviso)".
    const avisos = juntos((d.result.avisos || []).filter((a) => agora - Date.parse(a.quando) < 2 * 3600e3));
    const teste = d.result.teste && agora - Date.parse(d.result.teste) < 5 * 60e3 && !(avisos[0] && Date.parse(avisos[0].quando) > Date.parse(d.result.teste));
    return { avisos, teste };
  } catch { return null; }
}

const juntos = (xs) => xs.filter((a) => Date.parse(xs[0].quando) - Date.parse(a.quando) < 5 * 60e3);

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    const r = await avisosRecentes();
    const a = r && !r.teste && r.avisos[0];
    const titulo = r && r.teste ? 'Meus Voos' : a ? (TITULOS[a.tipo] || 'Meus Voos') : 'Meus Voos';
    const corpo = r && r.teste ? 'Teste: os avisos estão chegando neste aparelho.'
      : a ? `${a.voo ? `${a.voo} · ` : ''}${a.mensagem}${r.avisos.length > 1 ? ` (+${r.avisos.length - 1} aviso${r.avisos.length > 2 ? 's' : ''})` : ''}`
        : 'Novidade nos seus voos. Toque para ver.';
    await self.registration.showNotification(titulo, {
      body: corpo.slice(0, 340),
      icon: './assets/icons/icon-192.png',
      badge: './assets/icons/icon-192.png',
      tag: a ? `${a.tipo}-${a.id || a.voo}` : 'voo',
      data: { url: a && a.id ? `./#/voo/${encodeURIComponent(a.id)}` : a && a.tipo === 'preco' ? './#/passagens' : './#/proximos' },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const alvo = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const aberta = janelas.find((c) => c.url.startsWith(self.registration.scope));
    if (aberta) { await aberta.focus(); if ('navigate' in aberta) await aberta.navigate(alvo).catch(() => {}); return; }
    await self.clients.openWindow(alvo);
  })());
});
