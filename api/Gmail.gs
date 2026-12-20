/**
 * Leitura dos e-mails das companhias aéreas (Gmail API, escopo só leitura, gatilho a cada 6 h).
 * É por e-mail que a companhia avisa mudança de malha e cancelamento com meses de antecedência,
 * antes de qualquer API de voos ter o dado. O script procura e-mails de alteração das companhias
 * nos últimos dias, encontra números de voo e, se baterem com um voo futuro, marca "Conferir" e avisa.
 *
 * Privacidade: o corpo do e-mail nunca é guardado. Só o assunto (cortado) vai para o aviso.
 * Desligar: propriedade GMAIL_MONITOR = 0.
 */

var DOMINIOS_CIAS_ = {
  'latam.com': 'LATAM', 'latamairlines.com': 'LATAM', 'info.latam.com': 'LATAM', 'voegol.com.br': 'GOL', 'voeazul.com.br': 'Azul',
  'flytap.com': 'TAP', 'tap.pt': 'TAP', 'copaair.com': 'Copa', 'aerolineas.com.ar': 'Aerolíneas', 'jetsmart.com': 'JetSMART',
  'skyairline.com': 'Sky', 'avianca.com': 'Avianca', 'aa.com': 'American', 'united.com': 'United', 'delta.com': 'Delta',
  'iberia.com': 'Iberia', 'airfrance.fr': 'Air France', 'klm.com': 'KLM', 'ita-airways.com': 'ITA Airways', 'aireuropa.com': 'Air Europa',
  'lufthansa.com': 'Lufthansa', 'emirates.com': 'Emirates', 'qatarairways.com': 'Qatar', 'turkishairlines.com': 'Turkish',
};
var PALAVRAS_MUDANCA_ = '(alteração OR alteracao OR alterado OR alterada OR cancelado OR cancelada OR cancelamento OR reacomodação OR reacomodacao OR mudança OR mudanca OR "novo horário" OR "schedule change" OR cancelled OR canceled OR "cambio de itinerario" OR cancelación OR "flight change")';

function lerEmails() {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('GMAIL_MONITOR') === '0') return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  var avisos = [];
  var lidos = 0;
  try {
    var q = 'newer_than:3d from:(' + Object.keys(DOMINIOS_CIAS_).join(' OR ') + ') ' + PALAVRAS_MUDANCA_;
    var vistos = [];
    try { vistos = JSON.parse(p.getProperty('GMAIL_VISTOS') || '[]'); } catch (e) { vistos = []; }
    var agora = Date.now();
    var futuros = lerVoos_().filter(function (v) { return v.status !== 'realizado' && chegadaMs_(v) > agora - 6 * 3600e3; });
    var lista = Gmail.Users.Messages.list('me', { q: q, maxResults: 25 });
    (lista.messages || []).forEach(function (ref) {
      var id = ref.id;
      if (vistos.indexOf(id) >= 0) return;
      vistos.push(id);
      lidos += 1;
      var m = lerMensagem_(id);
      var assunto = m.assunto.slice(0, 120);
      var dom = (/@([\w.-]+)/.exec(m.de) || [])[1] || '';
      var cia = ciaDoDominio_(dom);
      var numeros = numerosDeVoo_(assunto + '\n' + m.texto.slice(0, 30000));
      var achados = futuros.filter(function (v) { return numeros[v.voo]; });
      if (achados.length) {
        var cancelou = CANCELAMENTO_.test(assunto + ' ' + m.texto.slice(0, 3000));
        achados.forEach(function (v) {
          var novo = vooNovoNoEmail_(v, m.texto, futuros);
          avisos.push(aviso_(v, cancelou ? 'cancelado' : 'email', 'e-mail da ' + cia + ' sobre este voo ("' + assunto + '"). '
            + (cancelou ? 'Fala em cancelamento: veja com a companhia o voo novo e edite este voo no app.' : 'Pode ser mudança ou cancelamento: confira.')
            + (novo ? ' O e-mail cita ' + novo + ': pode ser o voo novo.' : ''), 'email'));
          if (v.status === 'programado') { v.status = 'verificar'; v.atualizado = agoraIso_(); gravarVoo_(v); }
        });
      } else if (futuros.length) {
        avisos.push({ quando: agoraIso_(), id: '', voo: cia, tipo: 'email', fonte: 'email', mensagem: 'e-mail sobre alteração de voo: "' + assunto + '". Não achei o número do voo; confira se é um dos seus.' });
      }
    });
    p.setProperty('GMAIL_VISTOS', JSON.stringify(vistos.slice(-300)));
    registrarSync_('gmail', true, lidos ? plural_(lidos, 'e-mail de alteração lido', 'e-mails de alteração lidos') + (avisos.length ? ', ' + plural_(avisos.length, 'aviso', 'avisos') : '') : 'nenhum e-mail de alteração novo', lidos > 0);
  } catch (e) {
    console.warn('Gmail: ' + e.message);
    registrarSync_('gmail', false, e.message);
  }
  // Reservas novas (Reservas.gs): cadastra voos e completa o histórico.
  try { avisos = avisos.concat(importarReservas_()); } catch (e) { console.warn('Importar reservas: ' + e.message); registrarSync_('reservas', false, e.message); }
  lock.releaseLock();
  if (avisos.length) notificar_(avisos);
}

