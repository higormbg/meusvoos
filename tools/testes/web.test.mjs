// Testes das partes do app web que não dependem da tela: posição do Sol, arcos do mapa e logos.
// Dados fictícios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const raiz = new URL('../../web/', import.meta.url);
const { pontoSubsolar, alturaSol, luzDoDia } = await import(new URL('js/sol.js', raiz));
const { arcoGeo, dadosGeo } = await import(new URL('js/mapa.js', raiz));
const { fonteInicial, logoCia, FONTES_LOGO } = await import(new URL('js/logos.js', raiz));

const perto = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} ≠ ${b} (±${tol})`);

test('Sol: solstícios, equinócio e meio-dia em Greenwich', () => {
  const dez = pontoSubsolar(new Date('2030-12-21T12:00:00Z'));
  perto(dez.lat, -23.44, 0.1, 'declinação em dezembro');
  perto(dez.lon, -0.5, 1, 'longitude ao meio-dia UTC');
  perto(pontoSubsolar(new Date('2030-06-21T12:00:00Z')).lat, 23.44, 0.1, 'declinação em junho');
  perto(pontoSubsolar(new Date('2030-03-20T12:00:00Z')).lat, 0, 0.5, 'equinócio');
  // 00:00 UTC: o Sol está do outro lado do mundo (perto de 180°).
  assert.ok(Math.abs(pontoSubsolar(new Date('2030-12-21T00:00:00Z')).lon) > 175);
});

test('Sol: dia e noite num lugar', () => {
  // Meio-dia em Brasília (15:00 UTC) em dezembro: Sol alto no Sul do Brasil; Tóquio é madrugada.
  const s = pontoSubsolar(new Date('2030-12-21T15:00:00Z'));
  assert.ok(alturaSol(-30, -51, s) > 0.9);
  assert.ok(alturaSol(35.7, 139.7, s) < -0.3);
  assert.equal(luzDoDia(0.5), 1);
  assert.equal(luzDoDia(-0.5), 0);
  const crep = luzDoDia(-0.03);
  assert.ok(crep > 0 && crep < 1, 'crepúsculo fica entre o dia e a noite');
});

test('Mapa: arco sem salto na linha de data e com pontas certas', () => {
  const a = { lat: -33.9, lon: 151.2 }, b = { lat: -33.4, lon: -70.8 }; // cruza o Pacífico
  const pts = arcoGeo(a, b, 64);
  assert.equal(pts.length, 65);
  for (let i = 1; i < pts.length; i++) assert.ok(Math.abs(pts[i][0] - pts[i - 1][0]) < 20, 'longitude contínua');
  perto(pts[0][0], 151.2, 1e-6, 'começa na origem');
  perto(((pts[64][0] + 540) % 360) - 180, -70.8, 1e-6, 'termina no destino');
  perto(pts[64][1], -33.4, 1e-6, 'latitude do destino');
});

test('Mapa: GeoJSON das rotas, aeroportos e avião', () => {
  const poa = { iata: 'POA', cidade: 'Porto Alegre', nome: 'Salgado Filho', lat: -30, lon: -51.2, n: 3 };
  const gru = { iata: 'GRU', cidade: 'São Paulo', nome: 'Guarulhos', lat: -23.4, lon: -46.5, n: 2 };
  const g = dadosGeo({ rotas: [{ a: poa, b: gru, n: 2, futura: true, destaque: true }], pontos: [poa, gru], aviao: { lat: -27, lon: -49, dir: 30 } });
  assert.equal(g.rotas.features.length, 1);
  assert.deepEqual(g.rotas.features[0].properties, { n: 2, futura: true, destaque: true });
  assert.equal(g.aeros.features[0].properties.iata, 'POA');
  assert.equal(g.aeros.features[0].properties.n, 3);
  assert.deepEqual(g.aviao.features[0].geometry.coordinates, [-49, -27]);
  assert.equal(dadosGeo({}).aviao.features.length, 0);
});

test('Logos: fonte que funcionou, falha que expira e código inválido', () => {
  const agora = Date.parse('2030-01-10T00:00:00Z');
  assert.equal(fonteInicial('LA', agora, {}), 0);
  assert.equal(fonteInicial('G3', agora, { G3: 1 }), 1, 'lembra da fonte que funcionou');
  assert.equal(fonteInicial('XX', agora, { XX: [-1, agora - 86400e3] }), -1, 'falhou ontem: só o selo');
  assert.equal(fonteInicial('XX', agora, { XX: [-1, agora - 8 * 86400e3] }), 0, 'falhou há 8 dias: tenta de novo');
  assert.equal(fonteInicial('L"', agora, {}), -1, 'código estranho não vira endereço');
  assert.equal(fonteInicial('AD', agora, { AD: 9 }), 0, 'índice fora da lista volta para a primeira fonte');
  FONTES_LOGO.forEach((f) => assert.match(f('LA'), /^https:\/\/[a-z0-9.-]+\/.*LA\.png$/));
});

test('Logos: selo seguro mesmo com texto estranho', () => {
  assert.match(logoCia(''), /✈/);
  const html = logoCia('<b>');
  assert.ok(!html.includes('<b>') && !html.includes('<img'), 'não injeta HTML nem busca logo');
});

test('CSP libera só os servidores de mapa e logos usados', () => {
  const html = readFileSync(new URL('index.html', raiz), 'utf8');
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  const dir = (n) => (csp.split(';').map((x) => x.trim()).find((x) => x.startsWith(`${n} `)) || '').split(/\s+/).slice(1);
  ['https://tiles.openfreemap.org', 'https://tiles.maps.eox.at'].forEach((h) => { assert.ok(dir('connect-src').includes(h), h); assert.ok(dir('img-src').includes(h), h); });
  ['https://images.kiwi.com', 'https://pics.avs.io', 'https://*.gstatic.com'].forEach((h) => assert.ok(dir('img-src').includes(h), h));
  assert.deepEqual(dir('script-src').filter((x) => x !== "'self'" && !x.startsWith('https://accounts.google.com')), [], 'nenhum script de fora além do login do Google');
  assert.ok(!csp.includes("'unsafe-inline'") && !csp.includes("'unsafe-eval'"));
  // A biblioteca do mapa vem do próprio site (versão "csp", sem eval nem worker em blob:).
  const mapa = readFileSync(new URL('js/mapa.js', raiz), 'utf8');
  assert.match(mapa, /maplibre-gl-csp\.js/);
  assert.match(mapa, /setWorkerUrl/);
});

test('Mapa: link do app Mapas da Apple sem dados além do lugar', async () => {
  const { appleMaps } = await import(new URL('js/mapa.js', raiz));
  assert.equal(appleMaps([-51.1714, -29.9939], 'Salgado Filho'), 'https://maps.apple.com/?ll=-29.99390,-51.17140&q=Salgado%20Filho');
});

test('Clima: previsão até 16 dias, antes disso o clima típico dos 3 anos anteriores', async () => {
  const { planoClima, resumirTipico, tempoDe, estadias } = await import(new URL('js/clima.js', raiz));
  const prev = planoClima('2030-06-12', '2030-06-26', '2030-06-05');
  assert.deepEqual(prev, { tipo: 'previsao', de: '2030-06-12', ate: '2030-06-20' }, 'corta no 16º dia');
  assert.deepEqual(planoClima('2030-06-01', '2030-06-04', '2030-06-02'), { tipo: 'previsao', de: '2030-06-02', ate: '2030-06-04' }, 'durante a viagem começa hoje');
  const tip = planoClima('2030-06-12', '2030-06-26', '2029-12-20');
  assert.equal(tip.tipo, 'tipico');
  assert.deepEqual(tip.anos.map((a) => `${a.de}/${a.ate}`), ['2029-06-12/2029-06-26', '2028-06-12/2028-06-26', '2027-06-12/2027-06-26']);
  assert.equal(planoClima('2030-06-12', '2030-06-26', '2030-07-01'), null, 'viagem que já passou');
  const serie = (max, min, chuva, cod) => ({ daily: { time: max.map((_, i) => `d${i}`), temperature_2m_max: max, temperature_2m_min: min, precipitation_sum: chuva, weather_code: cod } });
  const r = resumirTipico([serie([30, 28], [18, 20], [0, 5], [0, 1]), serie([29, null], [17, 19], [0, 0], [2, 0])]);
  assert.deepEqual(r, { max: 29, min: 18, chuvaPct: 33, codigo: 0, dias: 3 });
  assert.equal(resumirTipico([]), null);
  assert.equal(tempoDe(0)[0], '☀️');
  assert.equal(tempoDe(63)[1], 'Chuva');
  assert.equal(tempoDe(95)[0], '⛈️');
  // Estadia: chega em Roma no dia seguinte (voo noturno) e fica até a volta.
  const a = (iata, cidade) => ({ iata, cidade, lat: 1, lon: 2 });
  const vg = { paradas: ['Roma'], fim: '2030-06-26', trechos: [
    { conta: true, data: '2030-06-12', dias: '0', o: a('POA', 'Porto Alegre'), d: a('GRU', 'São Paulo') },
    { conta: true, data: '2030-06-12', dias: '1', o: a('GRU', 'São Paulo'), d: a('FCO', 'Roma') },
    { conta: true, data: '2030-06-26', dias: '0', o: a('FCO', 'Roma'), d: a('GRU', 'São Paulo') },
  ] };
  assert.deepEqual(estadias(vg), [{ cidade: 'Roma', lat: 1, lon: 2, inicio: '2030-06-13', fim: '2030-06-26' }]);
});

test('Página pública de acompanhamento: CSP fechada, sem login do Google e sem dados pessoais no código', () => {
  const html = readFileSync(new URL('acompanhar.html', raiz), 'utf8');
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.ok(!csp.includes('accounts.google.com'), 'não carrega o login do Google');
  assert.ok(!csp.includes("'unsafe-inline'") && !csp.includes("'unsafe-eval'"));
  assert.match(csp, /connect-src 'self' https:\/\/script\.google\.com https:\/\/script\.googleusercontent\.com;/);
  assert.match(html, /noindex, nofollow/);
  const js = readFileSync(new URL('js/acompanhar.js', raiz), 'utf8');
  assert.match(readFileSync(new URL('js/acomp-ja.js', raiz), 'utf8'), /location\.hash/, 'o token vem depois do #');
  assert.ok(!/mv_session|sessao/i.test(js), 'não usa a sessão do app');
  assert.equal([...js.matchAll(/localStorage\.\w+\((\w+)/g)].every((m) => m[1] === 'GUARDA'), true, 'só guarda a própria resposta');
  // App principal: libera o Open-Meteo para o clima.
  const app = readFileSync(new URL('index.html', raiz), 'utf8');
  assert.match(app, /connect-src [^;]*https:\/\/api\.open-meteo\.com https:\/\/archive-api\.open-meteo\.com/);
});

test('Avião estimado: anda pela rota, recomeça da posição da API e estima pelo horário com a API fora', async () => {
  const dados = await import(new URL('js/dados.js', raiz));
  const aer = JSON.parse(readFileSync(new URL('data/aeroportos.json', raiz), 'utf8'));
  globalThis.fetch = async () => ({ ok: true, json: async () => aer });
  await dados.carregarAeroportos();
  const { enriquecer, posicaoEstimada, distKm, rumo } = dados;
  const base = { id: 'x', voo: 'LA 9120', data: '2030-06-12', origem: 'GRU', destino: 'FCO', partida: '17:50', chegada: '10:15', dias: '1', status: 'programado' };
  const dep = Date.parse('2030-06-12T20:50:00Z'), arr = Date.parse('2030-06-13T08:15:00Z');
  // 1) Decolou no horário, sem posição da API: na metade do tempo, perto da metade do caminho.
  const meio = dep + (arr - dep) / 2;
  const v1 = enriquecer({ ...base, real_partida: new Date(dep).toISOString() }, meio);
  assert.equal(v1.emVoo, true);
  assert.equal(v1.pos.base, 'decolagem');
  assert.equal(v1.pos.estimada, true);
  const total = distKm(v1.o, v1.d);
  perto(distKm(v1.o, v1.pos), total / 2, total * 0.02, 'metade do caminho');
  assert.ok(Math.abs(v1.pos.dir - rumo(v1.pos, v1.d)) < 1, 'aponta para o destino');
  // Um minuto depois, andou (~ velocidade média).
  const v1b = posicaoEstimada(v1, meio + 60000);
  perto(distKm(v1.pos, v1b), total / ((arr - dep) / 60000), 2, 'anda a cada minuto');
  // 2) Posição nova da API: vira o ponto de partida e a conta recomeça dali.
  const p = { lat: 10, lon: -20, alt: 11000, vel: 900, dir: 40, quando: new Date(meio).toISOString() };
  const v2 = enriquecer({ ...base, real_partida: new Date(dep).toISOString(), api_posicao: JSON.stringify(p) }, meio + 5 * 60000);
  assert.equal(v2.pos.base, 'api');
  assert.equal(v2.pos.estimada, false, 'posição de 5 min atrás conta como da API');
  assert.equal(v2.pos.vel, 900);
  assert.ok(distKm(p, v2.pos) < 100, 'continua de onde a API viu');
  const v2b = enriquecer({ ...base, real_partida: new Date(dep).toISOString(), api_posicao: JSON.stringify(p) }, meio + 90 * 60000);
  assert.equal(v2b.pos.estimada, true);
  assert.equal(v2b.pos.media, true);
  assert.ok(distKm(v2b.pos, v2b.d) < distKm(p, v2b.d), 'segue em direção ao destino');
  // Posição velha de outro voo (antes da decolagem) é ignorada.
  const velha = { ...p, quando: new Date(dep - 5 * 3600e3).toISOString() };
  assert.equal(enriquecer({ ...base, real_partida: new Date(dep).toISOString(), api_posicao: JSON.stringify(velha) }, meio).pos.base, 'decolagem');
  // "Chega em": até 15 min de táxi ainda é no horário; atraso maior empurra a chegada.
  const saiu = (min, mais = {}) => enriquecer({ ...base, ...mais, real_partida: new Date(dep + min * 60000).toISOString() }, meio);
  assert.equal(saiu(7).pousoPrev, saiu(7).arrUtc); assert.equal(saiu(45).pousoPrev - saiu(45).arrUtc, 30 * 60000);
  assert.equal(saiu(7).decolouTxt, 'decolou'); assert.equal(saiu(0, { real_aprox: '1' }).decolouTxt, 'saiu por volta de');
  const pousou = (x) => enriquecer({ ...base, real_chegada: new Date(arr + 9 * 60000).toISOString(), real_aprox: x }, arr + 3600e3);
  assert.equal(pousou('').atrasoChegada, 9); assert.equal(pousou('2').atrasoChegada, null, 'hora aproximada não entra na pontualidade');
  const juntos = new Function(readFileSync(new URL('sw.js', raiz), 'utf8').match(/const juntos = .+;/)[0] + 'return juntos;')();
  assert.equal(juntos([{ quando: '2030-01-01T15:04:08Z' }, { quando: '2030-01-01T15:04:00Z' }, { quando: '2030-01-01T13:12:00Z' }]).length, 2); assert.equal(juntos([]).length, 0);
  // 3) API fora: sem decolagem confirmada e sem consulta desde antes da partida → pelo horário.
  const fora = enriquecer({ ...base, api_checado: new Date(dep - 2 * 3600e3).toISOString() }, meio);
  assert.equal(fora.voandoPrevisto, true);
  assert.equal(fora.passou, false);
  assert.equal(fora.pos.base, 'horario');
  // API respondeu depois da partida (ainda no chão, atrasado): nada de avião no mapa.
  const chao = enriquecer({ ...base, status: 'atrasado', api_checado: new Date(dep + 20 * 60000).toISOString() }, dep + 40 * 60000);
  assert.equal(chao.voandoPrevisto, false);
  assert.equal(chao.pos, null);
  // 4) Atrasado além do pouso previsto: fica quase no destino, sem passar dele.
  const tarde = enriquecer({ ...base, real_partida: new Date(dep).toISOString() }, arr + 30 * 60000);
  assert.ok(distKm(tarde.pos, tarde.d) < total * 0.01 && distKm(tarde.pos, tarde.d) > 0);
  // Pousou: sem avião.
  assert.equal(enriquecer({ ...base, real_partida: new Date(dep).toISOString(), real_chegada: new Date(arr).toISOString() }, arr + 60000).pos, null);
});

test('Seus aviões: família, fabricante, país da matrícula e contagens', async () => {
  const { familia, fabricante, paisMatricula, statsAeronaves, silhueta } = await import(new URL('js/aeronaves.js', raiz));
  assert.equal(familia('B77W'), 'largo');
  assert.equal(familia('E295'), 'regional');
  assert.equal(familia('AT76'), 'turboelice');
  assert.equal(familia('A20N'), 'estreito');
  assert.deepEqual(['B38M', 'A321', 'E295', 'AT72'].map(fabricante), ['Boeing', 'Airbus', 'Embraer', 'ATR']);
  assert.deepEqual(['PR-MYV', 'PT-MXE', 'N801AN', 'CC-BHH', 'HP-1847CMP', 'ZZ-123'].map(paisMatricula), ['BR', 'BR', 'US', 'CL', 'PA', '']);
  const v = (aeronave, matricula, dur) => ({ conta: true, aeronave, matricula, dur, km: 1000 });
  const s = statsAeronaves([v('B38M', 'PR-AAA', 100), v('B38M', 'PR-AAA', 90), v('A320', 'PR-BBB', 80), v('', 'PR-CCC', 60), { ...v('B738', '', 50), conta: false }]);
  assert.equal(s.total, 3);
  assert.equal(s.semModelo, 1);
  assert.equal(s.modelos[0].codigo, 'B38M');
  assert.equal(s.modelos[0].min, 190);
  assert.deepEqual(s.fabricantes, [['Boeing', 2], ['Airbus', 1]]);
  assert.equal(s.repetidos[0].matricula, 'PR-AAA');
  assert.equal(s.matriculas, 3);
  assert.match(silhueta('B77W'), /^<svg class="silhueta/);
  assert.ok(!/style=/.test(silhueta('A320', { cheio: true })), 'sem estilo inline (CSP)');
});

test('Login: o Google precisa da origem (sem no-referrer no app); a página pública continua sem', () => {
  const app = readFileSync(new URL('index.html', raiz), 'utf8');
  const pub = readFileSync(new URL('acompanhar.html', raiz), 'utf8');
  assert.match(app, /<meta name="referrer" content="strict-origin-when-cross-origin">/);
  assert.doesNotMatch(app, /no-referrer/);
  assert.match(pub, /<meta name="referrer" content="no-referrer">/);
});

test('Segurança: resumo do aparelho no login e nomes do mapa em português', async () => {
  const { aparelho } = await import(new URL('js/api.js', raiz));
  assert.equal(aparelho('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', false), 'iPhone · Safari');
  assert.equal(aparelho('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36', false), 'Android · Chrome');
  assert.equal(aparelho('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0', false), 'Windows · Edge');
  assert.equal(aparelho('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', true), 'iPhone · navegador (app instalado)');
  const { emPortugues } = await import(new URL('js/mapa.js', raiz));
  const tf = ['case', ['has', 'name:nonlatin'], ['concat', ['get', 'name:latin'], '\n', ['get', 'name:nonlatin']], ['coalesce', ['get', 'name_en'], ['get', 'name']]];
  const st = emPortugues({ layers: [{ id: 'label_country_1', layout: { 'text-field': tf } }, { id: 'shield', layout: { 'text-field': ['to-string', ['get', 'ref']] } }, { id: 'agua', paint: {} }] });
  assert.deepEqual(st.layers[0].layout['text-field'], ['coalesce', ['get', 'name:pt'], tf]);
  assert.deepEqual(st.layers[1].layout['text-field'], ['to-string', ['get', 'ref']], 'número de rodovia fica como está');
});

test('Desempenho: todo módulo que o app carrega na abertura vem em paralelo (modulepreload) e fica offline (service worker)', () => {
  const html = readFileSync(new URL('index.html', raiz), 'utf8');
  const sw = readFileSync(new URL('sw.js', raiz), 'utf8');
  const vistos = new Set();
  const visitar = (nome) => {
    if (vistos.has(nome)) return;
    vistos.add(nome);
    const src = readFileSync(new URL(`js/${nome}`, raiz), 'utf8');
    for (const m of src.matchAll(/^import[^'"]*['"]\.\/([\w-]+\.js)\?v=/gm)) visitar(m[1]);
  };
  visitar('app.js');
  const versao = /VERSION: '([\d.]+)'/.exec(readFileSync(new URL('js/config.js', raiz), 'utf8'))[1];
  for (const nome of vistos) {
    assert.ok(html.includes(`<link rel="modulepreload" href="js/${nome}?v=${versao}">`), `modulepreload de ${nome}`);
    assert.ok(sw.includes(`'./js/${nome}'`), `${nome} no service worker`);
  }
  assert.ok(vistos.size >= 12);
});

test('Mapa: o toque pega o aeroporto mais perto do dedo', async () => {
  const { maisPerto } = await import(new URL('js/mapa.js', raiz));
  const f = (iata, x, y) => ({ properties: { iata }, geometry: { coordinates: [x, y] } });
  const proj = ([x, y]) => ({ x, y });
  assert.equal(maisPerto([f('GRU', 20, 0), f('CGH', 5, 5)], { x: 0, y: 0 }, proj).properties.iata, 'CGH');
  assert.equal(maisPerto([], { x: 0, y: 0 }, proj), null);
});

test('Aparência: escolha salva vale antes da página abrir; automático segue o aparelho', () => {
  const html = readFileSync(new URL('index.html', raiz), 'utf8');
  assert.match(html, /<script src="js\/tema\.js\?v=[\d.]+"><\/script>/);
  assert.ok(html.indexOf('js/tema.js') < html.indexOf('<body>'));
  assert.ok(readFileSync(new URL('sw.js', raiz), 'utf8').includes("'./js/tema.js'"));
  const guarda = { mv_tema: 'dark' }, attr = {}, metas = [{ media: '(prefers-color-scheme: light)' }, { media: '(prefers-color-scheme: dark)' }];
  const window = { dispatchEvent() {} };
  const document = { documentElement: { setAttribute: (k, v) => { attr[k] = v; }, removeAttribute: (k) => { delete attr[k]; } }, querySelectorAll: () => metas };
  const localStorage = { getItem: (k) => guarda[k] ?? null, setItem: (k, v) => { guarda[k] = v; }, removeItem: (k) => { delete guarda[k]; } };
  new Function('window', 'document', 'localStorage', 'Event', readFileSync(new URL('js/tema.js', raiz), 'utf8'))(window, document, localStorage, class {});
  assert.equal(attr['data-theme'], 'dark'); assert.equal(metas[0].content, metas[1].content);
  window.mvTema.trocar('auto');
  assert.equal(attr['data-theme'], undefined); assert.equal(guarda.mv_tema, undefined); assert.notEqual(metas[0].content, metas[1].content);
});

test('Sobre: o deploy carimba data e número do ajuste, e a versão publicada sai do sw.js', () => {
  const cfg = readFileSync(new URL('js/config.js', raiz), 'utf8');
  const yml = readFileSync(new URL('../.github/workflows/pages.yml', raiz), 'utf8');
  assert.match(cfg, /BUILD: '',/); assert.match(cfg, /AJUSTE: '',/);
  assert.match(yml, /AJUSTE=\$\(git rev-list --count HEAD\)/); assert.match(yml, /fetch-depth: 0/);
  const v = /VERSION = 'mv-([\d.]+)'/.exec(readFileSync(new URL('sw.js', raiz), 'utf8'))[1];
  assert.equal(v, /VERSION: '([\d.]+)'/.exec(cfg)[1]);
});

test('Viagem: parada marcada como stopover nas notas não vira destino', async () => {
  const { agruparViagens } = await import(new URL('js/dados.js', raiz));
  const cid = { POA: 'Porto Alegre', PTY: 'Cidade do Panamá', JFK: 'Nova York' };
  const t = (id, o, d, dep, arr, notas = '') => ({ id, conta: true, data: dep.slice(0, 10), origem: o, destino: d, o: { cidade: cid[o], lat: 0, lon: 0 }, d: { cidade: cid[d], lat: 0, lon: 0 }, depUtc: Date.parse(dep), arrUtc: Date.parse(arr), notas });
  const voos = (nota) => [t('a', 'POA', 'PTY', '2030-04-06T04:00Z', '2030-04-06T11:00Z', nota), t('b', 'PTY', 'JFK', '2030-04-08T23:00Z', '2030-04-09T05:00Z'),
    t('c', 'JFK', 'PTY', '2030-04-14T13:00Z', '2030-04-14T19:00Z'), t('d', 'PTY', 'POA', '2030-04-14T20:00Z', '2030-04-15T03:00Z')];
  const [com] = agruparViagens(voos('Stopover no Panamá'), 'Porto Alegre');
  assert.equal(com.titulo, 'Nova York'); assert.deepEqual(com.stopovers, ['Cidade do Panamá']);
  assert.deepEqual(com.parte, { a: 'Ida', b: 'Ida', c: 'Volta', d: 'Volta' });
  const [sem] = agruparViagens(voos(''), 'Porto Alegre');
  assert.equal(sem.titulo, 'Cidade do Panamá e Nova York'); assert.equal(sem.parte.b, 'Entre cidades');
});

test('Viagem com só o trecho de volta cadastrado aparece como Volta', async () => {
  const { agruparViagens } = await import(new URL('js/dados.js', raiz));
  const [g] = agruparViagens([{ id: 'x', conta: true, data: '2030-06-26', origem: 'GRU', destino: 'POA', o: { cidade: 'São Paulo', lat: 0, lon: 0 }, d: { cidade: 'Porto Alegre', lat: 0, lon: 0 }, depUtc: 1, arrUtc: 2 }], 'Porto Alegre');
  assert.equal(g.titulo, 'São Paulo'); assert.equal(g.parte.x, 'Volta');
});

test('Promoções: separa Brasil e exterior, da mais barata para a mais cara', async () => {
  const { filtrarPromos } = await import(new URL('js/passagens.js', raiz));
  const l = [{ cidade: 'Caracas', pais: 'Venezuela', preco: 2713 }, { cidade: 'Foz', pais: 'Brasil', preco: 828 }, { cidade: 'Cuiabá', pais: 'Brazil', preco: 675 }];
  assert.equal(filtrarPromos(l, 'br').map((x) => x.cidade).join(), 'Cuiabá,Foz');
  assert.equal(filtrarPromos(l, 'ext').map((x) => x.cidade).join(), 'Caracas');
});

test('Direitos: só aparece com cancelamento ou atraso, e muda com a espera e o país', async () => {
  const { direitos } = await import(new URL('js/direitos.js', raiz));
  const agora = Date.parse('2030-05-01T12:00:00Z');
  const v = (x) => ({ status: 'programado', o: { pais: 'BR' }, d: { pais: 'BR' }, km: 850, depUtc: agora, partida: '09:00', api_partida: '', atrasoPartida: null, atrasoChegada: null, ...x });
  const vale = (x, min = 0) => direitos(v(x), agora + min * 6e4).itens.map((i) => (i.vale ? 1 : 0)).join('');
  assert.equal(direitos(v({}), agora), null);
  assert.equal(direitos(v({ api_partida: '09:40' }), agora), null);
  assert.equal(vale({ api_partida: '10:30' }), '000');
  assert.equal(vale({ api_partida: '11:30' }, 60), '000', 'só esperou 1 hora até agora');
  assert.equal(vale({ api_partida: '11:30' }, 125), '100');
  assert.equal(vale({ api_partida: '13:30' }), '001', 'atraso de 4 h já conhecido: escolhe na hora');
  assert.equal(vale({ api_partida: '13:30' }, 250), '111');
  assert.equal(vale({ partida: '23:00', api_partida: '01:30' }, 130), '100', 'passou da meia-noite');
  assert.equal(vale({ status: 'cancelado' }), '001');
  assert.equal(direitos(v({ api_partida: '13:30', depUtc: agora + 9 * 864e5 }), agora), null, 'atraso só perto do dia');
  assert.equal(direitos(v({ status: 'cancelado', depUtc: agora - 60 * 864e5 }), agora), null, 'histórico antigo não mostra');
  const it = { o: { pais: 'IT' }, d: { pais: 'BR' }, km: 9000, realDep: agora - 12 * 36e5, realArr: agora - 1000, depUtc: agora - 15 * 36e5, atrasoPartida: 200, atrasoChegada: 190 };
  const r = direitos(v(it), agora);
  assert.match(r.itens.at(-1).txt, /€ 600/); assert.equal(r.itens.at(-1).vale, true);
  assert.match(direitos(v({ ...it, d: { pais: 'FR' }, km: 1100 }), agora).itens.at(-1).txt, /€ 250/);
  assert.equal(direitos(v({ o: { pais: 'US' }, status: 'cancelado' }), agora), null);
});

test('Aviso de preço: sugestão de limite e lista', async () => {
  const { limiteSugerido, alvosHtml } = await import(new URL('js/passagens.js', raiz));
  assert.equal(limiteSugerido(1082), 970);
  assert.equal(alvosHtml([]), '');
  const h = alvosHtml([{ id: '"><x', de: 'POA', para: 'GRU', ida: '2030-05-01', volta: '', max: 500, preco: null, quando: '' }]);
  assert.match(h, /R\$\s500/); assert.ok(!h.includes('"><x'));
});

test('Voo com atraso longo não vira realizado nem aparece no ar antes de sair', async () => {
  const { enriquecer } = await import(new URL('js/dados.js', raiz));
  const dep = Date.parse('2030-05-01T12:00:00Z');
  const v = { id: '1', voo: 'LA 9001', data: '2030-05-01', origem: 'POA', destino: 'GRU', partida: '09:00', chegada: '10:40', partida_utc: '2030-05-01T12:00:00Z', chegada_utc: '2030-05-01T13:40:00Z', api_partida: '14:30', status: 'atrasado' };
  const as = (h) => enriquecer(v, dep + h * 36e5);
  assert.equal(as(3).passou, false); assert.equal(as(3).voandoPrevisto, false); assert.equal(as(3).status, 'atrasado');
  assert.equal(as(8).passou, true);
});

test('Quem vende: lista com companhia marcada, volta escolhida e nomes escapados', async () => {
  const { vendedoresHtml, resultadoHtml } = await import(new URL('js/passagens.js', raiz));
  const h = vendedoresHtml({ itens: [{ nome: '<b>Zupper', preco: 640 }, { nome: 'GOL', preco: 668, cia: true }], volta: { sai: '2030-05-05 18:00', chega: '2030-05-05 19:40', conexoes: [], cias: ['GOL'] }, link: 'javascript:alert(1)', restam: 200 });
  assert.match(h, /&lt;b&gt;Zupper/); assert.match(h, /GOL.*companhia aérea/); assert.match(h, /18:00 → 19:40, direto/); assert.ok(!h.includes('javascript:'));
  assert.match(vendedoresHtml({ itens: [] }), /não mostrou/);
  const x = { preco: 1, cias: ['GOL'], cod: 'G3', de: 'POA', para: 'GRU', sai: '2030-05-01 06:10', chega: '2030-05-01 07:50', duracao: 100, conexoes: [] };
  const l = resultadoHtml({ itens: [{ ...x, tok: 'i:abc' }, x] }, {});
  assert.equal(l.split('data-action="quem-vende"').length, 2, 'sem código, o cartão não vira botão');
});

test('Comprar separado: mostra a economia quando compensa e uma linha discreta quando não', async () => {
  const { resultadoHtml } = await import(new URL('js/passagens.js', raiz));
  const x = { preco: 600, total: 1200, cias: ['GOL'], cod: 'G3', de: 'POA', para: 'GRU', sai: '2030-05-01 06:10', chega: '2030-05-01 07:50', duracao: 100, conexoes: [] };
  const h = resultadoHtml({ itens: [{ ...x, separado: { um: 500, economia: 100 } }], comparado: true }, { pessoas: 2 });
  assert.match(h, /economizar R\$\s100/); assert.match(h, /uma por R\$\s500 e a outra por cerca de R\$\s600, em vez de R\$\s1\.200 juntas/);
  assert.match(resultadoHtml({ itens: [x], comparado: true }, { pessoas: 2 }), /não compensa/);
  assert.ok(!/separad/.test(resultadoHtml({ itens: [x] }, { pessoas: 1 })));
});

test('Feriadões: Páscoa certa e datas de 2027', async () => {
  const { pascoa, feriadoes } = await import(new URL('js/feriados.js', raiz));
  assert.equal(pascoa(2026), '2026-04-05'); assert.equal(pascoa(2027), '2027-03-28'); assert.equal(pascoa(2030), '2030-04-21');
  const l = feriadoes('2026-12-25', 20), por = (n) => l.find((x) => x.nome.startsWith(n));
  assert.deepEqual(por('Carnaval'), { nome: 'Carnaval', ida: '2027-02-06', volta: '2027-02-09', emenda: '' });
  assert.deepEqual(por('Páscoa'), { nome: 'Páscoa', ida: '2027-03-26', volta: '2027-03-28', emenda: '' });
  assert.deepEqual(por('Corpus'), { nome: 'Corpus Christi', ida: '2027-05-27', volta: '2027-05-30', emenda: '2027-05-28' });
  assert.deepEqual(por('Farroupilha'), { nome: 'Farroupilha (RS)', ida: '2027-09-18', volta: '2027-09-20', emenda: '' });
  assert.ok(!l.some((x) => x.nome === 'Tiradentes' && x.ida.startsWith('2027')), 'quarta-feira não é feriadão');
});

test('Posição ao vivo: aceita a que está na rota, recusa a de outro lugar e põe o voo no ar', async () => {
  const { enriquecer, receberPosicao, talvezNoAr } = await import(new URL('js/dados.js', raiz));
  const dep = Date.parse('2030-05-01T12:00:00Z'), agora = dep + 40 * 6e4;
  const v0 = { id: '1', voo: 'LA 9001', data: '2030-05-01', origem: 'POA', destino: 'GRU', partida: '09:00', chegada: '10:40', partida_utc: '2030-05-01T12:00:00Z', chegada_utc: '2030-05-01T13:40:00Z', status: 'programado', api_checado: '2030-05-01T12:10:00Z' };
  const p = { lat: -26.7, lon: -48.9, alt: 9000, vel: 740, dir: 33, quando: new Date(agora - 5000).toISOString(), fonte: 'adsb' };
  const v = enriquecer(v0, agora);
  assert.equal(v.voandoPrevisto, false); assert.equal(talvezNoAr(v, agora), true);
  assert.equal(receberPosicao(v, { ...p, lat: -3, lon: -60 }, agora), false);
  assert.equal(receberPosicao(v, p, agora), true);
  assert.equal(v.voandoPrevisto, true); assert.equal(v.pos.fonte, 'adsb'); assert.equal(v.pos.dir, 33); assert.ok(Math.abs(v.pos.lat - p.lat) < 0.05);
  const fam = enriquecer({ ...v0, api_posicao: JSON.stringify(p) }, agora);
  assert.equal(fam.visto, true); assert.equal(fam.pos.vel, 740);
  assert.equal(talvezNoAr(enriquecer({ ...v0, status: 'cancelado' }, agora), agora), false);
});

test('Câmbio: moeda do destino, moeda fraca ao contrário e aviso existente', async () => {
  const { moedaViagem, cambioHtml } = await import(new URL('js/cambio.js', raiz));
  const t = (c, pais) => ({ conta: true, d: { cidade: c, pais } });
  assert.equal(moedaViagem({ trechos: [t('Lima', 'PE'), t('Roma', 'IT'), t('POA', 'BR')], paradas: ['Roma'] }), 'EUR');
  assert.equal(moedaViagem({ trechos: [t('Rio', 'BR')], paradas: ['Rio'] }), '');
  const c = { moeda: 'EUR', hoje: 6.05, data: '2030-01-12', min: 6, max: 6.46 };
  assert.match(cambioHtml(c, null), /perto do menor/); assert.match(cambioHtml(c, null), /value="5,85"/);
  assert.match(cambioHtml(c, { max: 5.8 }), /Aviso em <b>R\$\s5,80/);
  assert.match(cambioHtml({ moeda: 'CLP', hoje: 0.00625, data: '', min: 0, max: 0 }, null), /R\$ 1 = 160 CLP/);
});

test('Avião que segue reto: anda na direção certa e volta com tempo negativo', async () => {
  const { seguirReto } = await import(new URL('js/globo.js', raiz));
  const n = seguirReto(0, 0, 0, 900, 60), l = seguirReto(0, 179.9, 90, 900, 60);
  assert.ok(Math.abs(n.lat - 8.09) < 0.02 && Math.abs(n.lon) < 1e-9); assert.ok(l.lon < -170 && Math.abs(l.lat) < 1e-9);
  const v = seguirReto(n.lat, n.lon, 0, 900, -60); assert.ok(Math.abs(v.lat) < 1e-6);
});

test('ficha do avião tocado no mapa: só mostra a rota que combina com a posição', async () => {
  const dados = await import(new URL('js/dados.js', raiz).href + `?v=${/VERSION: '([^']+)'/.exec(readFileSync(new URL('js/config.js', raiz), 'utf8'))[1]}`);
  const antes = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL('data/aeroportos.json', raiz), 'utf8')) });
  await dados.carregarAeroportos(); globalThis.fetch = antes;
  const { trechoDoAviao, fichaAviao, tempoQueFalta } = await import(new URL('js/aviao.js', raiz));
  const t = (rotas, lat, lon, dir, alt = 10000) => { const r = trechoDoAviao(rotas, { lat, lon, dir, alt }); return r ? `${r.o.iata}-${r.d.iata}` : null; };
  // Subindo de Porto Alegre para o norte: a base velha (Vitória → Congonhas) não combina.
  assert.equal(t([['VIX', 'CGH'], ['POA', 'GRU']], -28.2, -50.3, 30), 'POA-GRU');
  assert.equal(t([['VIX', 'CGH']], -28.2, -50.3, 30), null);
  assert.equal(t([['GRU', 'POA']], -28.2, -50.3, 30), null, 'indo para o lado contrário');
  assert.equal(t([['GRU', 'POA', 'GRU']], -28.2, -50.3, 30), 'POA-GRU', 'ida e volta com o mesmo número');
  assert.equal(t([['EZE', 'GIG', 'SCL']], -28.5, -49.9, 58), 'EZE-GIG', 'voo com escala: o trecho certo');
  assert.equal(t([['POA', 'GRU']], -29.99, -51.17, 200, 0), 'POA-GRU', 'no chão a direção não conta');
  assert.equal(t([['GRU', 'PFB']], -28.55, -49.07, 220), null, 'descendo pelo litoral não vai para o interior');
  assert.equal(t([['GRU', 'POA']], -28.55, -49.07, 220), 'GRU-POA');
  assert.equal(t([['CNF', 'POA']], -29.77, -50.49, 263, 6000), 'CNF-POA', 'curva de chegada');
  assert.equal(t([['ZZZ', 'GRU']], -28.2, -50.3, 30), null); assert.equal(trechoDoAviao([], { lat: 0, lon: 0 }), null);
  const v = { voo: 'LA 9001', modelo: 'A20N', reg: 'PR-XXX', alt: 6500, vel: 720, sobe: 1 }, tr = trechoDoAviao([['POA', 'GRU']], { lat: -28.2, lon: -50.3, dir: 30, alt: 6500 });
  const h = fichaAviao(v, tr);
  assert.match(h, /LA 9001<\/b> · LATAM/); assert.match(h, /Porto Alegre \(POA\) → São Paulo \(GRU\)/); assert.match(h, /Airbus A320neo · PR-XXX/);
  assert.match(h, /6\.500 m, subindo · 720 km\/h/); assert.match(h, /Faltam 6\d\d km, (uns \d+ min|cerca de 1h)/);
  assert.match(fichaAviao(v, null), /Origem e destino não encontrados/); assert.match(fichaAviao(v, null, { buscando: true }), /Buscando/);
  const jato = fichaAviao({ voo: 'PSOLV', reg: 'PS-OLV', modelo: '<b>', alt: 0, vel: 0 }, null);
  assert.ok(!/Origem|PS-OLV|<b><\/span>/.test(jato)); assert.match(jato, /&lt;b&gt;/); assert.match(jato, /Parado no chão/);
  assert.equal(tempoQueFalta(9000, 900), 'umas 10h10'); assert.equal(tempoQueFalta(20, 400), 'uns 10 min');
});

