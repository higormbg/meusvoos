// Utilitários de interface: escape, ícones, avisos rápidos e formatação.

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ICONS = {
  plane: '<path d="M10.5 3.5 12 2l1.5 1.5v6l8 4.5v2l-8-2.5v5l2.5 2V22L12 21l-4 1v-1.5l2.5-2v-5l-8 2.5v-2l8-4.5z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  close: '<path d="M18 6L6 18M6 6l12 12"/>',
  local: '<path d="M3 11 21.500 2.500 13 21l-2-8z"/>',
  focus: '<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/><circle cx="12" cy="12" r="2.5"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  ticket: '<path d="M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 1 0-4V4H3z"/><path d="M14 4v12" stroke-dasharray="2 2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  bag: '<rect x="5" y="7" width="14" height="13" rx="2"/><path d="M9 7V4h6v3M9 11v5M15 11v5"/>',
  spark: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
  share: '<path d="M12 15V3M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 20a6.5 6.5 0 0 0-3-5.5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  out: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11"/>',
};

export function icon(name, cls = 'ico') {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

let toastTimer = null;
export function toast(msg) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-on'), 3200);
}

export const pad2 = (n) => String(n).padStart(2, '0');

/** Data de hoje no fuso do aparelho, AAAA-MM-DD. */
export function hojeIso() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** "12 jun 2027" a partir de AAAA-MM-DD (sem passar por UTC). */
/** "5 meses e 18 dias" de hoje até a data; "1 ano e 2 meses" se for longe. A menos de 60 dias, vazio: aí os dias bastam. */
export function mesesAte(iso, hoje = hojeIso()) {
  const [y, m, d] = hoje.split('-').map(Number), alvo = Date.parse(`${iso}T00:00:00Z`);
  if (!(alvo - Date.parse(`${hoje}T00:00:00Z`) >= 60 * 864e5)) return '';
  // Mesmo dia, n meses depois (31 de janeiro + 1 mês = último dia de fevereiro).
  const mais = (n) => Date.UTC(y, m - 1 + n, Math.min(d, new Date(Date.UTC(y, m + n, 0)).getUTCDate()));
  let n = 1;
  while (mais(n + 1) <= alvo) n += 1;
  const q = (k, um, varios) => (k ? `${k} ${k === 1 ? um : varios}` : '');
  const partes = n >= 12 ? [q(Math.floor(n / 12), 'ano', 'anos'), q(n % 12, 'mês', 'meses')] : [q(n, 'mês', 'meses'), q(Math.round((alvo - mais(n)) / 864e5), 'dia', 'dias')];
  return partes.filter(Boolean).join(' e ');
}

export function dataCurta(iso, comAno = true) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y) return '';
  return `${d} ${MESES[m - 1]}${comAno ? ` ${y}` : ''}`;
}

export function diaSemana(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  return y ? SEMANA[new Date(y, m - 1, d).getDay()] : '';
}

/** 95 → "1h 35m" */
export function duracao(min, aprox = false) {
  if (!Number.isFinite(min) || min <= 0) return '';
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return `${aprox ? '~' : ''}${h ? `${h}h ` : ''}${pad2(m)}m`.replace(/^(~?)0(\d)m$/, '$1$2m');
}

export const num = (n, dec = 0) => Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: dec, minimumFractionDigits: dec });
