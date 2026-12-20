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
      var m = lerMensagem_(id);
      var assunto = m.assunto.slice(0, 120);
      var dom = (/@([\w.-]+)/.exec(m.de) || [])[1] || '';
      var cia = ciaDoDominio_(dom);
      var numeros = numerosDeVoo_(assunto + '\n' + m.texto.slice(0, 30000));
      var achados = futuros.filter(function (v) { return numeros[v.voo]; });
      if (achados.length) {
        achados.forEach(function (v) {
          avisos.push(aviso_(v, 'email', 'e-mail da ' + cia + ' sobre este voo ("' + assunto + '"). Pode ser mudança ou cancelamento: confira.', 'email'));
          if (v.status === 'programado') { v.status = 'verificar'; v.atualizado = agoraIso_(); gravarVoo_(v); }
        });
      } else if (futuros.length) {
        avisos.push({ quando: agoraIso_(), id: '', voo: cia, tipo: 'email', fonte: 'email', mensagem: 'e-mail sobre alteração de voo: "' + assunto + '". Não achei o número do voo; confira se é um dos seus.' });
      }
    });
    p.setProperty('GMAIL_VISTOS', JSON.stringify(vistos.slice(-300)));
  } finally {
    lock.releaseLock();
  }
  if (avisos.length) notificar_(avisos);
}

/** Assunto, remetente e texto de um e-mail (Gmail API, só leitura). O texto não é guardado. */
function lerMensagem_(id) {
  var m = Gmail.Users.Messages.get('me', id, { format: 'full' });
  var cab = {};
  ((m.payload && m.payload.headers) || []).forEach(function (h) { cab[str_(h.name).toLowerCase()] = str_(h.value); });
  var partes = [];
  (function andar(pt) {
    if (!pt) return;
    if (pt.body && pt.body.data && /^text\/(plain|html)/.test(str_(pt.mimeType))) {
      var bytes = typeof pt.body.data === 'string' ? Utilities.base64DecodeWebSafe(pt.body.data) : pt.body.data;
      var txt = Utilities.newBlob(bytes).getDataAsString('UTF-8');
      partes.push(/html/.test(pt.mimeType) ? txt.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ') : txt);
    }
    (pt.parts || []).forEach(andar);
  })(m.payload);
  return { assunto: cab.subject || '', de: cab.from || '', texto: partes.join('\n') || str_(m.snippet) };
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
