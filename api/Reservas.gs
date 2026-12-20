/**
 * Reservas novas pelo Gmail: lê confirmações de companhias e agências (e e-mails encaminhados,
 * ou com o rótulo "meusvoos") e cadastra os voos sozinho. Roda junto com lerEmails (a cada 6 h).
 *
 * O que faz com cada trecho achado no e-mail (número + data, e quando der horários e aeroportos):
 *  - voo futuro que não está na planilha: cadastra como Programado (fonte "gmail") e avisa;
 *  - voo que já está: só completa o que estiver vazio;
 *  - voo passado: completa o número de um trecho antigo sem número (mesma rota, ±1 dia).
 *    É assim que e-mails antigos encaminhados (por exemplo por outra pessoa da casa) completam o histórico.
 * E-mails de cancelamento e alteração ficam com lerEmails, que avisa e não cadastra.
 *
 * Privacidade: o corpo do e-mail nunca é guardado. Na planilha vão só os dados do voo, o
 * localizador (quando aparece) e o assunto cortado na nota. Preço, documentos e pagamento, nunca.
 * Desligar: propriedade GMAIL_IMPORTAR = 0.
 */

var AGENCIAS_ = ['decolar.com', 'zupper.com.br', '123milhas.com', 'maxmilhas.com.br', 'smiles.com.br', 'cvc.com.br',
  'submarinoviagens.com.br', 'viajanet.com.br', 'expedia.com', 'booking.com', 'kiwi.com', 'edestinos.com.br', 'latampass.com'];
var PALAVRAS_RESERVA_ = '(reserva OR localizador OR "cartão de embarque" OR itinerário OR itinerario OR "e-ticket" OR bilhete OR booking'
  + ' OR confirmação OR confirmacao OR pedido OR emitido OR emissão OR "check-in" OR "boarding pass" OR "sua viagem" OR "your trip")';
var CANCELAMENTO_ = /cancelad|cancelamento|cancelled|canceled|cancelaci/i;

// Companhias aceitas no número do voo (evita confundir "CPF 123" com voo).
var CIAS_EMAIL_ = ['LA', 'JJ', 'G3', 'AD', '2Z', 'O6', 'H2', 'JA', 'XL', '4M', 'AV', 'TP', 'CM', 'AR', 'UX', 'IB', 'AF', 'KL', 'AZ',
  'LH', 'LX', 'EK', 'QR', 'TK', 'AA', 'UA', 'DL', 'BA', 'AC', 'AM', 'ET', 'SA', 'DM', 'WJ', 'P9', 'VY', 'FR', 'U2', 'B6', 'NK', 'F9'];
var MESES_ = { jan: 1, fev: 2, feb: 2, mar: 3, abr: 4, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, set: 9, sep: 9,
  out: 10, oct: 10, nov: 11, dez: 12, dec: 12, ene: 1, dic: 12 };
// Siglas em maiúsculas que existem como aeroporto mas aparecem como palavra nos e-mails.
var NAO_AEROPORTO_ = { IDA: 1, GOL: 1, TAP: 1, CIA: 1, VIA: 1, PIX: 1, CPF: 1, USD: 1, BRL: 1, EUR: 1, SAO: 1, LAS: 1, DEL: 1, THE: 1, AND: 1, VOO: 1, SEU: 1, SUA: 1 };

