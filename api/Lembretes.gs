/**
 * Lembretes (rodam dentro do monitor, de hora em hora): check-in aberto e hora de ir para o aeroporto.
 * Um lembrete por viagem encadeada: o trecho de conexão não ganha lembrete próprio, entra no
 * texto do primeiro. Cada lembrete sai uma vez (marca nas propriedades do script).
 *
 * Abertura do check-in online (sites das companhias, dez/2026): LATAM e GOL 48 h antes,
 * Azul 72 h; voos de/para os EUA na GOL e na Azul, 24 h. Outras companhias: 24 h.
 * Saída: 3 h antes em voo nacional, 4 h em internacional (propriedades SAIDA_NACIONAL e
 * SAIDA_INTERNACIONAL mudam). Desligar tudo: propriedade LEMBRETES = 0.
 */

var CHECKIN_HORAS_ = { LA: 48, JJ: 48, G3: 48, AD: 72 };
var NOMES_CIA_ = { LA: 'LATAM', JJ: 'LATAM', G3: 'GOL', AD: 'Azul', TP: 'TAP', CM: 'Copa', AR: 'Aerolíneas', AV: 'Avianca', AZ: 'ITA Airways' };

function janelaCheckin_(v) {
  var cia = str_(v.voo).slice(0, 2);
  var eua = paisDe_(v.origem) === 'US' || paisDe_(v.destino) === 'US';
  if (eua && (cia === 'G3' || cia === 'AD')) return 24;
  return CHECKIN_HORAS_[cia] || 24;
}

/** Voos da mesma viagem que seguem este (conexões em até 24 h, no mesmo aeroporto). */
function seguintes_(v, lista) {
  var out = [], atual = v;
  for (var i = 0; i < 6; i++) {
    var cheg = chegadaMs_(atual);
    var prox = lista.filter(function (w) {
      var p = partidaMs_(w);
      return w.id !== atual.id && w.origem === atual.destino && p >= cheg && p - cheg <= 24 * 3600e3;
    }).sort(function (a, b) { return partidaMs_(a) - partidaMs_(b); })[0];
    if (!prox) break;
    out.push(prox);
    atual = prox;
  }
  return out;
}

function ehConexao_(v, lista) {
  var p = partidaMs_(v);
  return lista.some(function (w) {
    var c = chegadaMs_(w);
    return w.id !== v.id && w.destino === v.origem && c <= p && p - c <= 24 * 3600e3;
  });
}

function lembretes_(voos, agora) {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('LEMBRETES') === '0') return [];
  var ativos = voos.filter(function (v) { return v.status !== 'cancelado' && v.status !== 'realizado' && partidaMs_(v) > agora - 3600e3; });
  var marcas = props.getProperties();
  var avisos = [];
  ativos.forEach(function (v) {
    if (ehConexao_(v, ativos)) return;
    var dep = partidaMs_(v);
    var h = (dep - agora) / 3600e3;
    var depois = seguintes_(v, ativos);
    var seguem = depois.length ? ' Depois: ' + depois.map(function (w) { return w.voo + ' ' + w.origem + ' → ' + w.destino + (w.partida ? ' ' + w.partida : ''); }).join(', ') + '.' : '';
    var cia = NOMES_CIA_[str_(v.voo).slice(0, 2)] || 'a companhia';
    var loc = v.reserva ? ' Localizador ' + v.reserva + '.' : '';
    var marca = function (tipo) { return 'LEMB_' + tipo + '_' + v.id + '_' + v.data + '_' + str_(v.partida).replace(':', ''); };

    var janela = janelaCheckin_(v);
    if (h <= janela && h > 1.5 && !marcas[marca('ck')]) {
      avisos.push(aviso_(v, 'checkin', 'check-in aberto (' + cia + ' abre ' + janela + ' h antes). '
        + v.voo + ' sai ' + diaSemana_(v.data) + (v.partida ? ' às ' + v.partida : '') + ' de ' + v.origem + '.' + loc + seguem, 'lembrete'));
      props.setProperty(marca('ck'), agoraIso_());
    }
    var intl = internacional_(v) || depois.some(internacional_);
    var antes = Number(props.getProperty(intl ? 'SAIDA_INTERNACIONAL' : 'SAIDA_NACIONAL')) || (intl ? 4 : 3);
    if (v.partida && h <= antes && h > 0.5 && !marcas[marca('sd')]) {
      var onde = [v.api_terminal ? 'terminal ' + v.api_terminal : '', v.api_portao ? 'portão ' + v.api_portao : ''].filter(Boolean).join(', ');
      avisos.push(aviso_(v, 'saida', v.voo + ' sai às ' + v.partida + ' de ' + v.origem + (onde ? ' (' + onde + ')' : '')
        + '. Hora de ir para o aeroporto: o recomendado é chegar ' + (intl ? '3 h' : '2 h') + ' antes.' + seguem, 'lembrete'));
      props.setProperty(marca('sd'), agoraIso_());
    }
  });
  // Limpa marcas de voos que já passaram ou sumiram.
  var vivos = {};
  ativos.forEach(function (v) { vivos[v.id] = 1; });
  Object.keys(marcas).forEach(function (k) {
    var m = /^LEMB_(ck|sd)_([^_]+)_/.exec(k);
    if (m && !vivos[m[2]]) props.deleteProperty(k);
  });
  return avisos;
}

function diaSemana_(iso) {
  var dias = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  var d = new Date(Date.parse(iso + 'T12:00:00Z'));
  return dias[d.getUTCDay()] + ' ' + dataBr_(iso);
}
