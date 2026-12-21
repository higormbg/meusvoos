// Aviões em que você voou: família, fabricante, país da matrícula e uma silhueta desenhada aqui
// mesmo (ilustração genérica e original, em SVG, sem imagens de terceiros).

const LARGO = new Set(['B77W', 'B772', 'B773', 'B77L', 'B788', 'B789', 'B78X', 'A332', 'A333', 'A339', 'A359', 'A35K', 'B763', 'B764', 'B744', 'B748', 'A388', 'A346']);
const TURBOELICE = new Set(['AT72', 'AT75', 'AT76', 'AT45', 'AT46', 'DH8D', 'C208']);
const REGIONAL = /^(E1[79]\d|E2\d\d|E75[LS]|CRJ\d|BCS[13]|E145)$/;

/** 'largo' (dois corredores), 'regional', 'turboelice' ou 'estreito'. */
export function familia(codigo) {
  const c = String(codigo || '').toUpperCase();
  if (LARGO.has(c)) return 'largo';
  if (TURBOELICE.has(c)) return 'turboelice';
  if (REGIONAL.test(c)) return 'regional';
  return 'estreito';
}

/** Comprimento relativo (A320 = 1), para as silhuetas ficarem proporcionais. */
export function comprimento(codigo) {
  const c = String(codigo || '').toUpperCase();
  const tab = { A319: 0.89, A320: 1, A20N: 1, A321: 1.18, A21N: 1.18, B737: 0.88, B738: 1.06, B38M: 1.06, B39M: 1.13, B739: 1.13, BCS3: 0.98,
    E190: 0.96, E195: 1.0, E290: 0.97, E295: 1.08, AT72: 0.73, AT76: 0.73, AT45: 0.6,
    B788: 1.52, B789: 1.66, B78X: 1.82, B772: 1.69, B77W: 1.97, B773: 1.97, A332: 1.57, A333: 1.69, A339: 1.69, A359: 1.78, A35K: 1.97, B763: 1.4, B744: 1.89, A388: 1.94 };
  return tab[c] || (familia(c) === 'largo' ? 1.7 : 1);
}

export function fabricante(codigo) {
  const c = String(codigo || '').toUpperCase();
  if (/^A\d/.test(c) || c === 'BCS3' || c === 'BCS1') return 'Airbus';
  if (/^B\d/.test(c)) return 'Boeing';
  if (/^E\d/.test(c)) return 'Embraer';
  if (/^AT/.test(c)) return 'ATR';
  if (/^CRJ/.test(c)) return 'Bombardier';
  if (/^DH/.test(c)) return 'De Havilland';
  return 'Outro';
}

// Prefixo da matrícula → país (os mais comuns por aqui).
const PREFIXOS = [
  [/^P[PRSTU]-/, 'BR'], [/^N\d/, 'US'], [/^CC-/, 'CL'], [/^HP-/, 'PA'], [/^HI\d/, 'DO'], [/^LV-/, 'AR'], [/^CX-/, 'UY'], [/^ZP-/, 'PY'],
  [/^HK-/, 'CO'], [/^OB-/, 'PE'], [/^HC-/, 'EC'], [/^CP-/, 'BO'], [/^YV/, 'VE'], [/^X[ABC]-/, 'MX'], [/^C-/, 'CA'], [/^EC-/, 'ES'],
  [/^CS-/, 'PT'], [/^I-/, 'IT'], [/^F-/, 'FR'], [/^G-/, 'GB'], [/^D-/, 'DE'], [/^PH-/, 'NL'], [/^EI-/, 'IE'], [/^HB-/, 'CH'],
  [/^OE-/, 'AT'], [/^A6-/, 'AE'], [/^A7-/, 'QA'], [/^TC-/, 'TR'], [/^ET-/, 'ET'], [/^VH-/, 'AU'], [/^JA/, 'JP'], [/^9V-/, 'SG'],
];
export const paisMatricula = (m) => { const x = PREFIXOS.find(([re]) => re.test(String(m || '').toUpperCase())); return x ? x[1] : ''; };

/**
 * Silhueta lateral genérica (nariz à esquerda), em SVG. `codigo` escolhe a família e o tamanho;
 * `escala` encolhe o desenho dentro da mesma largura (para comparar tamanhos numa lista).
 */
// Altura da fuselagem / comprimento (proporção real aproximada de cada modelo).
const PROPORCAO = { A319: 0.117, A320: 0.105, A20N: 0.105, A321: 0.089, A21N: 0.089, B737: 0.112, B738: 0.095, B38M: 0.095, B39M: 0.089, BCS3: 0.094,
  E190: 0.083, E195: 0.078, E290: 0.083, E295: 0.072, AT72: 0.104, AT76: 0.104, AT45: 0.123,
  B772: 0.097, B77W: 0.084, B773: 0.084, B788: 0.103, B789: 0.094, B78X: 0.087, A332: 0.096, A333: 0.089, A339: 0.089, A359: 0.089, A35K: 0.081 };
