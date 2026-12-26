// Ficha de um avião qualquer tocado no mapa: companhia, de onde vem, para onde vai, modelo,
// matrícula, altitude, velocidade e quanto falta. A rota vem de bases abertas pelo número do voo;
// como às vezes estão velhas, só aparece se combinar com onde o avião está e para onde aponta.

import { aero, distKm, rumo, nomeCia, nomeAeronave, CIAS } from './dados.js?v=1.15.2';
import { esc } from './ui.js?v=1.15.2';

const difAngulo = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

/**
 * O trecho em que o avião está: { o, d, falta (km) } ou null se nenhuma rota combina.
 * rotas: listas de aeroportos em ordem; com escala, cada par é um trecho.
 */
export function trechoDoAviao(rotas, p) {
  for (const r of rotas || []) {
    const ok = r.slice(1).map((d, i) => ({ o: aero(r[i]), d: aero(d) })).filter((t) => t.o && t.d && t.o.iata !== t.d.iata).map((t) => {
      const deO = distKm(t.o, p), falta = distKm(p, t.d), direto = distKm(t.o, t.d);
      // Medido em voos reais (dez/2026): rota certa desvia até 2% e aponta a menos de 30° do destino; a errada, 20% e 58°.
      // Perto do aeroporto o avião faz curvas, e no chão aponta para qualquer lado: a direção não conta.
      const manobra = !p.alt || Math.min(deO, falta) < 80;
      return { ...t, falta, desvio: deO + falta - direto, ok: deO + falta <= direto * 1.08 + 60 && (manobra || difAngulo(p.dir, rumo(p, t.d)) < 40) };
    }).filter((t) => t.ok).sort((a, b) => a.desvio - b.desvio);
    if (ok.length) return ok[0];
  }
  return null;
}

/** "uns 25 min", "umas 2h10". Conta com a velocidade de cruzeiro (na subida ele ainda está devagar) e a chegada. */
export function tempoQueFalta(km, vel) {
  const v = Math.max(Number(vel) || 0, km > 300 ? 780 : 450);
  const min = Math.max(5, Math.round(((km / v) * 60 + 8) / 5) * 5);
  return min < 60 ? `uns ${min} min` : `${min < 120 ? 'cerca de ' : 'umas '}${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}`;
}

/** HTML do balão. v: { voo, modelo, reg, alt, vel, sobe }; trecho: de trechoDoAviao. */
export function fichaAviao(v, trecho, { buscando = false } = {}) {
  const cia = /^([A-Z0-9]{2}) \d/.exec(v.voo || ''), sub = Number(v.sobe);
  const linhas = [`<b>${esc(v.voo || 'Avião')}</b>${cia && CIAS[cia[1]] ? ` · ${esc(nomeCia(cia[1]))}` : ''}`];
  if (trecho) linhas.push(`<strong class="ficha-rota">${esc(trecho.o.cidade)} (${esc(trecho.o.iata)}) → ${esc(trecho.d.cidade)} (${esc(trecho.d.iata)})</strong>`);
  else if (buscando) linhas.push('<span>Buscando origem e destino…</span>');
  else if (cia) linhas.push('<span>Origem e destino não encontrados</span>');
  const aviao = [nomeAeronave(v.modelo), v.reg && v.reg.replace('-', '') !== v.voo ? v.reg : ''].filter(Boolean).join(' · ');
  if (aviao) linhas.push(`<span>${esc(aviao)}</span>`);
  linhas.push(`<span>${v.alt ? `${Number(v.alt).toLocaleString('pt-BR')} m${sub > 0 ? ', subindo' : sub < 0 ? ', descendo' : ''} · ${Number(v.vel)} km/h` : Number(v.vel) > 5 ? `No chão · ${Number(v.vel)} km/h` : 'Parado no chão'}</span>`);
  if (trecho && v.alt && trecho.falta > 15) linhas.push(`<span>Faltam ${Math.round(trecho.falta).toLocaleString('pt-BR')} km, ${tempoQueFalta(trecho.falta, v.vel)}</span>`);
  return linhas.join('<br>');
}

const LADOS = ['o norte', 'o nordeste', 'o leste', 'o sudeste', 'o sul', 'o sudoeste', 'o oeste', 'o noroeste'];
/** Resumo de quem está no ar em volta de um ponto. avioes: [{ voo, lat, lon, alt }]; eu: { lat, lon }. */
export function pertoDeMim(avioes, eu, raio = 80) {
  const xs = avioes.filter((a) => a.alt > 0).map((a) => ({ ...a, km: distKm(eu, a) })).filter((a) => a.km <= raio).sort((a, b) => a.km - b.km);
  if (!xs.length) return `Nenhum avião no ar a até ${raio} km de você agora.`;
  const p = xs[0], onde = p.km < 2 ? 'bem em cima de você' : `a ${Math.round(p.km)} km, para ${LADOS[Math.round(rumo(eu, p) / 45) % 8]}`;
  return `${xs.length === 1 ? '1 avião' : `${xs.length} aviões`} no ar a até ${raio} km de você. ${xs.length === 1 ? 'É o' : 'O mais perto é o'} ${p.voo || 'sem número'}, ${onde}.`;
}
