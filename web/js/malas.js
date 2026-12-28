// Mala na conexão: vai direto ou precisa pegar e despachar de novo?
// Fontes, conferidas em 28/12/2026: guia de conexões da LATAM por país (latamairlines.com › Connections and
// Terminals), CBP e TSA (EUA, inclusive as rotas com dispensa), CBSA e Air Canada, Comissão Europeia, RIOgaleão (Receita),
// ANA (Japão e Turquia) e Turkish Airlines. Vale para uma reserva só; a etiqueta e o check-in mandam.
// A função regraMala_ é IGUAL em api/Malas.gs e web/js/malas.js (um teste compara as duas): mude nas duas.

function regraMala_(c) {
  // c: { troca, outra, mesma, orig, de, em, pais, para, dest, cia, cia1 } — aeroportos (orig, em, dest), países (de, pais, para).
  var tem = function (lista, x) { return (' ' + lista + ' ').indexOf(' ' + x + ' ') >= 0; };
  var chega = c.de !== c.pais, sai = c.para !== c.pais;
  var r = function (nivel, txt, onde) { return { nivel: nivel, txt: txt, onde: onde || '' }; };
  if (c.troca) return r('retira', 'Pegue a mala em ' + c.troca + ' e leve com você até ' + c.em + '; lá, despache de novo.');
  if (c.outra) return r('retira', 'Pegue a mala em ' + c.em + ' e despache de novo: são reservas diferentes. Se no check-in etiquetarem até ' + c.dest + ', ela vai direto.');
  // Balcão de quem leva o próximo voo.
  var onde = '';
  if (chega && !sai) {
    onde = c.em === 'GRU' && c.cia === 'LA' ? 'O balcão de conexões fica na saída do Duty Free; o voo sai do Terminal 2.'
      : c.em === 'GRU' && c.cia === 'G3' ? 'O balcão de conexões da GOL fica em frente à saída do desembarque internacional.'
      : c.em === 'BSB' && c.cia === 'LA' ? 'O balcão de conexões fica na saída das esteiras.'
      : c.em === 'SCL' && c.cia === 'LA' ? 'O balcão de conexões fica depois do SAG e da alfândega; o voo sai do Terminal 1.'
      : c.em === 'LIM' && c.cia === 'LA' ? 'Siga as placas de conexão até os balcões da LATAM.'
      : c.em === 'JFK' && c.cia1 === 'LA' && c.cia === 'DL' ? 'Entregue no balcão R1 da Delta, na saída das esteiras.' : '';
  }
  var pegue = 'Pegue a mala em ' + c.em + ', passe pela alfândega e despache de novo, mesmo que a etiqueta diga ' + c.dest + '.';
  var direto = r('direto', 'A mala vai direto: não precisa pegar em ' + c.em + (c.mesma ? '.' : ', se os voos forem da mesma reserva.'));
  if (!chega) return direto; // de voo nacional para qualquer lugar
  // Onde toda conexão retira, mesmo de um país para outro.
  if (tem('AUA CUR CUN', c.em)) return r('retira', pegue, onde);
  if (c.pais === 'US') {
    if (c.de === 'CA') return direto; // a alfândega americana é feita ainda no Canadá
    if (tem('LHR-ATL LHR-DFW ICN-ATL ICN-DTW ICN-MSP ICN-SEA ICN-LAX HND-ATL SYD-LAX SYD-SFO DOH-JFK', c.orig + '-' + c.em)
      || tem('IE BM BS AW AE', c.de)) return r('confere', 'Pergunte no check-in: nos EUA quase sempre se pega a mala no primeiro aeroporto, mas nesta rota pode haver dispensa.');
    return r('retira', pegue, onde);
  }
  if (sai) return direto; // de um país para outro, sem entrar neste
  if (tem('BR AR CL PE EC BO AU NZ ZA JP', c.pais)) return r('retira', pegue, onde);
  if (tem('CO DO GB IE AT BE BG HR CZ DK EE FI FR DE GR HU IT LV LT LU MT NL PL PT RO SK SI ES SE IS NO CH LI', c.pais)) return direto;
  if (c.pais === 'TR') return r('confere', 'Em geral a mala vai direto. Só é preciso pegar em ' + c.em + ' se o aeroporto de destino for pequeno e não tiver alfândega: confirme no check-in.');
  if (c.pais === 'CA') return r('confere', 'Depende da companhia e do país de onde você vem: pergunte no check-in se precisa pegar a mala em ' + c.em + '.');
  if (c.em === 'MEX') return r('confere', 'A LATAM diz que a mala vai direto; em outras companhias costuma ser preciso pegar em MEX. Confirme no check-in.');
  return r('confere', 'O mais comum é pegar a mala em ' + c.em + ', o primeiro aeroporto do país, e despachar de novo. Confirme no check-in.');
}

/** Regra para o trecho `a` seguido do `b` (já enriquecidos), ou null se não é conexão. */
export function malaEntre(a, b) {
  if (!a || !b || !a.o || !a.d || !b.o || !b.d || !a.arrUtc || !b.depUtc) return null;
  const espera = b.depUtc - a.arrUtc;
  if (b.destino === a.origem) return null; // bate e volta, não é conexão
  if (a.d.pais !== b.o.pais || espera < 0 || espera > 24 * 3600e3) return null;
  return regraMala_({ troca: a.destino !== b.origem ? a.destino : '', outra: !!(a.reserva && b.reserva && a.reserva !== b.reserva), mesma: !!(a.reserva && a.reserva === b.reserva),
    orig: a.origem, de: a.o.pais, em: b.origem, pais: b.o.pais, para: b.d.pais, dest: b.destino, cia: b.cia, cia1: a.cia });
}
