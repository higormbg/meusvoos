// Feriadões do ano, calculados aqui (sem depender de serviço nenhum): feriados nacionais por lei,
// Carnaval e Corpus Christi (ponto facultativo) e os de Porto Alegre e do Rio Grande do Sul.

const iso = (d) => d.toISOString().slice(0, 10);
const mais = (dia, n) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

/** Domingo de Páscoa (cálculo gregoriano). */
export function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${ano}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

export function feriados(ano) {
  const p = pascoa(ano);
  return [
    [`${ano}-01-01`, 'Ano-Novo'], [`${ano}-02-02`, 'Navegantes (POA)'], [mais(p, -47), 'Carnaval'], [mais(p, -2), 'Páscoa'], [`${ano}-04-21`, 'Tiradentes'],
    [`${ano}-05-01`, 'Dia do Trabalho'], [mais(p, 60), 'Corpus Christi'], [`${ano}-09-07`, 'Independência'], [`${ano}-09-20`, 'Farroupilha (RS)'], [`${ano}-10-12`, 'Aparecida'],
    [`${ano}-11-02`, 'Finados'], [`${ano}-11-15`, 'República'], [`${ano}-11-20`, 'Consciência Negra'], [`${ano}-12-25`, 'Natal'],
  ].sort();
}

/**
 * Próximos feriadões: { nome, ida (primeiro dia livre), volta (último), emenda (dia de folga a pedir) }.
 * Sexta ou segunda: 3 dias, sem emenda. Quinta ou terça: 4 dias, emendando. Quarta e fim de semana não contam.
 */
export function feriadoes(hoje, quantos = 6) {
  const ano = Number(hoje.slice(0, 4)), r = [];
  [...feriados(ano), ...feriados(ano + 1)].forEach(([dia, nome]) => {
    const s = new Date(`${dia}T12:00:00Z`).getUTCDay();
    const x = nome === 'Carnaval' ? { ida: mais(dia, -3), volta: dia, emenda: '' } // terça, com a segunda também livre
      : s === 5 ? { ida: dia, volta: mais(dia, 2), emenda: '' }
        : s === 1 ? { ida: mais(dia, -2), volta: dia, emenda: '' }
          : s === 4 ? { ida: dia, volta: mais(dia, 3), emenda: mais(dia, 1) }
            : s === 2 ? { ida: mais(dia, -3), volta: dia, emenda: mais(dia, -1) } : null;
    if (x && x.ida > mais(hoje, 1)) r.push({ nome, ...x });
  });
  return r.slice(0, quantos);
}
