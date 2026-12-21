// Página TEMPORÁRIA (dados fictícios) para conferir no ar o mapa grande e os logos. Será apagada.
import { abrirMapa } from './mapa.js?v=1.0.0';
import { logoCia, ligarLogos } from './logos.js?v=1.0.0';

const log = (m) => { document.getElementById('log').textContent += `${new Date().toISOString().slice(11, 19)} ${m}\n`; };
ligarLogos();
const cias = ['LA', 'G3', 'AD', 'CM', 'AA', 'TP', 'AZ', 'DM', 'AR', 'H2', 'O6', 'ZZ'];
document.getElementById('logos').innerHTML = cias.map((c) => logoCia(c)).join('');
const bsb = { iata: 'BSB', cidade: 'Brasília', nome: 'Aeroporto de Brasília', lat: -15.869, lon: -47.921, n: 2 };
const lis = { iata: 'LIS', cidade: 'Lisboa', nome: 'Humberto Delgado', lat: 38.774, lon: -9.134, n: 2 };
const cdg = { iata: 'CDG', cidade: 'Paris', nome: 'Charles de Gaulle', lat: 49.010, lon: 2.548, n: 1 };
const ctx = { rotas: [{ a: bsb, b: lis, n: 1, futura: true, destaque: true }, { a: lis, b: cdg, n: 1, futura: true, destaque: true }], pontos: [bsb, lis, cdg], foco: [[bsb.lon, bsb.lat], [cdg.lon, cdg.lat]], enquadrar: true };
const c = document.createElement('canvas');
log(`webgl2: ${!!c.getContext('webgl2')} · webgl: ${!!document.createElement('canvas').getContext('webgl')}`);
window.addEventListener('error', (e) => log(`erro global: ${e.message}`));
window.addEventListener('unhandledrejection', (e) => log(`promessa: ${(e.reason && e.reason.message) || e.reason}`));
setTimeout(() => log(`logos: ${[...document.querySelectorAll('.cia')].map((x) => `${x.dataset.cia || '?'}:${x.classList.contains('tem-logo') ? (x.querySelector('img') || {}).dataset?.fonte : 'selo'}`).join(' ')}`), 5000);
let m;
try { m = await abrirMapa(document.getElementById('mapa'), ctx, { aoErro: (e) => log(`aviso: ${e}`), aoMudarModo: (x) => log(`modo: ${x}`) }); log('mapa criado'); } catch (e) { log(`falhou: ${e && e.message}`); throw e; }
let ok = 0, falhas = 0;
m.mapa.on('sourcedata', (e) => { if (e.tile && e.sourceId !== 'sombra') ok += 1; });
m.mapa.on('error', (e) => { falhas += 1; if (falhas < 6) log(`erro: ${(e.error && e.error.message) || e}`.slice(0, 160)); });
m.mapa.on('idle', () => log(`idle: ${ok} tiles ok, ${falhas} erros, zoom ${m.mapa.getZoom().toFixed(1)}`));
document.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => m.trocarModo(b.dataset.m)));
window.__mapa = m;