test('aviões perto de mim: conta só quem está no ar, com distância e direção', async () => {
  const { pertoDeMim } = await import(new URL('js/aviao.js', raiz));
  const eu = { lat: -10, lon: -40 }, a = (voo, lat, lon, alt = 5000) => ({ voo, lat, lon, alt });
  assert.equal(pertoDeMim([a('LA 1', -9.8, -40), a('LA 2', -10, -39.5), a('LA 3', -10.01, -40, 0), a('LA 4', -20, -40)], eu), '2 aviões no ar a até 80 km de você. O mais perto é o LA 1, a 22 km, para o norte.');
  assert.match(pertoDeMim([a('LA 2', -10.3, -40.3)], eu), /^1 avião no ar .* É o LA 2, a 47 km, para o sudoeste\.$/);
  assert.match(pertoDeMim([a('LA 5', -10.005, -40)], eu), /bem em cima de você/);
  assert.match(pertoDeMim([], eu), /^Nenhum avião/);
});

test('contagem em meses ao lado dos dias', async () => {
  const { mesesAte } = await import(new URL('js/ui.js', raiz));
  assert.equal(mesesAte('2030-06-12', '2029-12-25'), '5 meses e 18 dias');
  assert.equal(mesesAte('2030-06-12', '2030-01-12'), '5 meses');
  assert.equal(mesesAte('2030-04-01', '2030-01-31'), '2 meses e 1 dia', 'mês mais curto');
  assert.equal(mesesAte('2031-03-01', '2030-01-10'), '1 ano e 1 mês');
  assert.equal(mesesAte('2032-01-10', '2030-01-10'), '2 anos');
  assert.equal(mesesAte('2030-03-02', '2030-01-01'), '2 meses e 1 dia'); // 60 dias
  assert.equal(mesesAte('2030-03-01', '2030-01-01'), '', 'a menos de 60 dias, só os dias');
  assert.equal(mesesAte('2029-01-01', '2030-01-01'), ''); assert.equal(mesesAte('', '2030-01-01'), '');
});

