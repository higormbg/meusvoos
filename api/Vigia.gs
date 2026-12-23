/**
 * Vigia de horário e previsão da cota (roda no monitor, de hora em hora).
 *
 * O Aviationstack grátis não enxerga a data de um voo futuro, mas enxerga o mesmo número nos
 * últimos dias: o "horário de costume". A vigia consulta esse costume para os voos de 30 h a
 * 45 dias à frente (de 7 em 7 dias; na última semana, de 2 em 2) e avisa se o horário ou a rota
 * mudaram, ou se o número sumiu duas vezes seguidas. Antes de 45 dias não avisa: a malha muda
 * por temporada e o costume de hoje não vale para daqui a meses.
 *
 * Só gasta o que sobra: a cota do mês menos o já usado, menos a reserva dos voos que ainda
 * acontecem neste mês (estimativa de consultas por voo) e uma folga para consultas manuais.
 * Com o AeroDataBox ativo a vigia não roda: ele enxerga a data certa e o monitor já consulta.
 */

var VIGIA_DIAS_ = 45;
var FOLGA_COTA_ = 8;

/** Consultas que o monitor costuma gastar num voo (simulado com as regras atuais). */
function gastoEstimado_(v) {
  var dur = Number(v.duracao) || (chegadaMs_(v) - partidaMs_(v)) / 60000;
  return dur > 360 ? 18 : 14;
}

function mesIso_(ms) { return Utilities.formatDate(new Date(ms), TZ, 'yyyy-MM'); }

/** Consultas livres neste mês, depois da reserva dos voos do mês e da folga. */
function cotaLivre_(voos, agora) {
  var u = usoApi_();
  var mes = mesIso_(agora);
  var reserva = voos.filter(function (v) {
    return v.status !== 'cancelado' && v.status !== 'realizado' && chegadaMs_(v) > agora && mesIso_(partidaMs_(v)) === mes;
  }).reduce(function (s, v) { return s + gastoEstimado_(v); }, 0);
  return Math.floor((u.limite - u.unidades) / custo_() - reserva - FOLGA_COTA_);
}

function lerVigia_(v) { try { return JSON.parse(str_(v.api_vigia) || '{}'); } catch (e) { return {}; } }

function vigia_(voos, agora) {
  if (fornecedor_() !== 'aviationstack') return [];
  var livre = cotaLivre_(voos, agora);
  if (livre < 1) return [];
  var H = 3600e3;
  var candidatos = voos.filter(function (v) {
    var h = (partidaMs_(v) - agora) / H;
    if (v.status === 'cancelado' || v.status === 'realizado' || h <= 30 || h > VIGIA_DIAS_ * 24) return false;
    var x = lerVigia_(v);
    var intervalo = (h <= 7 * 24 ? 2 : 7) * 24 * H;
    return !x.q || agora - Date.parse(x.q) >= intervalo - H;
  }).sort(function (a, b) { return (Date.parse(lerVigia_(a).q) || 0) - (Date.parse(lerVigia_(b).q) || 0); });
  var avisos = [];
  candidatos.slice(0, Math.min(livre, 2)).forEach(function (v) {
    try { avisos = avisos.concat(vigiarUm_(v, true).avisos); } catch (e) { console.warn('Vigia ' + v.voo + ': ' + e.message); }
  });
  return avisos;
}

/**
 * Consulta o horário de costume de um voo (1 consulta) e grava. avisar: false só informa, sem aviso
 * nem mudança de status (consulta manual a mais de 45 dias, quando o costume de hoje ainda não vale).
 */
function vigiarUm_(v, avisar) {
  var x = lerVigia_(v);
  var r = consultarAvs_(v.voo, v.data, { modelo: true });
  var avisos = [], resumo;
  var f = r.encontrado ? escolherTrecho_(r.voos, v) : null;
  x.q = agoraIso_();
  if (!f) {
    resumo = 'não achei o ' + v.voo + ' operando nos últimos dias. Confira na companhia se o número mudou.';
    if (avisar) x.f = (Number(x.f) || 0) + 1;
    if (avisar && x.f === 2) avisos.push(aviso_(v, 'sumiu', 'não achei o ' + v.voo + ' operando nos últimos dias. A companhia pode ter mudado o número ou cancelado o voo; confira com ela.', 'vigia'));
  } else {
    x.f = 0;
    x.p = f.partida; x.c = f.chegada; x.v = f.modelo || f.data;
    var rota = f.origem !== v.origem || f.destino !== v.destino;
    var dp = minutos_(v.partida), fp = minutos_(f.partida);
    var mudou = dp !== null && fp !== null && Math.abs(dp - fp) >= 10;
    var assinatura = rota ? f.origem + '-' + f.destino : mudou ? f.partida : '';
    resumo = rota ? 'o ' + v.voo + ' está fazendo ' + f.origem + ' → ' + f.destino + ' (visto em ' + dataBr_(x.v) + '). Confira na companhia.'
      : mudou ? 'o ' + v.voo + ' tem saído às ' + f.partida + ' (visto em ' + dataBr_(x.v) + '); o seu está às ' + v.partida + '.' + (avisar ? ' Confira na companhia.' : ' Tão longe da viagem, pode ser só a temporada.')
        : 'o ' + v.voo + ' continua operando' + (f.partida ? ', saindo às ' + f.partida : '') + ' (visto em ' + dataBr_(x.v) + ').';
    if (avisar && assinatura && assinatura !== x.a) {
      x.a = assinatura;
      avisos.push(aviso_(v, 'horario', rota
        ? 'o número ' + v.voo + ' está fazendo ' + f.origem + ' → ' + f.destino + ' (visto em ' + dataBr_(x.v) + '). Confira com a companhia se o seu voo mudou.'
        : 'o horário de costume do ' + v.voo + ' mudou: tem saído às ' + f.partida + ' (visto em ' + dataBr_(x.v) + '); aqui está ' + v.partida + '. Confira com a companhia.', 'vigia'));
      if (v.status === 'programado') v.status = 'verificar';
    }
  }
  v.api_vigia = JSON.stringify(x);
  v.atualizado = agoraIso_();
  gravarVoo_(v);
  return { avisos: avisos, resumo: resumo };
}

/**
 * Previsão de consultas por mês (próximos 12 meses com voo e o mês atual): reserva do monitor
 * mais a vigia, que no máximo usa o que sobra.
 */
function previsaoCota_(voos, agora) {
  // Sempre em consultas do Aviationstack, que é o plano grátis permanente.
  var p = propsScript_();
  var u = { unidades: Number(p.getProperty(chaveUso_('aviationstack')) || 0), limite: Number(p.getProperty('LIMITE_aviationstack') || 95) };
  var meses = {};
  var mesAtual = mesIso_(agora);
  meses[mesAtual] = { mes: mesAtual, voos: 0, monitor: 0, usado: u.unidades };
  voos.forEach(function (v) {
    if (v.status === 'cancelado' || v.status === 'realizado' || chegadaMs_(v) < agora) return;
    var dep = partidaMs_(v);
    if (dep - agora > 365 * 864e5) return;
    var m = mesIso_(dep);
    if (!meses[m]) meses[m] = { mes: m, voos: 0, monitor: 0, usado: 0 };
    meses[m].voos += 1;
    meses[m].monitor += gastoEstimado_(v);
  });
  return Object.keys(meses).sort().map(function (k) {
    var x = meses[k];
    x.previsto = Math.min(u.limite, x.usado + x.monitor);
    x.limite = u.limite;
    return x;
  });
}
