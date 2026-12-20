/**
 * Monitor dos voos futuros: consulta a API de voos no ritmo certo para cada trecho, compara com
 * o que está na planilha e avisa (push + e-mail) quando algo muda.
 *
 * Fornecedores (Script Properties):
 *   FORNECEDOR   'aerodatabox' ou 'aviationstack' (padrão: o que tiver chave)
 *   ADB_KEY      chave do AeroDataBox no API.market (cabeçalho x-api-market-key)
 *   ADB_VIA      'apimarket' (padrão) ou 'rapidapi'
 *   AVS_KEY      chave do Aviationstack (plano Free, sem cartão)
 *   LIMITE_MES   teto mensal próprio (padrão: 380 unidades AeroDataBox ou 95 consultas Aviationstack)
 *
 * O AeroDataBox enxerga voos futuros (preenche pelo número) e o dia do voo; o Aviationstack Free
 * só o dia do voo. Em ambos o app para sozinho antes do limite grátis.
 */

// ---------- Fornecedor e cota ----------

function fornecedor_() {
  var p = PropertiesService.getScriptProperties();
  var f = p.getProperty('FORNECEDOR');
  if (f === 'aerodatabox' || f === 'aviationstack') return f;
  if (p.getProperty('ADB_KEY')) return 'aerodatabox';
  if (p.getProperty('AVS_KEY')) return 'aviationstack';
  return '';
}

function custo_() { return fornecedor_() === 'aerodatabox' ? 2 : 1; }

