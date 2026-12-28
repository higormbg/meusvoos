// Página de teste do globo (sem dados de ninguém): mede as imagens da região.
import { criarGlobo } from './globo.js?v=1.17.0';
const r = document.getElementById('r'), c = document.getElementById('c');
c.style.width = '390px'; c.style.height = '325px'; c.style.display = 'block';
const a = { iata: 'POA', lat: -29.995, lon: -51.167 }, b = { iata: 'GRU', lat: -23.432, lon: -46.468 };
criarGlobo(c, { rotas: [{ a, b, n: 1, destaque: true }], pontos: [a, b], foco: [a, b] });
const L = []; const diz = (t) => { L.push(t); r.textContent = L.join('\n'); };
const base = 'https://tiles.maps.eox.at/wmts/1.0.0/blackmarble_3857/default/g/5/';
for (const t of ['18/11', '17/10', '19/12']) {
  const t0 = performance.now();
  await new Promise((ok) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => { diz(`img cors ${t} ok ${Math.round(performance.now() - t0)} ms`); ok(); }; i.onerror = () => { diz(`img cors ${t} FALHOU`); ok(); }; i.src = `${base}${t}.jpg`; });
  const t1 = performance.now();
  try { const x = await fetch(`${base}${t}.jpg?x=${Math.random()}`); const z = await x.blob(); diz(`fetch ${t} ${x.status} ${z.size} bytes ${Math.round(performance.now() - t1)} ms cache=${x.headers.get('cache-control')}`); } catch (e) { diz(`fetch ${t} FALHOU ${e.message}`); }
}
setTimeout(() => { performance.getEntriesByType('resource').filter((e) => /eox/.test(e.name)).forEach((e) => diz(`${e.name.slice(-30)} ${Math.round(e.startTime)}+${Math.round(e.duration)}`)); diz('fim'); }, 6000);