test('formulário: o quadradinho de "Quem voa" não herda o tamanho dos campos de texto', () => {
  const css = readFileSync(new URL('../../web/css/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.f \.quem-op input \{[^}]*width: 20px; height: 20px; min-height: 0; padding: 0;/);
});

test('globo de perto: busca poucos pedaços, os certos; de longe não busca nada', async () => {
  const { planoDetalhe } = await import(new URL('js/globo.js', raiz));
  const sen = (g) => Math.sin(g * Math.PI / 180);
  const vista = [{ lon: -62, sen: sen(-16) }, { lon: -37, sen: sen(-16) }, { lon: -62, sen: sen(-37) }, { lon: -37, sen: sen(-37) }];
  const p = planoDetalhe(vista, 32);
  assert.equal(p.z, 5);
  assert.ok(p.nx * p.ny <= 16);
  // Porto Alegre e São Paulo ficam no pedaço 5/11/18 (x/y).
  assert.ok(p.x0 <= 11 && p.x0 + p.nx > 11 && p.y0 <= 18 && p.y0 + p.ny > 18);
  assert.equal(planoDetalhe(vista, 6), null, 'globo inteiro: a foto do app basta');
  // Vista atravessando o 180°: a longitude contínua não vira o mundo todo.
  assert.ok(planoDetalhe([{ lon: 172, sen: 0 }, { lon: 190, sen: 0.2 }], 32).nx <= 3);
  // As duas páginas com globo liberam a fonte das imagens.
  ['index.html', 'acompanhar.html'].forEach((h) => assert.match(readFileSync(new URL(h, raiz), 'utf8'), /img-src[^;]*https:\/\/tiles\.maps\.eox\.at/));
});

test('Monitorar: confere o formulário, mostra o melhor preço e quando a venda abre', async () => {
  const { lerMonitor, monitoradoHtml, diasFlex } = await import(new URL('js/passagens.js', raiz));
  const { usarAeroportos } = await import(new URL('js/dados.js', raiz)).then((m) => ({ usarAeroportos: m.usarAeroportos || null }));
  if (usarAeroportos) usarAeroportos(JSON.parse(readFileSync(new URL('data/aeroportos.json', raiz), 'utf8')));
  const h = monitoradoHtml({ id: '"><x', flex: 1, de: 'POA', para: 'JFK', sai1: '2030-12-20', ida: '2030-12-23', dmin: 5, dmax: 7, max: 3500, quando: '' }, '2030-01-10');
  assert.match(h, /abrem a venda por volta de 29 jan 2030/); assert.ok(!h.includes('"><x'));
  const m = monitoradoHtml({ id: 'a', flex: 1, de: 'POA', para: 'JFK', sai1: '', ida: '', dmin: 5, dmax: 7, max: 0, costuma: 4000, quando: '2030-01-10T00:00:00Z', melhor: { ida: '2030-03-02', volta: '2030-03-08', preco: 3890, dias: 6 }, mais: { ida: '2030-03-02', volta: '2030-03-10', preco: 3300, dias: 8 } }, '2030-01-10');
  assert.match(m, /3\.890/); assert.match(m, /Com 8 dias/); assert.match(m, /Já comprei/);
  const y = { id: 'a', flex: 1, de: 'POA', para: 'BKK', sai1: '', ida: '', dmin: 10, dmax: 10, max: 0, preco: 9400, quando: '2030-01-10T15:00:00Z', melhor: { ida: '2030-05-02', volta: '2030-05-12', preco: 9400, dias: 10 },
    menor: { preco: 8500, quando: '2030-01-05T17:40:00Z', ida: '2030-05-05', volta: '2030-05-15' }, reg: [['2030-01-02T15:00:00Z', 8972], ['2030-01-05T17:40:00Z', 8500], ['2030-01-10T15:00:00Z', 9400]] };
  const c = monitoradoHtml(y, '2030-01-10');
  assert.match(c, /Menor já visto: <b>R\$\s?8\.500<\/b>, em 05\/01 às \d\d:40/); assert.match(c, /R\$\s?900 mais caro/); assert.match(c, /▼ R\$\s?472/); assert.match(c, /▲ R\$\s?900/);
  const k = monitoradoHtml({ ...y, comprado: '2030-01-11T15:00:00Z' }, '2030-01-12'); assert.match(k, /<b>Comprado<\/b> em 11\/01/); assert.ok(!/preco-pausar/.test(k)); assert.match(k, /Voltar a conferir/); assert.ok(!/Ver voos|Aviso toda vez/.test(k));
  const pz = monitoradoHtml({ ...y, pausado: '2030-01-11T15:00:00Z' }, '2030-01-12');
  assert.match(pz, /<b>Pausado<\/b> em 11\/01/); assert.match(pz, /Retomar/); assert.match(pz, /Último preço/); assert.match(pz, /Mudanças de preço/); assert.match(pz, /Já comprei/);
  assert.ok(!/Agora|Aviso toda vez|Ver voos/.test(pz)); assert.match(c, />Pausar</);
  assert.equal(diasFlex([1, 2, 3].map((i) => ({ flex: 1, dmin: 5, dmax: 7, pausado: i > 1 ? 'x' : '' }))), 2, 'pausado não entra na conta');
  assert.equal(diasFlex([{ flex: 1, dmin: 5, dmax: 9 }, { flex: 1, dmin: 5, dmax: 9, comprado: 'x' }]), 2);
  assert.equal(diasFlex([{ flex: 1, dmin: 5, dmax: 7 }]), 2); assert.equal(diasFlex([1, 2, 3].map(() => ({ flex: 1, dmin: 5, dmax: 7 }))), 5);
  assert.match(lerMonitor({ de: '', para: 'JFK' }).erro, /origem/);
});

test('botão Atualizar da Sincronização mostra que está buscando e avisa se falhar', () => {
  const js = readFileSync(new URL('js/app.js', raiz), 'utf8');
  assert.match(js, /recarregar: async \(el\) => \{\s+el\.disabled = true; el\.classList\.add\('girando'\)/);
  assert.match(readFileSync(new URL('css/app.css', raiz), 'utf8'), /\.girando \.ico \{ animation: gira/);
});

test('pedaços do mapa ficam guardados no aparelho entre versões, com limite', () => {
  const sw = readFileSync(new URL('sw.js', raiz), 'utf8');
  assert.match(sw, /k !== PESADOS && k !== MAPAS/); assert.match(sw, /chaves\.length >= MAPAS_MAX/);
  const re = new RegExp(sw.match(/const EH_MAPA = \/(.+)\/;/)[1]);
  assert.ok(re.test('https://tiles.maps.eox.at/wmts/1.0.0/blackmarble_3857/default/g/5/18/11.jpg'));
  assert.ok(!re.test('https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/5/18/11.jpg'), 'o satélite do mapa grande não entra');
});

test('segunda data abre no dia seguinte à primeira, na busca e em Monitorar', () => {
  const js = readFileSync(new URL('js/passagens.js', raiz), 'utf8');
  assert.match(js, /abrirDepois\(form\.ida, form\.volta, marcar\)/); assert.match(js, /abrirDepois\(sai1, sai2, marcarMon\)/);
});

test('globo pinta aos poucos, guarda a última pintura e para quando a tela fecha', () => {
  const js = readFileSync(new URL('js/globo.js', raiz), 'utf8');
  assert.match(js, /function\* pintarEsfera/); assert.match(js, /performance\.now\(\) < fim/);
  assert.match(js, /prontas\.get\(vista\)/); assert.match(js, /if \(st\.morto \|\|/);
});

test('rolar a página com o dedo no globo não gira nem repinta; mapa grande tenta de novo antes de avisar', () => {
  const g = readFileSync(new URL('js/globo.js', raiz), 'utf8');
  assert.match(g, /if \(toques\.size === 1 && !\(inicio && inicio\.gira\)\) return;/);
  assert.ok(!/pointerdown', \(e\) => \{\s+canvas\.setPointerCapture/.test(g), 'só prende o dedo quando está girando');
  assert.match(readFileSync(new URL('js/mapa.js', raiz), 'utf8'), /map\.refreshTiles\(ev\.sourceId/);
});

test('foto do mapa grande: tenta 3 vezes no download, desiste se o mapa cancelou', async () => {
  const { baixarFirme } = await import(new URL('js/mapa.js', raiz));
  const antes = globalThis.fetch; let n = 0; const urls = [];
  const falhaAte = (k) => { n = 0; globalThis.fetch = async (u) => { urls.push(u); n += 1; if (n <= k) throw new TypeError('Load failed'); return { ok: true, arrayBuffer: async () => new ArrayBuffer(3) }; }; };
  try {
    falhaAte(2); assert.equal((await baixarFirme({ url: 'firme://x.y/1.jpg' }, null, 1)).data.byteLength, 3); assert.equal(n, 3); assert.equal(urls[0], 'https://x.y/1.jpg');
    falhaAte(9); await assert.rejects(baixarFirme({ url: 'firme://x.y/1.jpg' }, null, 1), /Load failed/); assert.equal(n, 3);
    falhaAte(9); const c = new AbortController(); c.abort(); await assert.rejects(baixarFirme({ url: 'firme://x.y/1.jpg' }, c, 1)); assert.equal(n, 1);
  } finally { globalThis.fetch = antes; }
});

test('modo Mapa: o relevo baixa com nova tentativa; os desenhos ficam como estão', async () => {
  const { fotosFirmes } = await import(new URL('js/mapa.js', raiz));
  const st = fotosFirmes({ sources: { ne2: { type: 'raster', tiles: ['https://t.x/{z}.png'] }, omt: { type: 'vector', url: 'https://t.x/planet' } } });
  assert.equal(st.sources.ne2.tiles[0], 'firme://t.x/{z}.png'); assert.equal(st.sources.omt.url, 'https://t.x/planet');
});

test('globo adianta os pedaços da outra metade do dia, só depois dos que estão na tela', () => {
  const g = readFileSync(new URL('js/globo.js', raiz), 'utf8');
  assert.match(g, /quantasPecas\(\) === plano\.nx \* plano\.ny\) adiantar\(camadas\[0\] === 'dia' \? 'noite' : 'dia'/);
});

test('link da família aparece na viagem, dentro do voo e no Mais', () => {
  const js = readFileSync(new URL('js/telas.js', raiz), 'utf8');
  assert.match(js, /familiaHtml\(d, vg\.trechos, vg\.titulo\)/); assert.match(js, /familiaHtml\(d, voos, titulo\)/);
  assert.match(js, /Nenhum link ativo\. Abra um voo/);
});

test('depois do pouso o voo fica em Próximos com a bagagem; conexão e página da família têm frase própria', async () => {
  const dados = await import(new URL('js/dados.js', raiz)); const { bagagemTxt, cartaoTrecho } = await import(new URL('js/cartao.js', raiz));
  const antes = globalThis.fetch; globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL('data/aeroportos.json', raiz), 'utf8')) });
  await dados.carregarAeroportos(); globalThis.fetch = antes;
  const M = 60000, pouso = Date.now() - 20 * M, iso = (ms) => new Date(ms).toISOString();
  const cru = { id: 'x', voo: 'LA 9001', data: iso(pouso).slice(0, 10), origem: 'POA', destino: 'CGH', partida: '10:00', chegada: '11:40', partida_utc: iso(pouso - 100 * M), chegada_utc: iso(pouso), real_partida: iso(pouso - 95 * M), real_chegada: iso(pouso), status: 'programado', api_terminal_chegada: '1' };
  const em = (min, x = {}) => dados.enriquecer({ ...cru, ...x }, pouso + min * M);
  assert.equal(em(20).passou, true); assert.equal(em(20).desembarque, true); assert.equal(em(91).desembarque, false);
  assert.equal(em(120, { origem: 'SCL' }).desembarque, true, 'internacional espera mais');
  const txt = (min, x, p) => bagagemTxt(em(min, x), p, pouso + min * M);
  assert.match(txt(20), /ainda não divulgada\. Vá para a área de bagagens do terminal 1; o app segue/);
  assert.match(txt(60), /não foi divulgada\. Procure a área de bagagens do terminal 1 e confira/);
  assert.equal(txt(20, { api_esteira: '5' }), 'Bagagem na esteira 5, terminal 1.'); assert.equal(txt(100), '');
  assert.equal(txt(20, {}, true), 'Agora é a hora de pegar a bagagem.');
  const a = em(20), b = dados.enriquecer({ ...cru, id: 'y', origem: 'CGH', destino: 'SDU', partida_utc: iso(pouso + 120 * M), chegada_utc: iso(pouso + 180 * M), real_partida: '', real_chegada: '' }, pouso + 20 * M);
  dados.marcarConexoes([{ trechos: [a, b] }]); assert.equal(a.segue, true); assert.equal(b.segue, false); assert.match(bagagemTxt(a), /vai direto: não precisa pegar em CGH/);
  assert.match(cartaoTrecho(em(20, { api_esteira: '5' })), /Pousou[^]*class="bagagem"[^]*esteira 5/); assert.equal(cartaoTrecho(em(20, { api_esteira: '5' })).split('esteira 5').length, 2);
});

test('mala na conexão: a mesma regra no app e no monitor, com os casos que mais confundem', async () => {
  const web = readFileSync(new URL('js/malas.js', raiz), 'utf8'), gs = readFileSync(new URL('../api/Malas.gs', raiz), 'utf8');
  const corpo = (s) => s.match(/function regraMala_\(c\) \{[^]*?\n\}\n/)[0];
  assert.equal(corpo(web), corpo(gs), 'mude nos dois arquivos');
  const dados = await import(new URL('js/dados.js', raiz)); const { malaEntre } = await import(new URL('js/malas.js', raiz));
  const antes = globalThis.fetch; globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL('data/aeroportos.json', raiz), 'utf8')) });
  await dados.carregarAeroportos(); globalThis.fetch = antes;
  const H = 3600e3, t0 = Date.parse('2030-06-12T12:00:00Z'), iso = (ms) => new Date(ms).toISOString();
  const v = (rota, k, x = {}) => dados.enriquecer({ id: `${rota}${k}`, voo: x.voo || 'LA 9001', data: '2030-06-12', origem: rota.slice(0, 3), destino: rota.slice(4), partida_utc: iso(t0 + k * 5 * H), chegada_utc: iso(t0 + k * 5 * H + 2 * H), status: 'programado', reserva: 'AAA111', ...x }, t0);
  const m = (r1, r2, x1, x2) => malaEntre(v(r1, 0, x1), v(r2, 1, x2)), n = (...a) => (m(...a) || {}).nivel;
  // Ida e volta da Europa: na ida vai direto; na volta, pega em Guarulhos.
  assert.equal(n('POA-GRU', 'GRU-FCO'), 'direto'); assert.equal(n('FCO-GRU', 'GRU-POA'), 'retira');
  assert.match(m('FCO-GRU', 'GRU-POA').txt, /Pegue a mala em GRU, passe pela alfândega e despache de novo, mesmo que a etiqueta diga POA/);
  assert.match(m('FCO-GRU', 'GRU-POA').onde, /Duty Free/); assert.match(m('FCO-GRU', 'GRU-POA', {}, { voo: 'G3 1' }).onde, /GOL/);
  assert.equal(n('GRU-LIS', 'LIS-FCO'), 'direto'); assert.equal(n('GRU-FCO', 'FCO-CTA'), 'direto');
  // Estados Unidos: sempre no primeiro aeroporto, até seguindo para outro país.
  assert.equal(n('GRU-MIA', 'MIA-LAS'), 'retira'); assert.equal(n('GRU-MIA', 'MIA-LHR'), 'retira'); assert.equal(n('LAS-MIA', 'MIA-GRU'), 'direto');
  assert.equal(n('YYZ-JFK', 'JFK-MIA'), 'direto'); assert.equal(n('LHR-ATL', 'ATL-MCO'), 'confere');
  // Vizinhos.
  assert.equal(n('POA-PTY', 'PTY-JFK'), 'direto'); assert.equal(n('GRU-SCL', 'SCL-CJC'), 'retira'); assert.equal(n('GRU-SCL', 'SCL-LIM'), 'direto');
  assert.equal(n('GRU-BOG', 'BOG-CTG'), 'direto'); assert.equal(n('GRU-LIM', 'LIM-CUZ'), 'retira'); assert.equal(n('BSB-CUN', 'CUN-MEX'), 'retira');
  assert.equal(n('GRU-MEX', 'MEX-GDL'), 'confere'); assert.equal(n('GRU-ICN', 'ICN-CJU'), 'confere');
  // Troca de aeroporto e reservas diferentes ganham de tudo.
  assert.match(m('FCO-GRU', 'CGH-POA').txt, /Pegue a mala em GRU e leve com você até CGH/);
  assert.match(m('POA-GRU', 'GRU-FCO', {}, { reserva: 'BBB222' }).txt, /reservas diferentes/);
  assert.match(m('POA-GRU', 'GRU-FCO', { reserva: '' }, { reserva: '' }).txt, /se os voos forem da mesma reserva/);
  // Não é conexão: bate e volta, mais de 24 h.
  assert.equal(m('POA-CGH', 'CGH-POA'), null); assert.equal(malaEntre(v('POA-GRU', 0), v('GRU-FCO', 6)), null);
});

