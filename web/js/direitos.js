// O que pedir à companhia quando o voo atrasa ou é cancelado. Aparece na tela do voo só nessas horas.
//
// Brasil: Resolução ANAC 400/2016, texto com a Resolução 813/2026 (desde 26/10/2026 não há mais
//   a assistência de 1 hora). Arts. 21 (4 h ou cancelamento) e 27 (2 h comida, 4 h hotel).
// União Europeia: Regulamento 261/2004, para voo que sai da UE em qualquer companhia. A reforma
//   (Regulamento 2026/2202) vale a partir de 23/10/2027 e mantém as 3 h e os valores abaixo.
// Conferido em 25/12/2026.

const UE = new Set(['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK', 'IS', 'NO', 'CH']);
const DIA = 864e5;

const HORA = 3600e3;

/** Atraso conhecido na partida, em minutos: o real, ou o previsto pela API (hora local). */
export function atrasoSaida(v) {
  if (v.atrasoPartida !== null && v.atrasoPartida !== undefined) return v.atrasoPartida;
  const m = (t) => { const x = /(\d{1,2}):(\d{2})/.exec(String(t || '')); return x ? Number(x[1]) * 60 + Number(x[2]) : null; };
  const a = m(v.partida), b = m(v.api_partida);
  if (a === null || b === null) return 0;
  let d = b - a;
  if (d < -720) d += 1440; // passou da meia-noite
  return d;
}

/** { titulo, itens: [{ txt, vale }], fonte } ou null quando não há o que mostrar. vale = já tem direito agora:
 * comida e hotel pela espera que já passou; troca e reembolso assim que o atraso é conhecido. */
export function direitos(v, agora = Date.now()) {
  if (!v.o || !v.d || !v.depUtc) return null;
  const cancelado = v.status === 'cancelado';
  const saida = atrasoSaida(v), chegada = v.atrasoChegada ?? saida;
  if (!cancelado && (Math.max(saida, chegada) < 60 || v.depUtc - agora > 24 * HORA)) return null;
  if (agora - v.depUtc > (UE.has(v.o.pais) ? 30 : 7) * DIA) return null;
  const espera = Math.min(saida, (agora - v.depUtc) / 60000);
  const itens = [], passou = !cancelado && agora > (v.realDep || Infinity);
  const add = (txt, vale) => itens.push({ txt, vale });
  if (v.o.pais === 'BR') {
    if (!passou) {
      add('Mais de 2 horas de espera no aeroporto: comida, em refeição ou voucher.', !cancelado && espera > 120);
      add('Mais de 4 horas, se precisar passar a noite: hotel e transporte. Na sua cidade, só o transporte até em casa.', !cancelado && espera > 240);
    }
    add(`${cancelado ? 'Voo cancelado' : 'Atraso de mais de 4 horas'}: você escolhe entre outro voo sem custo, reembolso integral ou outro transporte.`, cancelado || saida > 240);
    if (UE.has(v.d.pais)) add('Companhia europeia chegando 3 horas ou mais depois: pode haver indenização de até € 600 pela regra da União Europeia.', false);
    return { itens, dica: 'A comida e o hotel valem qualquer que seja o motivo, até mau tempo.', fonte: ['ANAC, Resolução 400', 'https://pergamum.anac.gov.br/pergamum/vinculos/RA2016-0400.pdf'], reclamar: true };
  }
  if (UE.has(v.o.pais)) {
    const km = v.km || 0, dentro = UE.has(v.d.pais);
    const euros = km <= 1500 ? 250 : dentro || km <= 3500 ? 400 : 600;
    const horas = km <= 1500 ? 2 : dentro || km <= 3500 ? 3 : 4;
    if (!passou) add(`A partir de ${horas} horas de espera: comida e bebida; hotel e transporte se precisar passar a noite.`, !cancelado && espera >= horas * 60);
    add(cancelado ? 'Voo cancelado: outro voo ou reembolso integral, à sua escolha.' : 'Atraso de 5 horas ou mais: pode desistir da viagem e pedir reembolso.', cancelado || saida >= 300);
    add(`${cancelado ? 'Se avisaram com menos de 14 dias' : 'Chegando ao destino final com 3 horas ou mais de atraso'}: até € ${euros} por pessoa, salvo motivo fora do controle da companhia (como mau tempo).`, !cancelado && !!v.realArr && chegada >= 180);
    return { itens, dica: 'Vale para qualquer companhia, porque o voo sai da União Europeia.', fonte: ['União Europeia, direitos dos passageiros', 'https://europa.eu/youreurope/citizens/travel/passenger-rights/air/index_pt.htm'] };
  }
  return null;
}
