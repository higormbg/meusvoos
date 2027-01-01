/**
 * Monitor dos voos futuros: consulta a API de voos no ritmo certo para cada trecho, compara com
 * o que está na planilha e avisa (push + e-mail) quando algo muda.
 *
 * Fornecedores (Script Properties):
 *   AVS_KEY      chave do Aviationstack (plano Free: 100 consultas/mês, sem cartão, sem prazo)
 *   ADB_KEY      opcional: AeroDataBox no API.market (teste grátis de 7 dias, 400 unidades)
 *   ADB_VIA      'apimarket' (padrão) ou 'rapidapi'
 *   FORNECEDOR   opcional: força a preferência
 *   LIMITE_aviationstack / LIMITE_aerodatabox  teto mensal próprio (padrão 95 e 390)
 *
 * O AeroDataBox enxerga voos futuros (preenche pelo número); o Aviationstack Free só o voo perto
 * do dia. Com as duas chaves, usa o AeroDataBox enquanto o teste valer e troca sozinho depois.
 * Em todos os casos o app para antes do limite grátis.
 */

// ---------- Fornecedor e cota ----------

/**
 * Fornecedores disponíveis, na ordem de preferência. O AeroDataBox (teste grátis de 7 dias no
 * API.market) entra primeiro enquanto responder; quando a chave dele vence ou a cota acaba, o
 * app passa sozinho para o Aviationstack Free (100 consultas/mês, sem cartão, sem prazo).
 */
function fornecedores_() {
  var p = propsScript_();
  var lista = [];
  if (p.getProperty('ADB_KEY')) lista.push('aerodatabox');
  if (p.getProperty('AVS_KEY')) lista.push('aviationstack');
  var f = p.getProperty('FORNECEDOR');
  if (f && lista.indexOf(f) > 0) lista = [f].concat(lista.filter(function (x) { return x !== f; }));
  var agora = Date.now();
  return lista.filter(function (x) { return !(Number(p.getProperty('BLOQ_' + x) || 0) > agora); });
}

function fornecedor_() { return fornecedores_()[0] || ''; }

/** Tira um fornecedor de uso por alguns dias (chave vencida, cota esgotada). */
function bloquearFornecedor_(f, dias, motivo) {
  propsScript_().setProperty('BLOQ_' + f, String(Date.now() + dias * 86400e3));
  console.warn('Fornecedor ' + f + ' bloqueado por ' + dias + ' dia(s): ' + motivo);
}

function custo_(f) { return (f || fornecedor_()) === 'aerodatabox' ? 2 : 1; }