function importarReservas_() {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('GMAIL_IMPORTAR') === '0') return [];
  var janela = p.getProperty('GMAIL_IMPORT_DESDE') ? '8d' : '30d';
  var dominios = Object.keys(DOMINIOS_CIAS_).concat(AGENCIAS_);
  var consultas = [
    'newer_than:' + janela + ' from:(' + dominios.join(' OR ') + ') ' + PALAVRAS_RESERVA_,
    'newer_than:' + janela + ' subject:(fwd OR enc OR fw OR encaminhada) ' + PALAVRAS_RESERVA_,
    'label:meusvoos',
  ];
  var vistos = [];
  try { vistos = JSON.parse(p.getProperty('GMAIL_IMPORT_VISTOS') || '[]'); } catch (e) { vistos = []; }
  var ids = [];
  consultas.forEach(function (q) {
    var r = Gmail.Users.Messages.list('me', { q: q, maxResults: 30 });
    (r.messages || []).forEach(function (m) { if (ids.indexOf(m.id) < 0 && vistos.indexOf(m.id) < 0) ids.push(m.id); });
  });
  var avisos = [];
  if (ids.length) {
    var voos = lerVoos_();
    var conhecidos = viajantes_(voos);
    ids.slice(0, 40).forEach(function (id) {
      vistos.push(id);
      try {
        var m = lerMensagem_(id);
        if (CANCELAMENTO_.test(m.assunto)) return;
        avisos = avisos.concat(importarTexto_(m.assunto, m.texto, voos, conhecidos));
      } catch (e) {
        console.warn('Reserva ' + id + ': ' + e.message);
      }
    });
  }
  p.setProperty('GMAIL_IMPORT_VISTOS', JSON.stringify(vistos.slice(-400)));
  var novos = avisos.filter(function (a) { return a.tipo === 'importado'; }).length;
  var completos = avisos.filter(function (a) { return a.tipo === 'completado'; }).length;
  registrarSync_('reservas', true, ids.length
    ? plural_(Math.min(ids.length, 40), 'e-mail lido', 'e-mails lidos') + (novos ? ', ' + plural_(novos, 'voo novo', 'voos novos') : '')
      + (completos ? ', ' + plural_(completos, 'voo completado', 'voos completados') : '') + (!novos && !completos ? ', nada novo' : '')
    : 'nenhuma reserva nova', novos + completos > 0);
  p.setProperty('GMAIL_IMPORT_DESDE', p.getProperty('GMAIL_IMPORT_DESDE') || agoraIso_());
  p.setProperty('GMAIL_IMPORT_ULTIMO', agoraIso_());
  return avisos;
}

/** Aplica os trechos de um e-mail na planilha. Devolve os avisos. */
function importarTexto_(assunto, texto, voos, conhecidos) {
  var limpo = limparTextoEmail_(texto);
  var trechos = trechosDoTexto_(limpo);
  if (!trechos.length) return [];
  var reserva = localizadorDoTexto_(limpo);
  var quem = pessoasNoTexto_(assunto + '\n' + limpo, conhecidos);
  var origemTxt = '«' + str_(assunto).replace(/^(fwd?|enc|fw)\s*:\s*/i, '').slice(0, 60) + '»';
  var avisos = [];
  trechos.forEach(function (t) {
    var a = aplicarTrecho_(t, voos, { reserva: reserva, quem: quem, origem: origemTxt });
    if (a) avisos.push(a);
  });
  return avisos;
}

function aplicarTrecho_(t, voos, extra) {
  var hoje = hojeIso_();
  var igual = voos.filter(function (v) { return v.voo === t.voo && v.data === t.data; })[0];
  if (igual) {
    var mudou = false;
    ['origem', 'destino', 'partida', 'chegada'].forEach(function (k) { if (!igual[k] && t[k]) { igual[k] = t[k]; mudou = true; } });
    if (!igual.reserva && extra.reserva) { igual.reserva = extra.reserva; mudou = true; }
    if (mudou) { igual.atualizado = agoraIso_(); gravarVoo_(igual); }
    return null;
  }
  var mesmaRota = function (v) { return Math.abs(diasEntre_(v.data, t.data)) <= 1 && v.origem === t.origem && v.destino === t.destino; };

  if (t.data < hoje) {
    if (!t.origem || !t.destino) return null;
    // Trecho antigo sem número ("AD", "LA" ou vazio), mesma rota e companhia: completa.
    var lacuna = voos.filter(function (v) {
      return mesmaRota(v) && !/\d/.test(v.voo) && (!v.voo || v.voo.slice(0, 2) === t.voo.slice(0, 2));
    })[0];
    if (lacuna) {
      var antes = lacuna.data;
      lacuna.voo = t.voo;
      lacuna.data = t.data;
      if (!lacuna.partida && t.partida) lacuna.partida = t.partida;
      if (!lacuna.chegada && t.chegada) lacuna.chegada = t.chegada;
      if (!lacuna.reserva && extra.reserva) lacuna.reserva = extra.reserva;
      lacuna.notas = (str_(lacuna.notas) + '; número' + (antes !== t.data ? ' e data' : '') + ' pelo e-mail ' + extra.origem).replace(/^; /, '').slice(0, 500);
      lacuna.atualizado = agoraIso_();
      gravarVoo_(lacuna);
      return aviso_(lacuna, 'completado', 'número do voo completado pelo e-mail ' + extra.origem + '.', 'email');
    }
    if (voos.some(mesmaRota)) return null; // já existe com outro número: não duplica
    return criarDoEmail_(t, voos, extra, 'realizado');
  }

  var outro = voos.filter(function (v) { return mesmaRota(v) && v.data === t.data && v.status !== 'cancelado'; })[0];
  if (outro) {
    return aviso_(outro, 'email', 'o e-mail ' + extra.origem + ' cita o voo ' + t.voo + ' nesta rota e dia; aqui está ' + outro.voo + '. Confira se mudou.', 'email');
  }
  return criarDoEmail_(t, voos, extra, 'programado');
}

