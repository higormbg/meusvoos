// Logos das companhias aéreas, baixados no aparelho de serviços públicos de imagens pelo código
// IATA (LA, G3, AD…). Nenhum logo fica no repositório. Se uma fonte falhar, o app tenta a próxima;
// se nenhuma tiver o logo, fica o selo com as letras, na cor da companhia. O serviço só fica
// sabendo o código da companhia (não o voo, a data nem quem viaja).

export const FONTES_LOGO = [
  (c) => `https://www.gstatic.com/flights/airline_logos/70px/${c}.png`,
  (c) => `https://images.kiwi.com/airlines/64/${c}.png`,
  (c) => `https://pics.avs.io/al_square/64/64/${c}.png`,
];
const CHAVE = 'mv_logos';
const REPETIR_FALHA_MS = 7 * 86400e3; // companhia sem logo: tenta de novo depois de 7 dias

let memo = null; // { LA: 0 } = fonte que funcionou; { XX: [-1, quando] } = nenhuma funcionou

function lerMemo() {
  if (memo) return memo;
  try { memo = JSON.parse(localStorage.getItem(CHAVE) || '{}') || {}; } catch { memo = {}; }
  return memo;
}
function gravar() { try { localStorage.setItem(CHAVE, JSON.stringify(memo)); } catch { /* sem armazenamento */ } }

const codigoValido = (c) => /^[A-Z0-9]{2}$/.test(c);

/** Qual fonte usar primeiro para a companhia (-1 = nenhuma; mostra só o selo). */
export function fonteInicial(cia, agora = Date.now(), m = lerMemo()) {
  if (!codigoValido(cia)) return -1;
  const x = m[cia];
  if (Array.isArray(x)) return agora - Number(x[1] || 0) > REPETIR_FALHA_MS ? 0 : -1;
  return Number.isInteger(x) && x >= 0 && x < FONTES_LOGO.length ? x : 0;
}

/** Selo da companhia com o logo por cima (quando carrega). `tam`: '' (36 px) ou 'peq' (22 px). */
export function logoCia(cia, tam = '') {
  const c = String(cia || '').trim().toUpperCase();
  const txt = c || '✈';
  const f = fonteInicial(c);
  const img = f >= 0 ? `<img class="cia-logo" src="${FONTES_LOGO[f](c)}" data-fonte="${f}" alt="" decoding="async" loading="lazy" referrerpolicy="no-referrer">` : '';
  return `<span class="cia${tam ? ` cia-${tam}` : ''}" ${codigoValido(c) ? `data-cia="${c}"` : ''} aria-hidden="true"><span class="cia-txt">${txt.replace(/[<>&"]/g, '')}</span>${img}</span>`;
}

function aoFalhar(e) {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.classList.contains('cia-logo')) return;
  const caixa = img.closest('.cia');
  const c = caixa && caixa.dataset.cia;
  if (!c) { img.remove(); return; }
  const prox = Number(img.dataset.fonte) + 1;
  if (prox < FONTES_LOGO.length) { img.dataset.fonte = String(prox); img.src = FONTES_LOGO[prox](c); return; }
  img.remove();
  lerMemo()[c] = [-1, Date.now()];
  gravar();
}

function aoCarregar(e) {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.classList.contains('cia-logo')) return;
  // Alguns serviços respondem com uma imagem vazia de 1×1 quando não têm o logo.
  if (img.naturalWidth < 8) { aoFalhar(e); return; }
  const caixa = img.closest('.cia');
  if (caixa) caixa.classList.add('tem-logo');
  const c = caixa && caixa.dataset.cia, f = Number(img.dataset.fonte);
  const m = lerMemo();
  if (c && m[c] !== f) { m[c] = f; gravar(); }
}

/** Liga uma vez: os eventos de imagem não sobem pela página, então escuta na captura. */
export function ligarLogos() {
  document.addEventListener('error', aoFalhar, true);
  document.addEventListener('load', aoCarregar, true);
}