function chaveUso_(f) { return 'USO_' + (f || fornecedor_()) + '_' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM'); }

function usoApi_() {
  var forn = fornecedor_();
  var p = propsScript_();
  var padrao = forn === 'aerodatabox' ? 390 : 95;
  return {
    fornecedor: forn || 'nenhum',
    unidades: Number(p.getProperty(chaveUso_(forn)) || 0),
    limite: Number(p.getProperty('LIMITE_' + forn) || padrao),
    rotulo: forn === 'aerodatabox' ? 'unidades' : 'consultas',
    mes: Utilities.formatDate(new Date(), TZ, 'MM/yyyy'),
  };
}

function somarUso_(n, f) {
  var p = propsScript_();
  var k = chaveUso_(f);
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

/** Fornecedor que só enxerga o voo perto do dia (não consulta datas distantes). */
function soPertoDoDia_() { return fornecedor_() !== 'aerodatabox'; }

/** Quando consultar de novo, pela distância até a partida (em horas). */
function intervaloMs_(h) {
  var H = 3600e3;
  if (soPertoDoDia_()) {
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

/**
 * Quando consultar de novo. Antes da partida: intervaloMs_. No ar: de hora em hora até confirmar a
 * decolagem e na última 1 h 30 antes do pouso; no meio de voo longo, a cada 3 h. Depois do pouso,
 * uma consulta 40 min depois só para a esteira.
 */
/**
 * Hora que importa: da véspera da decolagem até ela sair, e do pouso previsto até ele acontecer. Em
 * quanto tempo olhar de novo (12 min depois da partida prevista, 8 depois do pouso previsto e, se
 * ainda não aconteceu, de 15 em 15 por até 90 min). 0 = fora dessas janelas.
 */
function pertoMs_(v, agora, eta) {
  var M = 60000;
  if (v.real_chegada) return 0;
  var noAr = !!(v.real_partida && eta); // com o avião localizado, a hora do pouso vem da posição dele: 5 min depois, e de 10 em 10
  var alvo = noAr ? eta : v.real_partida ? previstoMs_(chegadaMs_(v), v.chegada, v.api_chegada) : previstoMs_(partidaMs_(v), v.partida, v.api_partida);
  if (!(agora > alvo - 75 * M && agora < alvo + 90 * M)) return 0;
  if (noAr) return agora < alvo ? alvo + 5 * M - agora : 10 * M;
  return Math.max(alvo + (v.real_partida ? 8 : 12) * M - agora, 15 * M);
}

function proximaConsultaMs_(v, agora, eta) {
  var H = 3600e3;
  if (v.real_chegada && v.status !== 'realizado') return 15 * 60000; // esteira
  var perto = pertoMs_(v, agora, eta);
  if (perto) return perto;
  var h = (partidaMs_(v) - agora) / H;
  if (h > 0) return intervaloMs_(h);
  if (!v.real_partida) return H;
  var pouso = eta || previstoMs_(chegadaMs_(v), v.chegada, v.api_chegada) || chegadaMs_(v);
  var ate = pouso - 1.5 * H - agora;
  if (ate > 3 * H) return 3 * H;
  if (ate > H) return ate;
  return H;
}

// ---------- Consulta ----------

/**
 * opcoes.modelo: no cadastro, se o fornecedor não enxerga a data pedida (Aviationstack Free só vê
 * o voo perto do dia), devolve o mesmo número em outro dia como modelo: rota e horário de costume.
 */
function consultarApi_(voo, data, opcoes) {
  var lista = fornecedores_();
  if (!lista.length) throw apiError_('MISCONFIGURED', 'Nenhuma chave de API de voos válida configurada.');
  var modelo = opcoes && opcoes.modelo;
  for (var i = 0; i < lista.length; i++) {
    try {
      var r = lista[i] === 'aerodatabox' ? consultarAdb_(voo, data) : consultarAvs_(voo, data, opcoes);
      if (r.encontrado || !modelo) return r;
      // Data longe demais para a API: usa o mesmo voo num dia próximo como modelo de rota e horário.
      if (lista[i] === 'aerodatabox') {
        var m = modeloAdb_(voo, data);
        if (m.encontrado) return m;
      }
      if (i === lista.length - 1) return r;
    } catch (e) {
      // Chave vencida (fim do teste) ou cota esgotada: passa para o próximo fornecedor.
      if ((e.code === 'MISCONFIGURED' || e.code === 'RATE_LIMITED') && i < lista.length - 1) {
        // Teste do AeroDataBox é único: vencido, sai por um ano. Se voltasse antes, ele viraria o preferido
        // sem ninguém consultar, e a vigia (que só roda com o Aviationstack) ficaria parada.
        // Chave nova no lugar: apagar a propriedade BLOQ_aerodatabox.
        bloquearFornecedor_(lista[i], e.code !== 'MISCONFIGURED' ? 3 : lista[i] === 'aerodatabox' ? 365 : 30, e.message);
        continue;
      }
      throw e;
    }
  }
  throw apiError_('UPSTREAM', 'Nenhum fornecedor respondeu.');
}

/**
 * O mesmo número no mesmo dia da semana, nos próximos 7 dias: rota, horários e aeronave de costume
 * para um voo que a API ainda não enxerga. Os horários UTC são levados para a data pedida.
 */
function modeloAdb_(voo, data) {
  var alvo = new Date(data + 'T12:00:00Z');
  var hoje = new Date(Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd') + 'T12:00:00Z');
  var dif = (alvo.getUTCDay() - hoje.getUTCDay() + 7) % 7 || 7;
  var perto = new Date(hoje.getTime() + dif * 86400e3).toISOString().slice(0, 10);
  if (perto === data) return { encontrado: false, voos: [] };
  var r = consultarAdb_(voo, perto);
  if (!r.encontrado) return r;
  r.voos.forEach(function (f) {
    // Leva os horários UTC do dia visto para o dia pedido (mesma hora local, dias inteiros).
    var visto = f.data || perto;
    var desloc = Math.round((alvo.getTime() - new Date(visto + 'T12:00:00Z').getTime()) / 86400e3) * 86400e3;
    var mover = function (iso) { return iso ? new Date(new Date(iso).getTime() + desloc).toISOString() : ''; };
    f.modelo = visto; f.data = data; f.matricula = ''; f.status = ''; f.atraso = 0;
    f.rev_partida = ''; f.rev_chegada = ''; f.portao = ''; f.terminal = '';
    f.cancelado = false; f.desviado = false; f.chegou = false;
    f.partida_utc = mover(f.partida_utc); f.chegada_utc = mover(f.chegada_utc);
  });
  return r;
}

function consultarAdb_(voo, data) {
  var p = propsScript_();
  var n = voo.replace(/\s/g, '');
  var rapid = p.getProperty('ADB_VIA') === 'rapidapi';
  var base = rapid ? 'https://aerodatabox.p.rapidapi.com' : 'https://prod.api.market/api/v1/aedbx/aerodatabox';
  var headers = rapid
    ? { 'X-RapidAPI-Key': p.getProperty('ADB_KEY'), 'X-RapidAPI-Host': 'aerodatabox.p.rapidapi.com' }
    : { 'x-api-market-key': p.getProperty('ADB_KEY') };
  var url = base + '/flights/number/' + encodeURIComponent(n) + '/' + data + '?withAircraftImage=false&withLocation=true';
  var res = UrlFetchApp.fetch(url, { headers: headers, muteHttpExceptions: true });
  var c = res.getResponseCode();
  if (c === 200 || c === 204 || c === 404) somarUso_(2, 'aerodatabox');
  if (c === 204 || c === 404) return { encontrado: false, voos: [] };
  // 400 também: quando o teste de 7 dias acabou (27/12/2026), voos que respondiam 200 passaram a dar 400.
  // O número e a data já chegam aqui conferidos pelo app, então 400 não é erro de digitação.
  if (c >= 400 && c <= 403) throw apiError_('MISCONFIGURED', 'Chave do AeroDataBox recusada (' + c + '), talvez o teste grátis tenha acabado.');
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
    real_partida: real.utc || '', real_chegada: realC.utc || '', prev_chegada_utc: rc.utc || '',
    atraso_chegada: rc.utc && sc.utc ? Math.round((Date.parse(rc.utc) - Date.parse(sc.utc)) / 60000) : 0,
    portao_chegada: str_(arr.gate), terminal_chegada: str_(arr.terminal), esteira: str_(arr.baggageBelt),
    posicao: posicaoAdb_(f.location),
    status: status,
    cancelado: /cancel/i.test(status), desviado: /divert/i.test(status),
    chegou: /arrived|landed/i.test(status) || !!realC.utc, decolou: /departed|enroute|approaching|arrived|landed/i.test(status) || !!real.utc,
  };
}

function posicaoAdb_(l) {
  if (!l || l.lat === undefined || l.lat === null) return null;
  var alt = (l.pressureAltitude && l.pressureAltitude.meter) || (l.altitude && l.altitude.meter) || 0;
  var vel = (l.groundSpeed && l.groundSpeed.kmPerHour) || 0;
  return { lat: Number(l.lat), lon: Number(l.lon), alt: Math.round(Number(alt)), vel: Math.round(Number(vel)),
    dir: Math.round(Number(l.trueTrack && l.trueTrack.deg) || 0), quando: str_(l.reportedAtUtc) ? new Date(str_(l.reportedAtUtc).replace(' ', 'T')).toISOString() : agoraIso_() };
}

function consultarAvs_(voo, data, opcoes) {
  var key = propsScript_().getProperty('AVS_KEY');
  var url = 'https://api.aviationstack.com/v1/flights?access_key=' + encodeURIComponent(key) + '&flight_iata=' + encodeURIComponent(voo.replace(/\s/g, ''));
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  var c = res.getResponseCode();
  somarUso_(1, 'aviationstack');
  if (c === 401 || c === 403) throw apiError_('MISCONFIGURED', 'Chave do Aviationstack recusada (' + c + ').');
  if (c !== 200) throw apiError_('UPSTREAM', 'API de voos respondeu ' + c + '.');
  var j = JSON.parse(res.getContentText() || '{}');
  if (j.error) throw apiError_(/limit|usage/i.test(str_(j.error.code)) ? 'RATE_LIMITED' : /access_key|invalid/i.test(str_(j.error.code)) ? 'MISCONFIGURED' : 'UPSTREAM', 'API de voos: ' + str_(j.error.message || j.error.code));
  var todos = (j.data || []).map(function (f) { var o = lerAvs_(f); o.dia = str_(f.flight_date); return o; })
    .filter(function (f) { return f.origem && f.destino; });
  var voos = todos.filter(function (f) { return f.dia === data; });
  if (!voos.length && opcoes && opcoes.modelo && todos.length) {
    // Mesmo número em outro dia (o mais recente): serve de modelo de rota e horário.
    var ultimo = todos.map(function (f) { return f.dia; }).sort().pop();
    voos = todos.filter(function (f) { return f.dia === ultimo; }).map(function (f) {
      f.modelo = ultimo; f.data = data; f.matricula = ''; f.status = ''; f.atraso = 0;
      f.rev_partida = ''; f.rev_chegada = ''; f.portao = ''; f.terminal = '';
      f.cancelado = false; f.desviado = false; f.chegou = false;
      return f;
    });
  }
  return { encontrado: voos.length > 0, voos: voos };
}

// O Aviationstack manda o horário local com "+00:00": vale só a hora do dia.
/** Minutos a leste de UTC num fuso IANA, num instante (horário de verão incluso). */
function offsetFuso_(tz, ms) {
  var z = Utilities.formatDate(new Date(ms), tz, 'Z'); // "+0200"
  var sinal = z.charAt(0) === '-' ? -1 : 1;
  return sinal * (Number(z.substr(1, 2)) * 60 + Number(z.substr(3, 2)));
}

/** Data e hora locais num fuso ("2030-03-10", "13:00", "Europe/Rome") → ISO em UTC. */
function utcLocal_(data, hora, tz) {
  if (!data || !hora || !tz) return '';
  try {
    var base = Date.parse(data + 'T' + hora + ':00Z');
    var t = base - offsetFuso_(tz, base) * 60000;
    t = base - offsetFuso_(tz, t) * 60000;
    return new Date(t).toISOString();
  } catch (e) { return ''; }
}

function duracaoUtc_(a, b) {
  var m = a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 60000) : 0;
  return m > 0 && m < 24 * 60 ? m : '';
}

function horaAvs_(t) { var m = /(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(str_(t)); return m ? { data: m[1], hora: m[2] } : { data: '', hora: '' }; }

function lerAvs_(f) {
  var dep = f.departure || {}, arr = f.arrival || {};
  var sp = horaAvs_(dep.scheduled), sc = horaAvs_(arr.scheduled), ep = horaAvs_(dep.estimated), ec = horaAvs_(arr.estimated);
  var status = str_(f.flight_status);
  return {
    origem: str_(dep.iata).toUpperCase(), destino: str_(arr.iata).toUpperCase(),
    data: sp.data, partida: sp.hora, chegada: sc.hora, dias: diasEntre_(sp.data, sc.data),
    // O Aviationstack manda a hora local com "+00:00": o fuso certo vem no campo timezone de cada aeroporto.
    partida_utc: utcLocal_(sp.data, sp.hora, dep.timezone), chegada_utc: utcLocal_(sc.data, sc.hora, arr.timezone),
    duracao: duracaoUtc_(utcLocal_(sp.data, sp.hora, dep.timezone), utcLocal_(sc.data, sc.hora, arr.timezone)), duracao_real: '',
    rev_partida: ep.hora !== sp.hora ? ep.hora : '', rev_chegada: ec.hora !== sc.hora ? ec.hora : '',
    atraso: Number(dep.delay) || 0, terminal: str_(dep.terminal), portao: str_(dep.gate),
    aeronave: str_(f.aircraft && (f.aircraft.icao || f.aircraft.iata)).toUpperCase(),
    matricula: str_(f.aircraft && f.aircraft.registration).toUpperCase(),
    // Reais (decolagem e pouso), chegada e posição ao vivo.
    real_partida: utcAvs_(dep.actual_runway || dep.actual, dep.timezone),
    real_chegada: utcAvs_(arr.actual_runway || arr.actual, arr.timezone),
    prev_chegada_utc: utcAvs_(arr.estimated_runway || arr.estimated, arr.timezone),
    atraso_chegada: Number(arr.delay) || 0,
    portao_chegada: str_(arr.gate), terminal_chegada: str_(arr.terminal), esteira: str_(arr.baggage),
    posicao: posicaoAvs_(f.live),
    status: status, cancelado: status === 'cancelled', desviado: status === 'diverted',
    chegou: status === 'landed' || !!(arr.actual_runway || arr.actual), decolou: status === 'active' || status === 'landed' || !!(dep.actual_runway || dep.actual),
  };
}

/** Hora do Aviationstack ("2030-03-10T13:58:00+00:00", que na verdade é local) → ISO UTC. */
function utcAvs_(t, tz) {
  var x = horaAvs_(t);
  return x.data && x.hora && tz ? utcLocal_(x.data, x.hora, tz) : '';
}

function posicaoAvs_(l) {
  if (!l || l.latitude === undefined || l.latitude === null || l.is_ground) return null;
  return { lat: Number(l.latitude), lon: Number(l.longitude), alt: Math.round(Number(l.altitude) || 0), vel: Math.round(Number(l.speed_horizontal) || 0),
    dir: Math.round(Number(l.direction) || 0), quando: str_(l.updated) ? new Date(str_(l.updated)).toISOString() : agoraIso_() };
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
  return Date.parse(v.partida_utc) || Date.parse(utcLocal_(v.data, v.partida, fusoDe_(v.origem)))
    || Date.parse(v.data + 'T' + (v.partida || '12:00') + ':00-03:00');
}
function chegadaMs_(v) {
  var dep = partidaMs_(v);
  var chega = function (d) { return Date.parse(utcLocal_(somarDias_(v.data, d), v.chegada, fusoDe_(v.destino))); };
  var local = v.chegada ? chega(Number(v.dias) || 0) : NaN;
  if (v.chegada && !Number(v.dias) && local <= dep) local = chega(1);
  return Date.parse(v.chegada_utc) || (Number(v.duracao) ? dep + Number(v.duracao) * 60000 : 0)
    || (local > dep && local - dep < 30 * 3600e3 ? local : 0) || dep + 240 * 60000;
}
/** Chegada já com o atraso que a API informou: sem isso, um atraso longo fechava o voo antes de ele sair. */
function chegadaPrevistaMs_(v) {
  var c = chegadaMs_(v);
  return Math.max(c, previstoMs_(c, v.partida, v.api_partida) || 0, previstoMs_(c, v.chegada, v.api_chegada) || 0);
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
    // Longe do dia é normal a API ainda não ter o voo: só conta como falha nas últimas 72 h. Sem isto,
    // as falhas de meses antes passavam de 2 e o aviso abaixo nunca saía.
    v.api_falhas = h < 72 ? String(Number(v.api_falhas || 0) + 1) : '0';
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
    if (v.status !== 'cancelado') avisos.push(aviso_(v, 'cancelado', 'a companhia cancelou o voo. Veja com ela o voo novo (reacomodação) e edite este voo no app com o número novo: ele volta a Programado e o antigo fica na nota.'));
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
  if (f.portao_chegada) v.api_portao_chegada = f.portao_chegada;
  if (f.terminal_chegada) v.api_terminal_chegada = f.terminal_chegada;
  var tinhaEsteira = str_(v.api_esteira);
  if (f.esteira) v.api_esteira = f.esteira;
  if (f.matricula) v.matricula = f.matricula;
  if (f.aeronave && !v.aeronave) v.aeronave = f.aeronave;
  avisos = avisos.concat(aoVivo_(v, f, h, tinhaEsteira));
  return { avisos: avisos };
}

/** real_aprox: 1 = hora da decolagem aproximada, 2 = do pouso, 3 = as duas. */
function aprox_(v, bit) { return !!(Number(v.real_aprox) & bit); }
function marcarAprox_(v, bit, sim) { var n = Number(v.real_aprox) || 0; n = sim ? n | bit : n & ~bit; v.real_aprox = n ? String(n) : ''; }

/** Decolagem, pouso, esteira e posição: avisa uma vez cada e guarda os horários reais em UTC. */
function aoVivo_(v, f, h, tinhaEsteira) {
  var avisos = [];
  var progPartida = partidaMs_(v), progChegada = chegadaMs_(v);
  var dif = function (real, prog) {
    var m = Math.round((Date.parse(real) - prog) / 60000);
    return Math.abs(m) < 5 ? 'no horário' : m > 0 ? contagem_(m * 60000) + ' de atraso' : contagem_(-m * 60000) + ' adiantado';
  };
  var hora = function (iso, cod) { return Utilities.formatDate(new Date(iso), fusoDe_(cod) || TZ, 'HH:mm'); };
  // Decolou.
  // A hora certa chegou depois: troca a aproximada, sem avisar de novo.
  if (f.real_partida && aprox_(v, 1)) { v.real_partida = f.real_partida; marcarAprox_(v, 1, false); }
  if (f.real_chegada && aprox_(v, 2)) { v.real_chegada = f.real_chegada; marcarAprox_(v, 2, false); }
  // Sem a hora, o "em voo" da API é só um palpite pelo horário (28/12/2026: disse às 13:12 e o avião saiu do chão por volta de 13:28).
  // Quem confirma é o sinal do avião, que também dá a matrícula. Sem sinal (região sem antena), espera 40 min e aceita a API.
  var agora = progPartida - h * 3600e3, saida = previstoMs_(progPartida, v.partida, v.api_partida);
  var sinal = !v.real_partida && !f.real_partida && !f.chegou ? decolagemPeloSinal_(v, agora) : null;
  if (sinal && sinal.matricula) v.matricula = sinal.matricula;
  if (sinal && sinal.modelo && !v.aeronave) v.aeronave = sinal.modelo;
  if ((sinal || (f.decolou && (f.real_partida || f.chegou || agora - saida > 40 * 60000))) && !v.real_partida && h < 1) {
    marcarAprox_(v, 1, !f.real_partida && !f.chegou);
    v.real_partida = f.real_partida || (f.chegou ? '' : sinal ? sinal.quando : new Date(saida).toISOString());
    if (v.real_partida && !f.chegou) {
      var prevC = f.prev_chegada_utc ? ', chegada prevista às ' + hora(f.prev_chegada_utc, v.destino) : '';
      avisos.push(aviso_(v, 'decolou', sinal ? 'decolou por volta das ' + hora(v.real_partida, v.origem) + prevC + '.' : aprox_(v, 1) ? 'já está em voo' + prevC + '.' : 'decolou às ' + hora(v.real_partida, v.origem) + ' (' + dif(v.real_partida, progPartida) + ')' + prevC + '.'));
    }
  }
  // Posição (só no ar).
  v.api_posicao = f.posicao && !f.chegou ? JSON.stringify(f.posicao) : (f.chegou ? '' : str_(v.api_posicao));
  // "Pousou" sem a hora e o avião ainda transmitindo do ar: também é palpite, confere na próxima.
  if (f.chegou && !f.real_chegada && !v.real_chegada && posicaoAoVivo_(v, agora)) f.chegou = false;
  // A API ainda diz "em voo", mas o avião já está taxiando no destino (28/12/2026: chegou 16 min adiantado).
  var chao = !f.chegou && v.real_partida && !v.real_chegada ? pousoPeloSinal_(v, agora) : '';
  if (chao) { f.chegou = true; v.api_posicao = ''; }
  // Pousou.
  if (f.chegou && !v.real_chegada) {
    // Sem a hora do pouso, vale a chegada prevista, marcada como aproximada (28/12/2026: a consulta das 15:04 virou "pousou 15:04"; foi 14:54).
    marcarAprox_(v, 2, !f.real_chegada);
    v.real_chegada = f.real_chegada || chao || new Date(Math.min(agora, Date.parse(f.prev_chegada_utc) || previstoMs_(progChegada, v.chegada, v.api_chegada))).toISOString();
    var extra = [v.api_portao_chegada ? 'portão ' + v.api_portao_chegada : '', v.api_esteira ? 'bagagem na esteira ' + v.api_esteira : ''].filter(Boolean).join(', ');
    avisos.push(aviso_(v, 'pousou', (aprox_(v, 2) ? 'já pousou em ' + v.destino : 'pousou em ' + v.destino + ' às ' + hora(v.real_chegada, v.destino) + ' (' + dif(v.real_chegada, progChegada) + ')') + (extra ? '; ' + extra : '') + '.'));
    if (f.duracao_real) v.duracao = f.duracao_real;
    else if (v.real_partida && !str_(v.real_aprox) && Date.parse(v.real_chegada) > Date.parse(v.real_partida)) v.duracao = Math.round((Date.parse(v.real_chegada) - Date.parse(v.real_partida)) / 60000);
    // Sem esteira ainda: consulta de novo em 15 e 30 min só para ela.
    v.status = v.api_esteira ? 'realizado' : v.status;
    return avisos;
  }
  // Consulta de volta, depois do pouso: esteira apareceu?
  if (v.real_chegada) {
    if (v.api_esteira && !tinhaEsteira) avisos.push(aviso_(v, 'esteira', 'bagagem na esteira ' + v.api_esteira + (v.api_terminal_chegada ? ', terminal ' + v.api_terminal_chegada : '') + '.'));
    if (v.api_esteira || agora - Date.parse(v.real_chegada) > 28 * 60000) v.status = 'realizado';
  }
  return avisos;
}

/** Gatilho de tempo (de hora em hora): percorre os voos futuros. */
/** Hora prevista (local) aplicada ao horário programado em UTC: desloca pela diferença. */
function previstoMs_(utcMs, programada, prevista) {
  var a = minutos_(programada), b = minutos_(prevista);
  if (a === null || b === null) return utcMs;
  var dif = b - a;
  if (dif < -720) dif += 1440; else if (dif > 720) dif -= 1440;
  return utcMs + dif * 60000;
}

/**
 * Conexões das próximas 48 h: com o atraso previsto, ainda dá tempo? Avisa uma vez por nível
 * (apertada, depois perdida), para não repetir a cada rodada.
 */
function conexoesEmRisco_(voos, agora) {
  var p = propsScript_(), avisos = [];
  var ativos = voos.filter(function (v) { return v.status !== 'cancelado' && v.partida_utc && v.chegada_utc; })
    .sort(function (a, b) { return Date.parse(a.partida_utc) - Date.parse(b.partida_utc); });
  for (var i = 0; i < ativos.length - 1; i++) {
    var a = ativos[i], b = ativos[i + 1];
    if (b.origem !== a.destino) continue;
    var chega = Date.parse(a.chegada_utc), sai = Date.parse(b.partida_utc);
    if (sai - chega > 24 * 3600e3 || sai < chega - 3600e3 || sai < agora || chega > agora + 48 * 3600e3) continue;
    var margem = Math.round((previstoMs_(sai, b.partida, b.api_partida) - previstoMs_(chega, a.chegada, a.api_chegada)) / 60000);
    var nivel = margem < 0 ? 'perdida' : margem < 40 ? 'apertada' : '';
    var chave = 'CONEX_' + a.id + '_' + b.id;
    if (!nivel || p.getProperty(chave) === nivel) continue;
    p.setProperty(chave, nivel);
    avisos.push(aviso_(b, 'conexao', nivel === 'perdida'
      ? 'com o atraso do ' + a.voo + ' (chegada prevista ' + (a.api_chegada || a.chegada) + '), a conexão em ' + b.origem + ' não fecha. Fale com a companhia.'
      : 'conexão apertada em ' + b.origem + ': ' + margem + ' min entre a chegada do ' + a.voo + ' e a partida.'));
  }
  return avisos;
}

/**
 * O monitor roda de hora em hora. Perto da decolagem e do pouso isso é pouco: aqui ele marca uma
 * rodada extra para a hora certa (gatilho de uma vez só, apagado na rodada seguinte).
 */
function monitorarPerto() { monitorar(); }

function agendarPerto_(lista, agora) {
  var p = propsScript_(), proxima = 0;
  lista.forEach(function (v) {
    if (v.status === 'cancelado' || v.status === 'realizado' || !(v.real_chegada || pertoMs_(v, agora))) return;
    var t = Date.parse(v.api_proxima);
    if (t > agora && t - agora < 58 * 60000 && (!proxima || t < proxima)) proxima = t;
  });
  if (!proxima && !p.getProperty('PERTO')) return;
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'monitorarPerto') ScriptApp.deleteTrigger(t); });
  if (!proxima) { p.deleteProperty('PERTO'); return; }
  ScriptApp.newTrigger('monitorarPerto').timeBased().after(Math.max(60000, proxima - agora + 5000)).create();
  p.setProperty('PERTO', new Date(proxima).toISOString());
}

function monitorar() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  var avisos = [];
  var agora = Date.now();
  var lista = [];
  var consultados = 0, erros = [], parou = '', lembretes = [];
  try {
    lista = lerVoos_();
    lista.forEach(function (v) {
      if (v.status === 'cancelado' || v.status === 'realizado') return;
      if (agora > chegadaPrevistaMs_(v) + 3 * 3600e3) { v.status = 'realizado'; gravarVoo_(v); return; }
      // Foto pelo AeroDataBox: com ele ativo, voo marcado para muito depois (regra do Aviationstack) é visto já.
      if (fornecedor_() === 'aerodatabox' && v.api_proxima && Date.parse(v.api_proxima) - agora > 8 * 864e5 && !v.api_checado) v.api_proxima = '';
      // Folga de 3 min: o gatilho de hora em hora oscila uns segundos e, por 1 segundo, pulava a rodada inteira.
      if (v.api_proxima && agora < Date.parse(v.api_proxima) - 3 * 60000) return;
      var h = (partidaMs_(v) - agora) / 3600e3;
      if (!podeConsultar_(h)) return;
      if (soPertoDoDia_() && h > 30) { v.api_proxima = new Date(agora + intervaloMs_(h)).toISOString(); gravarVoo_(v); return; }
      try {
        var res = verificarVoo_(v, agora);
        avisos = avisos.concat(res.avisos);
        consultados += 1;
      } catch (e) {
        console.warn('Monitor ' + v.voo + ' ' + v.data + ': ' + e.message);
        erros.push(v.voo + ': ' + e.message);
        if (e.code === 'RATE_LIMITED' || e.code === 'MISCONFIGURED') throw e;
      }
      v.api_proxima = new Date(agora + proximaConsultaMs_(v, agora, etaPeloSinal_(v, agora))).toISOString();
      v.atualizado = agoraIso_();
      gravarVoo_(v);
    });
    avisos = avisos.concat(conexoesEmRisco_(lista, agora));
    try { renovarAcomp_(lista, agora); } catch (e) { console.warn('Link da família: ' + e.message); }
    try { malaNoPouso_(avisos, lista); } catch (e) { console.warn('Mala: ' + e.message); }
  } catch (e) {
    console.warn('Monitor parou: ' + e.message);
    parou = e.message;
  }
  // Lembretes (Lembretes.gs) não dependem da API de voos: rodam mesmo se ela parou.
  try { lembretes = lembretes_(lista, agora); avisos = avisos.concat(lembretes); } catch (e) { console.warn('Lembretes: ' + e.message); erros.push('lembretes: ' + e.message); }
  var vigiados = [];
  if (!parou) {
    try { vigiados = vigia_(lista, agora); avisos = avisos.concat(vigiados); } catch (e) { console.warn('Vigia: ' + e.message); erros.push('vigia: ' + e.message); }
  }
  lock.releaseLock();
  try { agendarPerto_(lista, Date.now()); } catch (e) { console.warn('Rodada extra: ' + e.message); }
  var nAvisos = avisos.length - lembretes.length - vigiados.length;
  var msg = parou ? 'parou: ' + parou
    : (consultados ? plural_(consultados, 'voo consultado', 'voos consultados') + ' na API' : 'nenhum voo para consultar agora')
      + (nAvisos ? ', ' + plural_(nAvisos, 'aviso', 'avisos') : '')
      + (lembretes.length ? ', ' + plural_(lembretes.length, 'lembrete', 'lembretes') : '')
      + (vigiados.length ? ', vigia: ' + plural_(vigiados.length, 'aviso', 'avisos') : '')
      + (erros.length ? '. Erro: ' + erros[0] : '');
  registrarSync_('monitor', !parou && !erros.length, msg, consultados > 0 || avisos.length > 0);
  try { lerPedidos_(); } catch (e) { console.warn('Pedidos: ' + e.message); }
  // Aviso de preço (Passagens.gs): uma busca por semana para cada aviso criado.
  try { avisos = avisos.concat(vigiaPrecos_(agora)); } catch (e) { console.warn('Preços: ' + e.message); }
  try { avisos = avisos.concat(vigiaCambio_(agora)); } catch (e) { console.warn('Câmbio: ' + e.message); }
  if (avisos.length) notificar_(avisos);
  try { testarAoVivo_(); } catch (e) { console.warn('Ao vivo: ' + e.message); }
  // Uma vez por mês, cópia da planilha (Backup.gs). Erro aqui não atrapalha o monitor.
  try { backupMensal_(false); } catch (e) { console.warn('Backup: ' + e.message); }
}

