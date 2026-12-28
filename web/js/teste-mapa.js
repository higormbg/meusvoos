// Página de teste do globo (temporária, sem dados de ninguém).
import { criarGlobo } from './globo.js?v=1.17.6';
const r = document.getElementById('r'), c = document.getElementById('c');
c.style.width = '390px'; c.style.height = '325px'; c.style.display = 'block';
const a = { iata: 'POA', lat: -29.995, lon: -51.167 }, b = { iata: 'GRU', lat: -23.432, lon: -46.468 };
criarGlobo(c, { rotas: [{ a, b, n: 1, destaque: true }], pontos: [a, b], foco: [a, b] });
const L = []; const diz = (t) => { L.push(t); r.textContent = L.join('\n'); };
let ok = 0, ruim = [], bytes = 0; const t0 = performance.now();
await Promise.all([9, 10, 11, 12, 13].flatMap((x) => [17, 18, 19].map(async (y) => {
  try { const q = await fetch(`https://tiles.maps.eox.at/wmts/1.0.0/bluemarble_3857/default/g/5/${y}/${x}.jpg`); if (!q.ok) throw new Error(q.status); bytes += (await q.blob()).size; ok += 1; } catch (e) { ruim.push(`${y}/${x} ${e.message}`); }
})));
diz(`dia: ${ok} ok, ${ruim.length} falhas ${ruim.join(', ')}`); diz(`${Math.round(bytes / 1024)} KB em ${Math.round(performance.now() - t0)} ms`); diz('fim');
