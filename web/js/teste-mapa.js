// Página TEMPORÁRIA (dados fictícios) para conferir no ar os servidores do mapa e os logos. Será apagada.
import { logoCia, ligarLogos } from './logos.js?v=1.0.0';

const log = (m) => { document.getElementById('log').textContent += `${m}\n`; };
ligarLogos();
const cias = ['LA', 'G3', 'AD', 'CM', 'AA', 'TP', 'AZ', 'DM', 'AR', 'H2', 'O6', 'ZZ'];
document.getElementById('logos').innerHTML = cias.map((c) => logoCia(c)).join('');

async function conferir(nome, url, tipo = 'bin') {
  try {
    const r = await fetch(url);
    const corpo = tipo === 'json' ? await r.json() : await r.arrayBuffer();
    log(`${r.ok ? 'OK ' : 'ERRO'} ${nome}: ${r.status} · ${tipo === 'json' ? `${JSON.stringify(corpo).length} chars` : `${corpo.byteLength} bytes`} · ${r.headers.get('content-type') || ''}`);
    return { r, corpo };
  } catch (e) { log(`FALHOU ${nome}: ${e.message} (bloqueio de CORS/CSP ou rede)`); return null; }
}
const OFM = 'https://tiles.openfreemap.org', EOX = 'https://tiles.maps.eox.at/wmts/1.0.0';
const tj = await conferir('OpenFreeMap TileJSON', `${OFM}/planet`, 'json');
if (tj) await conferir('OpenFreeMap tile z2', tj.corpo.tiles[0].replace('{z}', '2').replace('{x}', '1').replace('{y}', '2'));
await conferir('OpenFreeMap fonte', `${OFM}/fonts/Noto%20Sans%20Bold/0-255.pbf`);
await conferir('OpenFreeMap estilo dark', `${OFM}/styles/dark`, 'json');
await conferir('OpenFreeMap estilo liberty', `${OFM}/styles/liberty`, 'json');
const s2 = await conferir('EOX Sentinel-2 2024', `${EOX}/s2cloudless-2024_3857/default/g/3/4/2.jpg`);
const bm = await conferir('EOX Black Marble', `${EOX}/blackmarble_3857/default/g/3/4/2.jpg`);
const s2z = await conferir('EOX Sentinel-2 zoom 13', `${EOX}/s2cloudless-2024_3857/default/g/13/4746/2900.jpg`);
for (const [x, n] of [[s2, 's2'], [bm, 'bm'], [s2z, 'zoom']]) {
  if (!x) continue;
  const img = new Image(); img.className = 't-img'; img.alt = n;
  img.src = URL.createObjectURL(new Blob([x.corpo], { type: 'image/jpeg' }));
  document.getElementById('mapa').append(img);
}
setTimeout(() => log(`logos: ${[...document.querySelectorAll('.cia')].map((x) => `${x.dataset.cia || '?'}:${x.classList.contains('tem-logo') ? (x.querySelector('img') || {}).dataset?.fonte : 'selo'}`).join(' ')}`), 3000);