test('foto do mapa só entra inteira: pela metade espera, e se não completar conta como falha', async () => {
  const { pixels } = await import(new URL('js/globo.js', raiz));
  let vezes = 0, pronta = 3; const W = 4, H = 4, antes = { Image: globalThis.Image, document: globalThis.document };
  globalThis.Image = class { constructor() { this.naturalWidth = W; this.naturalHeight = H; } set src(u) { this.u = u; setTimeout(() => this.onload()); } decode() { return Promise.resolve(); } };
  globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() { vezes += 1; }, getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(vezes >= pronta ? 255 : 0) }) }) }) };
  try {
    assert.equal((await pixels('a.jpg')).data[63], 255); assert.equal(vezes, 3);
    vezes = 0; pronta = 99; await assert.rejects(pixels('a.jpg'), /incompleta/);
    vezes = 0; assert.equal((await pixels('mascara.png', { opaca: false })).w, 4);
  } finally { Object.assign(globalThis, antes); }
});

test('"chega em" acompanha a posição real: perto diz pousando, longe usa a distância, sem sinal volta ao horário', async () => {
  const { chegadaViva, pousando, restanteMin } = await import(new URL('js/dados.js', raiz));
  const { aoVivoHtml } = await import(new URL('js/cartao.js', raiz));
  const agora = Date.now(), d = { lat: -23.626, lon: -46.656 };
  const p = (x) => ({ fonte: 'adsb', lat: -23.58, lon: -46.68, alt: 850, vel: 243, quando: new Date(agora - 30000).toISOString(), ...x });
  const v = { d, pousoPrev: agora + 17 * 60000, posApi: p({}) };
  assert.ok(pousando(v, agora)); assert.ok(chegadaViva(v, agora) - agora < 4 * 60000);
  assert.equal(pousando({ ...v, posApi: p({ alt: 9000 }) }, agora), false);
  perto(restanteMin(200), 28, 1, '200 km (voo real: 28 min)');
  assert.equal(chegadaViva({ ...v, posApi: p({ quando: new Date(agora - 30 * 60000).toISOString() }) }, agora), v.pousoPrev, 'sinal velho');
  // O mesmo tanto na API (api/AoVivo.gs).
  const m = /function restanteMin_\(km\) \{ return (.+); \}/.exec(readFileSync(new URL('../../api/AoVivo.gs', import.meta.url), 'utf8'))[1];
  for (const km of [0, 6, 150, 151, 900, 9000]) perto(new Function('km', `return ${m}`)(km), restanteMin(km), 1e-9, 'API e app iguais');
  const o = { id: 'x', emVoo: true, decolouTxt: 'saiu às', realDep: agora - 80 * 60000, o: { lat: -29.99, lon: -51.17, tz: 'America/Sao_Paulo' }, dur: 100 };
  const html = aoVivoHtml({ ...v, ...o, pos: { lat: -23.58, lon: -46.68 } });
  assert.match(html, /pousando/); assert.doesNotMatch(html, /chega em/);
});

test('aeroportos: todos com fuso, regionais do Brasil e busca por código ou começo de palavra', async () => {
  const m = await import(new URL('js/dados.js', raiz)), base = JSON.parse(readFileSync(new URL('data/aeroportos.json', raiz), 'utf8'));
  const antes = globalThis.fetch; globalThis.fetch = async () => ({ ok: true, json: async () => base });
  try { await m.carregarAeroportos(); } finally { globalThis.fetch = antes; }
  assert.deepEqual(Object.keys(base).filter((k) => !base[k][5]), []);
  ['PTO', 'FBE', 'UMU', 'CFB', 'JDO', 'GVR', 'OPS', 'DOU', 'JJG', 'BYO'].forEach((k) => assert.ok(base[k] && base[k][6], k));
  const cod = (t) => m.buscarAeroportos(t).map((a) => a.iata);
  assert.equal(cod('pto')[0], 'PTO'); assert.ok(!cod('pto').includes('FME'), 'Tipton não');
  assert.equal(cod('pato b')[0], 'PTO'); assert.ok(cod('salgado').includes('POA')); assert.equal(cod('gru')[0], 'GRU');
});