// Página de check-in (abertas e conferidas em 27/12/2026; a Azul bloqueia robô, então vai a página inicial).
var CHECKIN_LINK_ = {
  LA: 'https://www.latamairlines.com/br/pt/check-in', JJ: 'https://www.latamairlines.com/br/pt/check-in',
  G3: 'https://b2c.voegol.com.br/check-in', AD: 'https://www.voeazul.com.br',
};

/**
 * Texto do e-mail: a mesma mensagem do app, com o nome das cidades ("Porto Alegre (POA)") e, no aviso
 * de check-in, o link da companhia. Na planilha e no app a mensagem segue curta, só com os códigos.
 */
function textoEmail_(avisos) {
  var base = {};
  if (avisos.some(function (a) { return /[A-Z]{3} → [A-Z]{3}/.test(a.mensagem); })) {
    try {
      var r = UrlFetchApp.fetch(APP_URL + 'data/aeroportos.json', { muteHttpExceptions: true });
      if (r.getResponseCode() === 200) base = JSON.parse(r.getContentText()) || {};
    } catch (e) { console.warn('Cidades do e-mail: ' + e); } // sem os nomes, vai com os códigos
  }
  var nome = function (cod) { return base[cod] && base[cod][1] ? base[cod][1] + ' (' + cod + ')' : cod; };
  var escrever = function (txt, a) {
    var rota = {};
    txt = txt.replace(/\b([A-Z]{3}) → ([A-Z]{3})\b/g, function (t, x, y) { rota[x] = rota[y] = 1; return nome(x) + ' → ' + nome(y); })
      // "sai de POA", "pousou em GRU": só os aeroportos da rota, para não trocar outra sigla.
      .replace(/\b(de|em) ([A-Z]{3})\b/g, function (t, p, cod) { return rota[cod] ? p + ' ' + nome(cod) : t; });
    var cia = str_(a.voo).slice(0, 2), link = a.tipo === 'checkin' && CHECKIN_LINK_[cia];
    return txt + (link ? '\nFazer o check-in na ' + NOMES_CIA_[cia] + ': ' + link : '');
  };
  // Vários avisos do mesmo voo: a rota e a data aparecem uma vez só, no título do grupo.
  var grupos = [];
  avisos.forEach(function (a) {
    var m = /^([A-Z]{3} → [A-Z]{3}, \d\d\/\d\d): ([\s\S]+)$/.exec(str_(a.mensagem));
    var k = m && a.id ? a.id + m[1] : '', g = k && grupos.filter(function (x) { return x.k === k; })[0];
    if (!g) grupos.push(g = { k: k, rota: m && m[1], itens: [] });
    g.itens.push({ a: a, texto: m ? m[2] : '' });
  });
  return grupos.map(function (g) {
    var a = g.itens[0].a, voo = a.voo ? a.voo + ' · ' : '';
    if (g.itens.length === 1) return voo + escrever(str_(a.mensagem), a);
    return voo + escrever(g.rota, {}) + '\n' + g.itens.map(function (i) {
      return '• ' + escrever(g.rota + ': ' + i.texto, i.a).slice(escrever(g.rota, {}).length + 2);
    }).join('\n');
  }).join('\n\n');
}

