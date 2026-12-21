/**
 * Agenda: os voos como calendário (iCalendar), para assinar no iPhone, Mac ou Google Agenda.
 * O endereço é o da API com ?cal=<token>. O token é aleatório, fica só nas propriedades do
 * script e o app mostra o link só para quem entrou. Quem tiver o link vê os voos (como no
 * "endereço secreto" do Google Agenda); "Trocar link" no app gera outro e o antigo para de valer.
 * Vão para a agenda: número, rota, horários, localizador e quem viaja. Cancelados ficam de fora.
 */

function tokenAgenda_(novo) {
  var p = PropertiesService.getScriptProperties();
  var tok = p.getProperty('CAL_TOKEN');
  if (!tok || novo) {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Date.now() + Math.random());
    tok = bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('').slice(0, 32);
    p.setProperty('CAL_TOKEN', tok);
  }
  return tok;
}

function handleAgendaLink_(params, email) {
  var novo = params && params.novo === true;
  if (novo) audit_(email, 'agenda.trocar', 'Link da agenda trocado');
  return { token: tokenAgenda_(novo) };
}

function mesmoToken_(a, b) {
  a = str_(a); b = str_(b);
  if (!a || a.length !== b.length) return false;
  var d = 0;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** GET ?cal=<token> → calendário. Qualquer outro GET: erro sem detalhe. */
function agendaGet_(token) {
  rateLimit_('cal', 60);
  var certo = PropertiesService.getScriptProperties().getProperty('CAL_TOKEN');
  if (!certo || !mesmoToken_(token, certo)) {
    suspeita_('link', 'agenda');
    return ContentService.createTextOutput('Not found').setMimeType(ContentService.MimeType.TEXT);
  }
  var voos = lerVoos_();
  var ics = montarIcs_(voos, Date.now());
  registrarSync_('agenda', true, 'calendário lido (' + plural_(voos.filter(function (v) { return v.status !== 'cancelado'; }).length, 'voo', 'voos') + ')', false);
  return ContentService.createTextOutput(ics).setMimeType(ContentService.MimeType.ICAL);
}

function icsTexto_(s) {
  return str_(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Linhas de no máximo 75 bytes, como pede o padrão (continuação começa com espaço). */
function icsDobrar_(linha) {
  var out = [], atual = '', bytes = 0;
  for (var i = 0; i < linha.length; i++) {
    var ch = linha.charAt(i);
    var cp = linha.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < linha.length) { ch += linha.charAt(++i); }
    var n = unescape(encodeURIComponent(ch)).length;
    if (bytes + n > (out.length ? 74 : 75)) { out.push(atual); atual = ''; bytes = 0; }
    atual += ch; bytes += n;
  }
  out.push(atual);
  return out.join('\r\n ');
}

function icsData_(ms) { return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }

function montarIcs_(voos, agora) {
  var l = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Meus Voos//PT-BR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:Meus Voos', 'X-WR-TIMEZONE:' + TZ, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  var stamp = icsData_(agora);
  voos.filter(function (v) { return v.status !== 'cancelado' && v.data; }).forEach(function (v) {
    var ini = Date.parse(v.partida_utc) || (v.partida ? Date.parse(utcLocal_(v.data, v.partida, fusoDe_(v.origem))) : 0);
    var fim = Date.parse(v.chegada_utc) || (ini && Number(v.duracao) ? ini + Number(v.duracao) * 60000 : 0)
      || (v.chegada ? Date.parse(utcLocal_(somarDias_(v.data, Number(v.dias) || 0), v.chegada, fusoDe_(v.destino))) : 0);
    if (ini && (!fim || fim <= ini)) fim = ini + 2 * 3600e3;
    var desc = [
      v.voo + ' · ' + v.origem + (v.partida ? ' ' + v.partida : '') + ' → ' + v.destino + (v.chegada ? ' ' + v.chegada : '') + ' (hora local)',
      v.reserva ? 'Localizador: ' + v.reserva : '',
      v.assento ? 'Assento: ' + v.assento : '',
      v.quem ? 'Quem: ' + str_(v.quem).replace(/, ([^,]*)$/, ' e $1') : '',
      APP_URL + '#/voo/' + encodeURIComponent(v.id),
    ].filter(Boolean).join('\n');
    l.push('BEGIN:VEVENT', 'UID:' + v.id + '@meusvoos', 'DTSTAMP:' + stamp);
    if (ini) l.push('DTSTART:' + icsData_(ini), 'DTEND:' + icsData_(fim));
    else l.push('DTSTART;VALUE=DATE:' + v.data.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + somarDias_(v.data, 1).replace(/-/g, ''));
    l.push('SUMMARY:' + icsTexto_('✈ ' + v.voo + ' ' + v.origem + ' → ' + v.destino),
      'LOCATION:' + icsTexto_(v.origem + (v.api_terminal ? ' · terminal ' + v.api_terminal : '')),
      'DESCRIPTION:' + icsTexto_(desc),
      'URL:' + APP_URL + '#/voo/' + encodeURIComponent(v.id),
      'TRANSP:OPAQUE', 'END:VEVENT');
  });
  l.push('END:VCALENDAR');
  return l.map(icsDobrar_).join('\r\n') + '\r\n';
}
