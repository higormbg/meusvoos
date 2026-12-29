/**
 * Lembretes (rodam dentro do monitor, de hora em hora): check-in aberto e hora de ir para o aeroporto.
 * Um lembrete por viagem encadeada: o trecho de conexão não ganha lembrete próprio, entra no
 * texto do primeiro. Cada lembrete sai uma vez (marca nas propriedades do script).
 *
 * Abertura do check-in online (sites das companhias, dez/2026): LATAM e GOL 48 h antes,
 * Azul 72 h; voos de/para os EUA na GOL e na Azul, 24 h. Outras companhias: 24 h.
 * Saída: 3 h antes em voo nacional, 4 h em internacional (propriedades SAIDA_NACIONAL e
 * SAIDA_INTERNACIONAL mudam). Desligar tudo: propriedade LEMBRETES = 0.
 * Resumo da viagem: às 7 h do dia de sair de casa; se a saída é antes das 8h30, às 19 h da véspera.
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
  var props = propsScript_();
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
        + 'Sai ' + diaSemana_(v.data) + (v.partida ? ' às ' + v.partida : '') + '.' + loc + seguem, 'lembrete'));
      props.setProperty(marca('ck'), agoraIso_());
    }
    var intl = internacional_(v) || depois.some(internacional_);
    var antes = Number(props.getProperty(intl ? 'SAIDA_INTERNACIONAL' : 'SAIDA_NACIONAL')) || (intl ? 4 : 3);
    // Resumo: uma mensagem com tudo do dia, até 30 min antes da hora de sair (daí em diante vale o lembrete de saída).
    var sair = dep - antes * 3600e3;
    if (v.partida && agora >= horaDoResumo_(sair, fusoDe_(v.origem)) && agora < sair - 30 * 60000 && !marcas[marca('rs')]) {
      avisos.push(aviso_(v, 'resumo', textoResumo_(v, depois, sair, agora), 'lembrete'));
      props.setProperty(marca('rs'), agoraIso_());
    }
    if (v.partida && h <= antes && h > 0.5 && !marcas[marca('sd')]) {
      var onde = ['sai às ' + v.partida, v.api_terminal ? 'terminal ' + v.api_terminal : '', v.api_portao ? 'portão ' + v.api_portao : ''].filter(Boolean).join(', ');
      avisos.push(aviso_(v, 'saida', 'hora de ir para o aeroporto: ' + onde + '. O recomendado é chegar ' + (intl ? '3 h' : '2 h') + ' antes.' + seguem + malasDaViagem_(v, depois), 'lembrete'));
      props.setProperty(marca('sd'), agoraIso_());
    }
  });
  // Limpa marcas de voos que já passaram ou sumiram.
  var vivos = {};
  ativos.forEach(function (v) { vivos[v.id] = 1; });
  Object.keys(marcas).forEach(function (k) {
    var m = /^LEMB_(ck|sd|rs)_([^_]+)_/.exec(k);
    if (m && !vivos[m[2]]) props.deleteProperty(k);
  });
  return avisos;
}

/** Quando mandar o resumo: 7 h do dia em que se sai de casa, ou 19 h da véspera se a saída é antes das 8h30 (hora da origem). */
function horaDoResumo_(sair, fuso) {
  var min = minutos_(Utilities.formatDate(new Date(sair), fuso || 'America/Sao_Paulo', 'HH:mm'));
  return sair - (min >= 510 ? min - 420 : min + 300) * 60000;
}

/** "3h10", "45 min". */
function duracaoTxt_(min) { min = Math.round(min); var m = min % 60; return min < 60 ? min + ' min' : Math.floor(min / 60) + 'h' + (m ? (m < 10 ? '0' : '') + m : ''); }

/** Texto do resumo: hora de sair de casa, terminal e portão, conexões, mala e o tempo no destino final. */
function textoResumo_(v, depois, sair, agora) {
  var fuso = fusoDe_(v.origem) || 'America/Sao_Paulo', dia = function (ms) { return Utilities.formatDate(new Date(ms), fuso, 'yyyy-MM-dd'); };
  var ant = v, fim = depois.length ? depois[depois.length - 1] : v;
  var trechos = depois.map(function (w) {
    var espera = (partidaMs_(w) - chegadaMs_(ant)) / 60000;
    ant = w;
    return w.voo + ' ' + w.origem + ' → ' + w.destino + (w.partida ? ' às ' + w.partida + ' (' + duracaoTxt_(espera) + ' de conexão)' : '');
  });
  var onde = [v.api_terminal ? 'terminal ' + v.api_terminal : '', v.api_portao ? 'portão ' + v.api_portao : ''].filter(Boolean).join(', ');
  return 'resumo da viagem: saia de casa às ' + Utilities.formatDate(new Date(sair), fuso, 'HH:mm') + (dia(sair) === dia(agora) ? '' : ' de amanhã')
    + '; o voo sai às ' + v.partida + (onde ? ' (' + onde + ')' : '') + '.'
    + (trechos.length ? ' Depois: ' + trechos.join(', ') + '.' : '') + malasDaViagem_(v, depois) + climaTxt_(fim);
}

/** " Tempo em FCO: 19° a 28°, chuva." pelo Open-Meteo (grátis; vão só a coordenada e o dia). Sem resposta, vazio. */
function climaTxt_(v) {
  try {
    var c = coordDe_(v.destino), dia = Utilities.formatDate(new Date(chegadaMs_(v)), fusoDe_(v.destino) || 'America/Sao_Paulo', 'yyyy-MM-dd');
    if (!c) return '';
    var r = UrlFetchApp.fetch('https://api.open-meteo.com/v1/forecast?latitude=' + Number(c[0]).toFixed(2) + '&longitude=' + Number(c[1]).toFixed(2)
      + '&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&start_date=' + dia + '&end_date=' + dia, { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return '';
    var d = JSON.parse(r.getContentText()).daily, min = d.temperature_2m_min[0], max = d.temperature_2m_max[0];
    if (typeof min !== 'number' || typeof max !== 'number') return '';
    var ceu = tempoTxt_(d.weather_code[0]);
    return ' Tempo em ' + v.destino + ': ' + Math.round(min) + '° a ' + Math.round(max) + '°' + (ceu ? ', ' + ceu : '') + '.';
  } catch (e) { console.warn('Clima do resumo: ' + e.message); return ''; }
}

/** Código de tempo da OMS → palavra (os mesmos grupos de tempoDe, em web/js/clima.js). */
function tempoTxt_(c) {
  if (c === 0 || c === 1) return 'sol';
  if (c === 2) return 'sol e nuvens';
  if (c === 3) return 'nublado';
  if (c === 45 || c === 48) return 'neblina';
  if (c >= 51 && c <= 57) return 'garoa';
  if (c === 65 || c === 82) return 'chuva forte';
  if ((c >= 61 && c <= 67) || (c >= 80 && c <= 81)) return 'chuva';
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'neve';
  return c >= 95 ? 'tempestade' : '';
}

function diaSemana_(iso) {
  var dias = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  var d = new Date(Date.parse(iso + 'T12:00:00Z'));
  return dias[d.getUTCDay()] + ' ' + dataBr_(iso);
}