var ASSUNTOS_ = { cancelado: 'cancelado', horario: 'horário mudou', atraso: 'atrasado', portao: 'portão', desviado: 'desviado', sumiu: 'conferir', email: 'e-mail da companhia', conexao: 'conexão em risco', decolou: 'decolou', pousou: 'pousou', esteira: 'esteira da bagagem', checkin: 'check-in aberto', saida: 'hora de ir para o aeroporto', resumo: 'resumo da viagem', importado: 'voo novo do e-mail', completado: 'histórico completado', preco: 'passagem no preço que você queria', cambio: 'câmbio no valor que você queria' };

/** Assunto que já diz o que houve: "LA 3165: portão 122 e check-in aberto". Remetente já é "Meus Voos". */
function assuntoEmail_(avisos) {
  var voos = [], partes = [];
  avisos.forEach(function (a) {
    if (voos.indexOf(str_(a.voo)) < 0) voos.push(str_(a.voo));
    var n = a.tipo === 'portao' ? /portão (?:de embarque |mudou de \S+ para )([A-Z0-9]+)/.exec(str_(a.mensagem)) : a.tipo === 'esteira' ? /esteira ([A-Z0-9]+)/.exec(str_(a.mensagem)) : null;
    var p = n ? (a.tipo === 'portao' ? 'portão ' : 'esteira ') + n[1] : ASSUNTOS_[a.tipo] || 'aviso';
    if (partes.indexOf(p) < 0) partes.push(p);
  });
  var junta = function (l) { return l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' e ' + l[l.length - 1]; };
  if (voos.length === 1) return (voos[0] || 'Meus Voos') + ': ' + (partes.length > 3 ? partes.slice(0, 2).join(', ') + ' e mais ' + (partes.length - 2) : junta(partes));
  voos = voos.filter(String);
  return (voos.length > 1 && voos.length < 4 ? junta(voos) : 'Meus Voos') + ': ' + avisos.length + ' avisos';
}

/** Grava os avisos, manda um e-mail com todos e uma notificação (sem conteúdo) aos aparelhos. */
function notificar_(avisos) {
  registrarAvisos_(avisos);
  try {
    var p = propsScript_();
    var para = p.getProperty('ALERT_EMAIL') || allowedEmails_()[0];
    var assunto = assuntoEmail_(avisos);
    var corpo = textoEmail_(avisos)
      + '\n\nAbrir o app: ' + APP_URL + (avisos.every(function (a) { return a.tipo === 'preco'; }) ? '#/passagens' : '#/proximos');
    MailApp.sendEmail({ to: para, subject: assunto, body: corpo, name: 'Meus Voos' });
    registrarSync_('email', true, 'enviado: ' + assunto.replace(/^Meus Voos: /, ''), true);
  } catch (e) {
    console.warn('E-mail não enviado: ' + e);
    registrarSync_('email', false, 'não enviado: ' + e.message);
  }
  try { enviarPush_(lerAssinaturas_()); } catch (e) { console.warn('Push não enviado: ' + e); registrarSync_('push', false, e.message); }
}