const VB_H = 150;

export function silhueta(codigo, { escala = 1, classe = '', cheio = false } = {}) {
  const fam = familia(codigo);
  const W = 420;
  const Lmax = 400;
  // cheio: ocupa a largura toda (destaque); senão, em escala com o maior avião (777-300ER).
  const L = cheio ? Lmax : Math.max(120, Math.min(Lmax, Lmax * Math.min(1, comprimento(codigo) / 1.97) * escala));
  const H = L * (PROPORCAO[String(codigo || '').toUpperCase()] || (fam === 'largo' ? 0.09 : fam === 'regional' ? 0.08 : 0.1));
  const cy = VB_H - H * 1.05 - 8; // todos "pousados" na mesma linha de baixo
  const x0 = 10, xe = x0 + L, top = cy - H / 2, bot = cy + H / 2, xt = x0 + L * 0.79;
  const f = (n) => n.toFixed(1);
  const id = `g${Math.random().toString(36).slice(2, 8)}`;
  // Fuselagem: nariz arredondado, linha reta e cone de cauda subindo.
  const corpo = `M${f(x0)} ${f(cy + H * 0.12)} C${f(x0)} ${f(cy - H * 0.38)} ${f(x0 + H * 0.55)} ${f(top)} ${f(x0 + H * 1.9)} ${f(top)}`
    + ` L${f(xe - L * 0.03)} ${f(top)} L${f(xe)} ${f(top + H * 0.22)} L${f(xe)} ${f(top + H * 0.42)} L${f(xt)} ${f(bot)}`
    + ` L${f(x0 + H * 1.3)} ${f(bot)} C${f(x0 + H * 0.45)} ${f(bot)} ${f(x0)} ${f(cy + H * 0.42)} ${f(x0)} ${f(cy + H * 0.12)} Z`;
  const alturaDeriva = H * (fam === 'largo' ? 1.75 : fam === 'turboelice' ? 2.1 : 1.95);
  const deriva = `M${f(xe - L * 0.17)} ${f(top + 1)} L${f(xe - L * 0.065)} ${f(top - alturaDeriva)} L${f(xe - L * 0.015)} ${f(top - alturaDeriva)} L${f(xe - L * 0.004)} ${f(top + H * 0.2)} Z`;
  const estab = `M${f(xe - L * 0.13)} ${f(cy + H * 0.05)} L${f(xe - L * 0.03)} ${f(cy - H * 0.14)} L${f(xe - L * 0.012)} ${f(cy - H * 0.14)} L${f(xe - L * 0.06)} ${f(cy + H * 0.14)} Z`;
  let asa, motor = '';
  if (fam === 'turboelice') {
    // Asa alta, motor com hélice na asa.
    asa = `M${f(x0 + L * 0.4)} ${f(top + 2)} L${f(x0 + L * 0.55)} ${f(top + 2)} L${f(x0 + L * 0.6)} ${f(top - H * 0.25)} L${f(x0 + L * 0.47)} ${f(top - H * 0.25)} Z`;
    const mx = x0 + L * 0.42;
    motor = `<rect x="${f(mx)}" y="${f(top - H * 0.1)}" width="${f(L * 0.12)}" height="${f(H * 0.42)}" rx="${f(H * 0.2)}" fill="url(#${id}m)" stroke="rgba(20,30,45,.35)" stroke-width=".6"/>`
      + `<ellipse cx="${f(mx - 1)}" cy="${f(top + H * 0.11)}" rx="1.6" ry="${f(H * 0.9)}" fill="rgba(60,70,85,.45)"/>`;
  } else {
    asa = `M${f(x0 + L * 0.355)} ${f(cy + H * 0.28)} L${f(x0 + L * 0.5)} ${f(cy + H * 0.32)} L${f(x0 + L * 0.68)} ${f(cy - H * 0.3)} L${f(x0 + L * 0.64)} ${f(cy - H * 0.3)} Z`;
    const ew = L * (fam === 'largo' ? 0.13 : fam === 'regional' ? 0.12 : 0.11), eh = H * (fam === 'largo' ? 0.78 : 0.62);
    const ex = x0 + L * 0.33, ey = bot - H * 0.05;
    motor = `<path d="M${f(ex + eh * 0.25)} ${f(ey)} L${f(ex + ew)} ${f(ey + eh * 0.12)} L${f(ex + ew)} ${f(ey + eh * 0.88)} L${f(ex + eh * 0.25)} ${f(ey + eh)} C${f(ex - 2)} ${f(ey + eh)} ${f(ex - 2)} ${f(ey)} ${f(ex + eh * 0.25)} ${f(ey)} Z" fill="url(#${id}m)" stroke="rgba(20,30,45,.35)" stroke-width=".6"/>`
      + `<ellipse cx="${f(ex + eh * 0.2)}" cy="${f(ey + eh / 2)}" rx="${f(eh * 0.13)}" ry="${f(eh * 0.42)}" fill="#3a4352"/>`
      + `<path d="M${f(ex + ew * 0.55)} ${f(ey + eh * 0.08)} L${f(x0 + L * 0.44)} ${f(bot - H * 0.02)}" stroke="rgba(20,30,45,.35)" stroke-width="1.2"/>`;
  }
  // Janelas e portas.
  const jy = cy - H * 0.17, jh = Math.max(1.6, H * 0.12), jw = Math.max(1.4, L * 0.0055);
  let janelas = '';
  for (let x = x0 + H * 2.4; x < xe - L * 0.22; x += L * (fam === 'largo' ? 0.0115 : 0.0135)) janelas += `<rect x="${f(x)}" y="${f(jy)}" width="${f(jw)}" height="${f(jh)}" rx="${f(jw / 2)}" fill="#2b3442"/>`;
  const porta = (x) => `<rect x="${f(x)}" y="${f(top + H * 0.12)}" width="${f(H * 0.28)}" height="${f(H * 0.6)}" rx="1.5" fill="none" stroke="rgba(20,30,45,.4)" stroke-width=".7"/>`;
  const cabine = `<path d="M${f(x0 + H * 0.75)} ${f(cy - H * 0.2)} L${f(x0 + H * 1.25)} ${f(cy - H * 0.28)} L${f(x0 + H * 1.5)} ${f(cy - H * 0.2)} Z" fill="#2b3442"/>`;
  return `<svg class="silhueta ${classe}" viewBox="0 0 ${W} ${VB_H}" role="img" aria-label="Ilustração de avião" preserveAspectRatio="xMinYMid meet">
    <defs>
      <linearGradient id="${id}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#f1f3f7"/><stop offset="1" stop-color="#c9d0db"/></linearGradient>
      <linearGradient id="${id}m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f6f9"/><stop offset="1" stop-color="#aab3c0"/></linearGradient>
    </defs>
    <path d="${estab}" fill="#c9d0db" stroke="rgba(20,30,45,.3)" stroke-width=".6"/>
    <path d="${deriva}" fill="url(#${id}f)" stroke="rgba(20,30,45,.3)" stroke-width=".7"/>
    <path d="${corpo}" fill="url(#${id}f)" stroke="rgba(20,30,45,.35)" stroke-width=".8"/>
    ${janelas}${cabine}${porta(x0 + H * 1.75)}${porta(x0 + L * 0.39)}${porta(xe - L * 0.25)}
    <path d="${asa}" fill="#596273" stroke="rgba(20,30,45,.4)" stroke-width=".6"/>
    ${motor}
  </svg>`;
}