function criarDoEmail_(t, voos, extra, status) {
  var e = {
    voo: t.voo, data: t.data, origem: t.origem, destino: t.destino, partida: t.partida, chegada: t.chegada,
    reserva: extra.reserva, quem: extra.quem, status: status, fonte: 'gmail',
    notas: 'Importado do e-mail ' + extra.origem + ': confira',
  };
  var v = validarVoo_(e, null);
  // Faltou rota ou horário num voo futuro: tenta a API de voos (horário de costume).
  if (status === 'programado' && (!v.origem || !v.destino || !v.partida)) {
    try {
      if (podeConsultar_((Date.parse(v.data + 'T12:00:00Z') - Date.now()) / 3600e3)) {
        var r = consultarApi_(v.voo, v.data, { modelo: true });
        var f = r.encontrado ? escolherTrecho_(r.voos, v) : null;
        if (f) completarDe_(v, f);
      }
    } catch (err) { console.warn('API no e-mail: ' + err.message); }
  }
  if (!v.origem || !v.destino) {
    return { quando: agoraIso_(), id: '', voo: v.voo, tipo: 'email', fonte: 'email',
      mensagem: dataBr_(v.data) + ': achei este voo no e-mail ' + extra.origem + ', mas não a rota. Cadastre no app.' };
  }
  horariosUtc_(v);
  v.id = Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  v.criado = agoraIso_();
  v.atualizado = v.criado;
  gravarVoo_(v);
  voos.push(v);
  return aviso_(v, status === 'programado' ? 'importado' : 'completado',
    (status === 'programado' ? 'voo novo cadastrado pelo e-mail ' : 'voo antigo achado no e-mail ') + extra.origem
    + (v.partida ? ', sai ' + v.partida : '') + '. Confira no app.', 'email');
}

/** Com hora local e fuso dos aeroportos: UTC, dia de chegada e duração. */
function horariosUtc_(v) {
  if (!v.partida_utc && v.partida) v.partida_utc = utcLocal_(v.data, v.partida, fusoDe_(v.origem));
  if (!v.chegada_utc && v.chegada && v.partida_utc) {
    for (var d = 0; d <= 2; d++) {
      var c = utcLocal_(somarDias_(v.data, d), v.chegada, fusoDe_(v.destino));
      if (c && Date.parse(c) > Date.parse(v.partida_utc)) { v.chegada_utc = c; v.dias = d; break; }
    }
  }
  if (!v.duracao && v.partida_utc && v.chegada_utc) v.duracao = duracaoUtc_(v.partida_utc, v.chegada_utc);
}

function somarDias_(iso, n) {
  var d = new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400e3);
  return d.toISOString().slice(0, 10);
}

// ---------- Leitura do texto ----------

/** Tira cabeçalhos de encaminhamento (a data do encaminhamento não é data de voo). */
function limparTextoEmail_(texto) {
  return str_(texto)
    .replace(/^[ \t>]*(De|From|Data|Date|Enviado|Sent|Assunto|Subject|Para|To|Cc)\s*:.*$/gim, ' ')
    .replace(/-{3,}\s*(Mensagem encaminhada|Forwarded message|Mensaje reenviado)\s*-{3,}/gi, ' ')
    .replace(/\r/g, '');
}

function tokens_(texto, re, fn) {
  var out = [], m;
  re.lastIndex = 0;
  while ((m = re.exec(texto)) !== null) {
    var x = fn(m);
    if (x) { x.pos = m.index; x.fim = m.index + m[0].length; out.push(x); }
    if (m[0].length === 0) re.lastIndex++;
  }
  return out;
}