function chaveUso_() { return 'USO_' + fornecedor_() + '_' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM'); }

function usoApi_() {
  var forn = fornecedor_();
  var p = PropertiesService.getScriptProperties();
  var padrao = forn === 'aerodatabox' ? 380 : 95;
  return {
    fornecedor: forn || 'nenhum',
    unidades: Number(p.getProperty(chaveUso_()) || 0),
    limite: Number(p.getProperty('LIMITE_MES') || padrao),
    rotulo: forn === 'aerodatabox' ? 'unidades' : 'consultas',
    mes: Utilities.formatDate(new Date(), TZ, 'MM/yyyy'),
  };
}

function somarUso_(n) {
  var p = PropertiesService.getScriptProperties();
  var k = chaveUso_();
  p.setProperty(k, String(Number(p.getProperty(k) || 0) + n));
}

/** Cabe mais uma consulta? Com 70% da cota gasta, só consulta o que sai nas próximas 24 h. */
function podeConsultar_(horasAtePartida) {
  if (!fornecedor_()) return false;
  var u = usoApi_();
  if (u.unidades + custo_() > u.limite) return false;
  if (u.unidades > u.limite * 0.7 && horasAtePartida > 24) return false;
  return true;
}

/** Quando consultar de novo, pela distância até a partida (em horas). */
function intervaloMs_(h) {
  var H = 3600e3;
  if (fornecedor_() === 'aviationstack') {
    if (h > 30) return Math.max(H, (h - 30) * H); // só começa no dia anterior
    if (h > 12) return 6 * H;
    if (h > 3) return 3 * H;
    return H;
  }
  if (h > 30 * 24) return 7 * 24 * H;
  if (h > 7 * 24) return 3 * 24 * H;
  if (h > 48) return 24 * H;
  if (h > 12) return 6 * H;
  if (h > 3) return 2 * H;
  return H;
}

// ---------- Consulta ----------

function consultarApi_(voo, data) {
  var forn = fornecedor_();
  if (!forn) throw apiError_('MISCONFIGURED', 'Nenhuma chave de API de voos configurada.');
  return forn === 'aerodatabox' ? consultarAdb_(voo, data) : consultarAvs_(voo, data);
}

function consultarAdb_(voo, data) {
  var p = PropertiesService.getScriptProperties();
  var n = voo.replace(/\s/g, '');
  var rapid = p.getProperty('ADB_VIA') === 'rapidapi';
  var base = rapid ? 'https://aerodatabox.p.rapidapi.com' : 'https://prod.api.market/api/v1/aedbx/aerodatabox';
  var headers = rapid
    ? { 'X-RapidAPI-Key': p.getProperty('ADB_KEY'), 'X-RapidAPI-Host': 'aerodatabox.p.rapidapi.com' }
    : { 'x-api-market-key': p.getProperty('ADB_KEY') };
  var url = base + '/flights/number/' + encodeURIComponent(n) + '/' + data + '?withAircraftImage=false&withLocation=false';
  var res = UrlFetchApp.fetch(url, { headers: headers, muteHttpExceptions: true });
  var c = res.getResponseCode();
  if (c === 200 || c === 204 || c === 404) somarUso_(2);
  if (c === 204 || c === 404) return { encontrado: false, voos: [] };
  if (c === 401 || c === 403) throw apiError_('MISCONFIGURED', 'Chave do AeroDataBox recusada (' + c + ').');
  if (c === 429) throw apiError_('RATE_LIMITED', 'Cota da API de voos esgotada.');
  if (c !== 200) throw apiError_('UPSTREAM', 'API de voos respondeu ' + c + '.');
  var lista = JSON.parse(res.getContentText() || '[]');
  if (!Array.isArray(lista)) lista = [lista];
  var voos = lista.map(lerAdb_).filter(function (f) { return f.origem && f.destino; });
  return { encontrado: voos.length > 0, voos: voos };
}

/** "2030-03-10 13:00-03:00" e "2030-03-10 16:00Z" → { data, hora, utc } */
function tempoAdb_(m, base) {
  if (!m) return null;
  var t = m[base + 'Time'];
  var local = t ? t.local : m[base + 'TimeLocal'];
  var utc = t ? t.utc : m[base + 'TimeUtc'];
  if (!local && !utc) return null;
  var r = { data: '', hora: '', utc: '' };
  var ml = /(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(str_(local));
  if (ml) { r.data = ml[1]; r.hora = ml[2]; }
  if (utc) {
    var d = new Date(str_(utc).replace(' ', 'T'));
    if (!isNaN(d)) r.utc = d.toISOString();
  }
  return r;
}

function lerAdb_(f) {
  var dep = f.departure || {}, arr = f.arrival || {};
  var sp = tempoAdb_(dep, 'scheduled') || {}, sc = tempoAdb_(arr, 'scheduled') || {};
  var rp = tempoAdb_(dep, 'revised') || tempoAdb_(dep, 'predicted') || tempoAdb_(dep, 'estimated') || {};
  var rc = tempoAdb_(arr, 'revised') || tempoAdb_(arr, 'predicted') || tempoAdb_(arr, 'estimated') || {};
  var real = tempoAdb_(dep, 'runway') || tempoAdb_(dep, 'actual') || {};
  var realC = tempoAdb_(arr, 'runway') || tempoAdb_(arr, 'actual') || {};
  var status = str_(f.status);
  var dur = sp.utc && sc.utc ? Math.round((Date.parse(sc.utc) - Date.parse(sp.utc)) / 60000) : '';
  var durReal = real.utc && realC.utc ? Math.round((Date.parse(realC.utc) - Date.parse(real.utc)) / 60000) : '';
  var aero = f.aircraft || {};
  return {
    origem: str_(dep.airport && dep.airport.iata).toUpperCase(),
    destino: str_(arr.airport && arr.airport.iata).toUpperCase(),
    data: sp.data, partida: sp.hora, chegada: sc.hora, dias: diasEntre_(sp.data, sc.data),
    partida_utc: sp.utc, chegada_utc: sc.utc, duracao: dur > 0 ? dur : '', duracao_real: durReal > 0 ? durReal : '',
    rev_partida: rp.hora || '', rev_chegada: rc.hora || '',
    atraso: rp.utc && sp.utc ? Math.round((Date.parse(rp.utc) - Date.parse(sp.utc)) / 60000) : 0,
    terminal: str_(dep.terminal), portao: str_(dep.gate),
    aeronave: aeronaveIcao_(aero.model), matricula: str_(aero.reg).toUpperCase(),
    status: status,
    cancelado: /cancel/i.test(status), desviado: /divert/i.test(status), chegou: /arrived|landed/i.test(status),
  };
}

function consultarAvs_(voo, data) {
  var key = PropertiesService.getScriptProperties().getProperty('AVS_KEY');
  var url = 'https://api.aviationstack.com/v1/flights?access_key=' + encodeURIComponent(key) + '&flight_iata=' + encodeURIComponent(voo.replace(/\s/g, ''));
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  var c = res.getResponseCode();
  somarUso_(1);
  if (c !== 200) throw apiError_('UPSTREAM', 'API de voos respondeu ' + c + '.');
  var j = JSON.parse(res.getContentText() || '{}');
  if (j.error) throw apiError_(/limit|usage/i.test(str_(j.error.code)) ? 'RATE_LIMITED' : 'UPSTREAM', 'API de voos: ' + str_(j.error.message || j.error.code));
  var voos = (j.data || []).filter(function (f) { return f.flight_date === data; }).map(lerAvs_);
  return { encontrado: voos.length > 0, voos: voos };
}

// O Aviationstack manda o horário local com "+00:00": vale só a hora do dia.
function horaAvs_(t) { var m = /(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(str_(t)); return m ? { data: m[1], hora: m[2] } : { data: '', hora: '' }; }

function lerAvs_(f) {
  var dep = f.departure || {}, arr = f.arrival || {};
  var sp = horaAvs_(dep.scheduled), sc = horaAvs_(arr.scheduled), ep = horaAvs_(dep.estimated), ec = horaAvs_(arr.estimated);
  var status = str_(f.flight_status);
  return {
    origem: str_(dep.iata).toUpperCase(), destino: str_(arr.iata).toUpperCase(),
    data: sp.data, partida: sp.hora, chegada: sc.hora, dias: diasEntre_(sp.data, sc.data),
    partida_utc: '', chegada_utc: '', duracao: '', duracao_real: '',
    rev_partida: ep.hora !== sp.hora ? ep.hora : '', rev_chegada: ec.hora !== sc.hora ? ec.hora : '',
    atraso: Number(dep.delay) || 0, terminal: str_(dep.terminal), portao: str_(dep.gate),
    aeronave: str_(f.aircraft && (f.aircraft.icao || f.aircraft.iata)).toUpperCase(),
    matricula: str_(f.aircraft && f.aircraft.registration).toUpperCase(),
    status: status, cancelado: status === 'cancelled', desviado: status === 'diverted', chegou: status === 'landed',
  };
}

function diasEntre_(a, b) {
  if (!a || !b) return 0;
  return Math.max(0, Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400e3));
}

var MODELOS_ = [
  [/A320.?neo|A320N/i, 'A20N'], [/A321.?neo|A321N/i, 'A21N'], [/A319/i, 'A319'], [/A320/i, 'A320'], [/A321/i, 'A321'],
  [/A330-?900|A339/i, 'A339'], [/A330-?300/i, 'A333'], [/A330-?200/i, 'A332'], [/A350-?1000/i, 'A35K'], [/A350/i, 'A359'],
  [/A220-?300|BCS3/i, 'BCS3'], [/737.?MAX.?8|737-8\b/i, 'B38M'], [/737.?MAX.?9/i, 'B39M'], [/737-800/i, 'B738'], [/737-700/i, 'B737'],
  [/787-9/i, 'B789'], [/787-8/i, 'B788'], [/787-10/i, 'B78X'], [/777-300/i, 'B77W'], [/777-200/i, 'B772'], [/767-300/i, 'B763'],
  [/E195-?E2|E2-195/i, 'E295'], [/E190-?E2/i, 'E290'], [/E195|ERJ.?195/i, 'E195'], [/E190|ERJ.?190/i, 'E190'], [/ATR.?72/i, 'AT76'], [/ATR.?42/i, 'AT45'],
];
function aeronaveIcao_(modelo) {
  var m = str_(modelo);
  for (var i = 0; i < MODELOS_.length; i++) if (MODELOS_[i][0].test(m)) return MODELOS_[i][1];
  return m.slice(0, 30);
}

function escolherTrecho_(voos, v) {
  return voos.filter(function (f) { return f.origem === v.origem && f.destino === v.destino; })[0]
    || voos.filter(function (f) { return v.origem && f.origem === v.origem; })[0]
    || voos[0] || null;
}

/** Preenche só o que está vazio no voo. */
function completarDe_(v, f) {
  ['origem', 'destino', 'partida', 'chegada', 'partida_utc', 'chegada_utc', 'aeronave', 'matricula'].forEach(function (k) {
    if (!v[k] && f[k]) v[k] = f[k];
  });
  if (!v.duracao && f.duracao) v.duracao = f.duracao;
  if (!Number(v.dias) && f.dias) v.dias = f.dias;
}

// ---------- Comparação e avisos ----------

function partidaMs_(v) {
  return Date.parse(v.partida_utc) || Date.parse(v.data + 'T' + (v.partida || '12:00') + ':00-03:00');
}
function chegadaMs_(v) {
  return Date.parse(v.chegada_utc) || partidaMs_(v) + (Number(v.duracao) || 240) * 60000;
}
function minutos_(hhmm) { var m = /^(\d{2}):(\d{2})$/.exec(str_(hhmm)); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
function dataBr_(iso) { return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : ''; }

function aviso_(v, tipo, texto, fonte) {
  return {
    quando: agoraIso_(), id: v.id, voo: v.voo, tipo: tipo, fonte: fonte || 'api',
    mensagem: (v.origem && v.destino ? v.origem + ' → ' + v.destino + ', ' : '') + dataBr_(v.data) + ': ' + texto,
  };
}

/** Consulta um voo, atualiza o objeto (sem gravar) e devolve os avisos gerados. */
function verificarVoo_(v, agora) {
  var avisos = [];
  var h = (partidaMs_(v) - agora) / 3600e3;
  var r = consultarApi_(v.voo, v.data);
  v.api_checado = agoraIso_();
  var f = r.encontrado ? escolherTrecho_(r.voos, v) : null;
  if (!f) {
    v.api_falhas = String(Number(v.api_falhas || 0) + 1);
    v.api_status = 'Não encontrado na API';
    // Perto do dia e sumiu duas vezes seguidas: vale conferir com a companhia.
    if (h < 72 && h > -2 && v.api_falhas === '2' && fornecedor_() === 'aerodatabox') {
      avisos.push(aviso_(v, 'sumiu', 'o voo não aparece na API de voos. Pode ter sido cancelado ou mudado de número; confira com a companhia.'));
    }
    return { avisos: avisos };
  }
  v.api_falhas = '0';
  v.api_status = f.status || 'Encontrado';
  completarDe_(v, f);

  if (f.cancelado) {
    if (v.status !== 'cancelado') avisos.push(aviso_(v, 'cancelado', 'a companhia cancelou o voo. Confira a reacomodação.'));
    v.status = 'cancelado';
    return { avisos: avisos };
  }
  if (f.desviado && v.status !== 'desviado') {
    avisos.push(aviso_(v, 'desviado', 'o voo foi desviado.'));
    v.status = 'desviado';
  }
  // Horário programado mudou (mudança de malha).
  var antes = minutos_(v.partida), depois = minutos_(f.partida);
  if (antes !== null && depois !== null && Math.abs(antes - depois) >= 5) {
    avisos.push(aviso_(v, 'horario', 'partida programada mudou de ' + v.partida + ' para ' + f.partida + '.'));
    v.partida = f.partida; v.chegada = f.chegada || v.chegada; v.dias = f.dias;
    if (f.partida_utc) { v.partida_utc = f.partida_utc; v.chegada_utc = f.chegada_utc || ''; }
    if (v.status === 'programado' || v.status === 'verificar') v.status = 'alterado';
  }
  // Atraso: partida prevista 30 min ou mais depois da programada.
  var novaPartida = f.rev_partida || '';
  if (f.atraso >= 30 && !f.chegou) {
    if (str_(v.api_partida) !== novaPartida) avisos.push(aviso_(v, 'atraso', 'atraso de ' + f.atraso + ' min; partida prevista às ' + novaPartida + '.'));
    v.status = 'atrasado';
  } else if (v.status === 'atrasado' && f.atraso < 15) {
    v.status = 'programado';
  }
  v.api_partida = novaPartida;
  v.api_chegada = f.rev_chegada || '';
  // Portão (só perto do voo).
  if (f.portao && f.portao !== str_(v.api_portao) && h < 24 && !f.chegou) {
    avisos.push(aviso_(v, 'portao', v.api_portao ? 'portão mudou de ' + v.api_portao + ' para ' + f.portao + '.' : 'portão de embarque ' + f.portao + (f.terminal ? ', terminal ' + f.terminal : '') + '.'));
  }
  if (f.portao) v.api_portao = f.portao;
  if (f.terminal) v.api_terminal = f.terminal;
  if (f.chegou) {
    v.status = 'realizado';
    if (f.duracao_real) v.duracao = f.duracao_real;
    if (f.aeronave) v.aeronave = f.aeronave;
    if (f.matricula) v.matricula = f.matricula;
  }
  return { avisos: avisos };
}

/** Gatilho de tempo (de hora em hora): percorre os voos futuros. */
function monitorar() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  var avisos = [];
  try {
    var agora = Date.now();
    lerVoos_().forEach(function (v) {
      if (v.status === 'cancelado' || v.status === 'realizado') return;
      if (agora > chegadaMs_(v) + 3 * 3600e3) { v.status = 'realizado'; gravarVoo_(v); return; }
      if (v.api_proxima && agora < Date.parse(v.api_proxima)) return;
      var h = (partidaMs_(v) - agora) / 3600e3;
      if (!podeConsultar_(h)) return;
      if (fornecedor_() === 'aviationstack' && h > 30) { v.api_proxima = new Date(agora + intervaloMs_(h)).toISOString(); gravarVoo_(v); return; }
      try {
        var res = verificarVoo_(v, agora);
        avisos = avisos.concat(res.avisos);
      } catch (e) {
        console.warn('Monitor ' + v.voo + ' ' + v.data + ': ' + e.message);
        if (e.code === 'RATE_LIMITED' || e.code === 'MISCONFIGURED') throw e;
      }
      v.api_proxima = new Date(agora + intervaloMs_(h)).toISOString();
      v.atualizado = agoraIso_();
      gravarVoo_(v);
    });
  } catch (e) {
    console.warn('Monitor parou: ' + e.message);
  } finally {
    lock.releaseLock();
    if (avisos.length) notificar_(avisos);
  }
}

/** Grava os avisos, manda um e-mail com todos e uma notificação (sem conteúdo) aos aparelhos. */
function notificar_(avisos) {
  registrarAvisos_(avisos);
  try {
    var p = PropertiesService.getScriptProperties();
    var para = p.getProperty('ALERT_EMAIL') || allowedEmails_()[0];
    var assunto = avisos.length === 1
      ? 'Meus Voos: ' + avisos[0].voo + ' · ' + ({ cancelado: 'cancelado', horario: 'horário mudou', atraso: 'atrasado', portao: 'portão', desviado: 'desviado', sumiu: 'conferir', email: 'e-mail da companhia' }[avisos[0].tipo] || 'aviso')
      : 'Meus Voos: ' + avisos.length + ' avisos';
    var corpo = avisos.map(function (a) { return (a.voo ? a.voo + ' · ' : '') + a.mensagem; }).join('\n\n')
      + '\n\nAbrir o app: ' + APP_URL + '#/proximos';
    MailApp.sendEmail({ to: para, subject: assunto, body: corpo, name: 'Meus Voos' });
  } catch (e) {
    console.warn('E-mail não enviado: ' + e);
  }
  try { enviarPush_(lerAssinaturas_()); } catch (e) { console.warn('Push não enviado: ' + e); }
}