/** Estatísticas dos aviões dos voos feitos (enriquecidos). */
export function statsAeronaves(voos) {
  const com = voos.filter((v) => v.conta && v.aeronave);
  const porModelo = new Map();
  com.forEach((v) => {
    const c = String(v.aeronave).toUpperCase();
    const x = porModelo.get(c) || { codigo: c, n: 0, min: 0, km: 0, aprox: false };
    x.n += 1; x.min += v.dur || 0; x.km += v.km || 0; x.aprox = x.aprox || v.durAprox;
    porModelo.set(c, x);
  });
  const modelos = [...porModelo.values()].sort((a, b) => b.n - a.n || b.min - a.min);
  const fab = new Map();
  com.forEach((v) => { const f = fabricante(v.aeronave); fab.set(f, (fab.get(f) || 0) + 1); });
  const fams = { largo: 0, estreito: 0, regional: 0, turboelice: 0 };
  com.forEach((v) => { fams[familia(v.aeronave)] += 1; });
  const porMatricula = new Map();
  voos.filter((v) => v.conta && v.matricula).forEach((v) => {
    const m = String(v.matricula).toUpperCase();
    const x = porMatricula.get(m) || { matricula: m, n: 0, voos: [] };
    x.n += 1; x.voos.push(v);
    porMatricula.set(m, x);
  });
  const repetidos = [...porMatricula.values()].filter((x) => x.n > 1).sort((a, b) => b.n - a.n);
  return {
    total: com.length, semModelo: voos.filter((v) => v.conta && !v.aeronave).length,
    modelos, fabricantes: [...fab.entries()].sort((a, b) => b[1] - a[1]), familias: fams,
    matriculas: porMatricula.size, repetidos,
  };
}