function contexto_(texto, pos, n) { return texto.slice(Math.max(0, pos - n), pos).toLowerCase(); }

function isoData_(a, m, d) {
  a = Number(a); m = Number(m); d = Number(d);
  if (a < 100) a += 2000;
  if (!(a >= 2000 && a <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return '';
  return a + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
}

function mesDe_(nome) {
  var k = str_(nome).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').slice(0, 3);
  return MESES_[k] || 0;
}

/** Datas do texto, sem as de emissão, compra, pagamento, nascimento e validade. */
function datasDoTexto_(t) {
  var ruins = /(emiti|emissao|emissão|compra|pedido em|pagamento|pago em|nascimento|validade|vencimento|expira|realizad|enviad|criad|issued|purchase|birth|expir)[\s\S]{0,30}$/;
  var lista = []
    .concat(tokens_(t, /\b(\d{1,2})\s*(?:de\s+)?([A-Za-zçÇ]{3,10})\.?\s*(?:de\s+)?(\d{4})\b/g, function (m) {
      var mes = mesDe_(m[2]); return mes ? { iso: isoData_(m[3], mes, m[1]) } : null;
    }))
    .concat(tokens_(t, /\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/g, function (m) {
      var mes = mesDe_(m[1]); return mes ? { iso: isoData_(m[3], mes, m[2]) } : null;
    }))
    .concat(tokens_(t, /\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/g, function (m) { return { iso: isoData_(m[3], m[2], m[1]) }; }))
    .concat(tokens_(t, /\b(\d{4})-(\d{2})-(\d{2})\b/g, function (m) { return { iso: isoData_(m[1], m[2], m[3]) }; }))
    .concat(tokens_(t, /\b(\d{2})([A-Z]{3})(\d{2}|\d{4})\b/g, function (m) { var mes = mesDe_(m[2]); return mes ? { iso: isoData_(m[3], mes, m[1]) } : null; }));
  return lista.filter(function (x) { return x.iso && !ruins.test(contexto_(t, x.pos, 40)); })
    .sort(function (a, b) { return a.pos - b.pos; });
}

/** Horários (13:45, 13h45), sem durações, conexões e esperas. */
function horasDoTexto_(t) {
  return tokens_(t, /\b([01]?\d|2[0-3])(?::|h)([0-5]\d)\b/g, function (m) {
    return { hora: (m[1].length < 2 ? '0' : '') + m[1] + ':' + m[2], h: m[0].indexOf('h') >= 0 };
  }).filter(function (x) {
    var antes = contexto_(t, x.pos, 22), depois = t.slice(x.fim, x.fim + 16).toLowerCase();
    return !/(dura|tempo|total|conex|escala|espera|layover|duration|embarque|boarding|apresenta|check-in|checkin|até as|até às)\W*[^\n]{0,12}$/.test(antes)
      && !/^[ \t]*(de\s+|of\s+)?(conex|escala|espera|layover|min|de voo)/.test(depois);
  });
}

function aeroportosDoTexto_(t) {
  return tokens_(t, /(^|[^A-Za-z0-9])([A-Z]{3})(?![A-Za-z0-9])/g, function (m) {
    return !NAO_AEROPORTO_[m[2]] && aeroportoExiste_(m[2]) ? { cod: m[2] } : null;
  }).map(function (x) { x.pos += 1; return x; });
}

/** Trechos de voo de um e-mail: [{ voo, data, partida, chegada, origem, destino }]. */
function trechosDoTexto_(t) {
  var re = new RegExp('\\b(' + CIAS_EMAIL_.join('|') + ')\\s?-?\\s?0*(\\d{1,4})\\b', 'g');
  var nums = tokens_(t, re, function (m) { return { voo: m[1] + ' ' + m[2] }; });
  if (!nums.length) return [];
  var datas = datasDoTexto_(t), horas = horasDoTexto_(t), cods = aeroportosDoTexto_(t);
  var dentro = function (xs, a, b) { return xs.filter(function (x) { return x.pos >= a && x.pos < b; }); };
  var pares = horas.length === 2 * nums.length;
  var out = [];
  nums.forEach(function (n, i) {
    var prev = i > 0 ? nums[i - 1].fim : 0;
    var prox = i < nums.length - 1 ? nums[i + 1].pos : t.length;
    var tr = { voo: n.voo, data: '', partida: '', chegada: '', origem: '', destino: '' };
    var dAntes = dentro(datas, Math.max(0, n.pos - 400), n.pos);
    var dDepois = dentro(datas, n.fim, Math.min(prox, n.fim + 250));
    tr.data = dAntes.length ? dAntes[dAntes.length - 1].iso : dDepois.length ? dDepois[0].iso : '';
    if (pares) {
      // Exatamente dois horários por voo no e-mail: partida e chegada, na ordem.
      tr.partida = horas[2 * i].hora; tr.chegada = horas[2 * i + 1].hora;
    } else {
      var hAntes = dentro(horas, Math.max(prev, n.pos - 120), n.pos);
      var hDepois = dentro(horas, n.fim, Math.min(prox, n.fim + 400));
      if (hAntes.length && hDepois.length < 2) { tr.partida = hAntes[hAntes.length - 1].hora; tr.chegada = hDepois.length ? hDepois[0].hora : ''; }
      else { tr.partida = hDepois.length ? hDepois[0].hora : ''; tr.chegada = hDepois.length > 1 ? hDepois[1].hora : ''; }
    }
    var cDepois = unicos_(dentro(cods, n.fim, Math.min(prox, n.fim + 400)));
    var cAntes = unicos_(dentro(cods, Math.max(prev, n.pos - 300), n.pos));
    var par = cDepois.length >= 2 ? cDepois.slice(0, 2) : cAntes.length >= 2 ? cAntes.slice(-2) : [];
    if (par.length === 2) { tr.origem = par[0]; tr.destino = par[1]; }
    if (tr.data) out.push(tr);
  });
  // O mesmo voo citado duas vezes (resumo e detalhe): junta.
  var porChave = {};
  var final = [];
  out.forEach(function (x) {
    var k = x.voo + '|' + x.data;
    var y = porChave[k];
    if (!y) { porChave[k] = x; final.push(x); return; }
    ['partida', 'chegada', 'origem', 'destino'].forEach(function (c) { if (!y[c] && x[c]) y[c] = x[c]; });
  });
  return final;
}

function unicos_(xs) {
  var out = [];
  xs.forEach(function (x) { if (out[out.length - 1] !== x.cod) out.push(x.cod); });
  return out;
}

/** Localizador de 6 letras/números depois de "localizador", "código da reserva", "PNR"… */
function localizadorDoTexto_(t) {
  var re = /(localizador|c[oó]digo d[ae] reserva|record locator|booking reference|booking code|PNR|reserva)\s*(?:\(es\))?\s*[:#nº°.]*\s*([A-Z0-9]{6})(?![A-Za-z0-9])/gi;
  var achados = {}, m;
  while ((m = re.exec(t)) !== null) {
    var c = m[2].toUpperCase();
    if (/[A-Z]/.test(c) && /^[A-Z0-9]{6}$/.test(m[2])) achados[c] = 1;
  }
  var ks = Object.keys(achados);
  return ks.length === 1 ? ks[0] : '';
}

/** Pessoas já conhecidas na planilha, da mais frequente para a menos. */
function viajantes_(voos) {
  var n = {};
  voos.forEach(function (v) { str_(v.quem).split(',').forEach(function (x) { x = x.trim(); if (x) n[x] = (n[x] || 0) + 1; }); });
  return Object.keys(n).sort(function (a, b) { return n[b] - n[a]; });
}

function semAcento_(s) { return str_(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }

/** Quem viaja: nomes conhecidos citados no e-mail; se diz "2 passageiros", completa com os de sempre. */
function pessoasNoTexto_(t, conhecidos) {
  var txt = semAcento_(t);
  var achados = conhecidos.filter(function (nome) {
    var primeiro = semAcento_(nome).split(' ')[0];
    return primeiro.length > 1 && new RegExp('(^|[^a-z])' + primeiro + '([^a-z]|$)').test(txt);
  });
  var n = /(\d+)\s+(passageiros|adultos|pessoas|passengers|travell?ers|pasajeros)/.exec(txt);
  var total = n ? Number(n[1]) : 0;
  conhecidos.forEach(function (nome) { if (achados.length < total && achados.indexOf(nome) < 0) achados.push(nome); });
  if (!achados.length && conhecidos.length) achados.push(conhecidos[0]);
  return conhecidos.filter(function (nome) { return achados.indexOf(nome) >= 0; }).join(', ');
}