/**
 * Num e-mail de alteração ou cancelamento, outro voo na mesma rota (ou saindo do mesmo lugar)
 * em até 2 dias costuma ser a reacomodação: "LA 9002 (12/03, GRU → POA, 22:50)".
 */
function vooNovoNoEmail_(v, texto, meus) {
  var trechos = trechosDoTexto_(limparTextoEmail_(texto)).filter(function (t) {
    if (t.voo === v.voo) return false;
    if (meus.some(function (w) { return w.voo === t.voo && w.data === t.data; })) return false;
    if (Math.abs(diasEntre_(v.data, t.data)) > 2) return false;
    return t.origem === v.origem || (!t.origem && !t.destino);
  });
  return trechos.slice(0, 2).map(function (t) {
    return t.voo + ' (' + dataBr_(t.data) + (t.origem && t.destino ? ', ' + t.origem + ' → ' + t.destino : '') + (t.partida ? ', ' + t.partida : '') + ')';
  }).join(' e ');
}

/** Assunto, remetente e texto de um e-mail (Gmail API, só leitura). O texto não é guardado. */
function lerMensagem_(id) {
  var m = Gmail.Users.Messages.get('me', id, { format: 'full' });
  var cab = {};
  ((m.payload && m.payload.headers) || []).forEach(function (h) { cab[str_(h.name).toLowerCase()] = str_(h.value); });
  var texto = [], html = [];
  (function andar(pt) {
    if (!pt) return;
    if (pt.body && pt.body.data && /^text\/(plain|html)/.test(str_(pt.mimeType))) {
      var bytes = typeof pt.body.data === 'string' ? Utilities.base64DecodeWebSafe(pt.body.data) : pt.body.data;
      var txt = Utilities.newBlob(bytes).getDataAsString('UTF-8');
      (/html/.test(pt.mimeType) ? html : texto).push(/html/.test(pt.mimeType) ? htmlParaTexto_(txt) : txt);
    }
    (pt.parts || []).forEach(andar);
  })(m.payload);
  // Texto simples quando ele tem conteúdo; senão o HTML convertido (algumas companhias mandam o texto quase vazio).
  var simples = texto.join('\n'), convertido = html.join('\n');
  var corpo = simples.replace(/\s+/g, '').length >= 300 || !convertido ? simples : convertido;
  return { assunto: cab.subject || '', de: cab.from || '', texto: corpo || str_(m.snippet) };
}

/** HTML de e-mail → texto com quebras de linha onde havia blocos. */
function htmlParaTexto_(h) {
  var ent = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
    atilde: 'ã', otilde: 'õ', acirc: 'â', ecirc: 'ê', ocirc: 'ô', ccedil: 'ç', agrave: 'à', Aacute: 'Á', Eacute: 'É', Ccedil: 'Ç', Atilde: 'Ã' };
  return str_(h)
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|td|th|li|h\d|table|section)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(Number(n)); })
    .replace(/&#x([0-9a-f]+);/gi, function (_, n) { return String.fromCharCode(parseInt(n, 16)); })
    .replace(/&([a-z]+);/gi, function (x, n) { return ent[n] !== undefined ? ent[n] : x; })
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n');
}

function ciaDoDominio_(dom) {
  var d = str_(dom).toLowerCase();
  var k = Object.keys(DOMINIOS_CIAS_).filter(function (x) { return d === x || d.slice(-(x.length + 1)) === '.' + x; })[0];
  return k ? DOMINIOS_CIAS_[k] : 'companhia';
}

/** "LA9001", "LA 9001", "LA-9001", "LA09001" → { 'LA 9001': true } */
function numerosDeVoo_(texto) {
  var out = {};
  var re = /\b([A-Z][A-Z0-9]|[0-9][A-Z])\s?-?\s?0*(\d{1,4})\b/g;
  var m;
  while ((m = re.exec(texto)) !== null) out[m[1] + ' ' + m[2]] = true;
  return out;
}
