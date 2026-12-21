/**
 * Apple Watch pelo app Atalhos (sem app nativo, sem custo).
 * Atalho "Meu voo" (3 ações): Obter Conteúdo do URL (?relogio=<token>) › Escolher da Lista › Mostrar Resultado.
 * A resposta é um dicionário { opção: texto }; o Atalhos mostra as opções com a primeira linha do
 * texto como prévia e passa o texto escolhido adiante. O menu é montado aqui, então mudanças
 * aparecem sem mexer no atalho. Opções: Próximo voo, Viagem, Avisos.
 * Atalho "Consultar voo" (2 ações): Obter Conteúdo do URL (?relogio=<token>&q=consultar) › Mostrar
 * Resultado: consulta a API de voos agora para o próximo voo (no máximo a cada 15 min, dentro da cota).
 * Também aceita q=proximo, q=viagem e q=avisos, em texto.
 * O token é aleatório e separado do da agenda; "Trocar endereço" no app invalida o anterior.
 * Quem tiver o endereço vê os voos, como na agenda.
 */

function tokenRelogio_(novo) {
  var p = PropertiesService.getScriptProperties();
  var tok = p.getProperty('RELOGIO_TOKEN');
  if (!tok || novo) {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'relogio' + Utilities.getUuid() + Date.now() + Math.random());
    tok = bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('').slice(0, 32);
    p.setProperty('RELOGIO_TOKEN', tok);
  }
  return tok;
}

/** O app manda o endereço da API (o mesmo que ele usa); o menu monta os links com ele. */
function handleRelogioLink_(params, email) {
  var p = PropertiesService.getScriptProperties();
  var base = str_(params && params.base);
  if (/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(base)) p.setProperty('RELOGIO_BASE', base);
  var novo = params && params.novo === true;
  if (novo) audit_(email, 'relogio.trocar', 'Endereço do relógio trocado');
  return { token: tokenRelogio_(novo) };
}

function relogioGet_(token, q) {
  rateLimit_('relogio', 30);
  var p = PropertiesService.getScriptProperties();
  var certo = p.getProperty('RELOGIO_TOKEN');
  if (!certo || !mesmoToken_(token, certo)) {
    suspeita_('link', 'relogio');
    return ContentService.createTextOutput('Not found').setMimeType(ContentService.MimeType.TEXT);
  }
  var agora = Date.now();
  if (q === 'menu' || !q) {
    var voos = lerVoos_();
    var menu = { 'Próximo voo': proximoTxt_(voos, agora), 'Viagem': viagemTxt_(voos, agora), 'Avisos': avisosTxt_(ultimosAvisos_(3), agora) };
    registrarSync_('relogio', true, 'relógio: menu', false);
    return ContentService.createTextOutput(JSON.stringify(menu)).setMimeType(ContentService.MimeType.JSON);
  }
  var texto;
  if (q === 'viagem') texto = viagemTxt_(lerVoos_(), agora);
  else if (q === 'avisos') texto = avisosTxt_(ultimosAvisos_(3), agora);
  else if (q === 'consultar') texto = consultarRelogio_(agora);
  else texto = proximoTxt_(lerVoos_(), agora);
  registrarSync_('relogio', true, 'relógio: ' + q, false);
  return ContentService.createTextOutput(texto).setMimeType(ContentService.MimeType.TEXT);
}

/** O próximo voo que importa: em voo agora, ou o próximo que ainda não saiu. */
function proximoVoo_(voos, agora) {
  return voos.filter(function (v) { return v.status !== 'realizado' && chegadaMs_(v) > agora; })
    .sort(function (a, b) { return partidaMs_(a) - partidaMs_(b); })[0] || null;
}

function contagem_(ms) {
  var min = Math.round(ms / 60000);
  if (min < 60) return min + ' min';
  var h = Math.floor(min / 60), m = min % 60;
  if (h < 48) return h + ' h' + (m ? ' ' + m + ' min' : '');
  return Math.round(h / 24) + ' dias';
}

var SITUACOES_ = { programado: 'Programado', alterado: 'Horário alterado', atrasado: 'Atrasado', cancelado: 'Cancelado', desviado: 'Desviado', verificar: 'Conferir', realizado: 'Realizado' };

function proximoTxt_(voos, agora) {
  var v = proximoVoo_(voos, agora);
  if (!v) return 'Nenhum voo pela frente.';
  var dep = partidaMs_(v), che = chegadaMs_(v);
  var l = [v.voo + ' · ' + v.origem + ' → ' + v.destino, diaSemana_(v.data) + (v.partida ? ' · ' + v.partida + (v.chegada ? ' → ' + v.chegada : '') : '')];
  var hora = function (iso, cod) { return Utilities.formatDate(new Date(iso), fusoDe_(cod) || TZ, 'HH:mm'); };
  if (v.real_chegada) l.push('Pousou às ' + hora(v.real_chegada, v.destino) + (v.api_esteira ? ' · esteira ' + v.api_esteira : ''));
  else if (v.real_partida) {
    l.push('Decolou às ' + hora(v.real_partida, v.origem) + ' · chega em ' + contagem_(Math.max(0, che - agora)));
    var pos = null;
    try { pos = v.api_posicao ? JSON.parse(v.api_posicao) : null; } catch (e) { pos = null; }
    if (pos && agora - Date.parse(pos.quando) < 2 * 3600e3) l.push('No ar: ' + Math.round(pos.alt).toLocaleString('pt-BR') + ' m · ' + pos.vel + ' km/h (há ' + contagem_(Math.max(60000, agora - Date.parse(pos.quando))) + ')');
  } else if (agora < dep) l.push('Sai em ' + contagem_(dep - agora));
  else l.push('Embarque: confirmando a decolagem');
  var sit = SITUACOES_[v.status] || v.status;
  if (v.status === 'atrasado' && v.api_partida) sit += ': sai ' + v.api_partida;
  if (v.status === 'cancelado') sit += ': veja o voo novo com a companhia';
  l.push(sit);
  var onde = [v.api_terminal ? 'Terminal ' + v.api_terminal : '', v.api_portao ? 'portão ' + v.api_portao : ''].filter(Boolean).join(', ');
  if (onde) l.push(onde);
  if (agora < dep && !ehConexao_(v, voos.filter(function (w) { return w.status !== 'cancelado'; }))) {
    var abre = dep - janelaCheckin_(v) * 3600e3, tz = fusoDe_(v.origem) || TZ;
    l.push(agora >= abre ? 'Check-in aberto' : 'Check-in abre ' + diaSemana_(Utilities.formatDate(new Date(abre), tz, 'yyyy-MM-dd')) + ' ' + Utilities.formatDate(new Date(abre), tz, 'HH:mm'));
  }
  var depois = seguintes_(v, voos.filter(function (w) { return w.status !== 'cancelado' && w.status !== 'realizado'; }));
  if (depois.length) {
    var w = depois[0];
    l.push('Conexão: ' + w.voo + ' ' + w.origem + ' → ' + w.destino + (w.partida ? ' ' + w.partida : '') + ' (' + contagem_(partidaMs_(w) - che) + ')');
  }
  if (v.reserva) l.push('Localizador ' + v.reserva);
  if (v.quem) l.push(str_(v.quem).replace(/, ([^,]*)$/, ' e $1'));
  return l.join('\n');
}

/** Da próxima partida até voltar ao aeroporto de onde saiu (no máximo 45 dias). */
function viagemTxt_(voos, agora) {
  var v = proximoVoo_(voos, agora);
  if (!v) return 'Nenhuma viagem pela frente.';
  var lista = voos.filter(function (w) { return w.status !== 'realizado' && partidaMs_(w) >= partidaMs_(v) && partidaMs_(w) - partidaMs_(v) <= 45 * 864e5; })
    .sort(function (a, b) { return partidaMs_(a) - partidaMs_(b); });
  var out = [];
  for (var i = 0; i < lista.length; i++) {
    var w = lista[i];
    out.push(dataBr_(w.data) + ' ' + (w.partida || '--:--') + ' ' + w.voo + ' ' + w.origem + ' → ' + w.destino + (w.status === 'cancelado' ? ' (cancelado)' : ''));
    if (w.status !== 'cancelado' && w.destino === v.origem) break;
  }
  return out.join('\n');
}

function avisosTxt_(avisos, agora) {
  if (!avisos.length) return 'Nenhum aviso.';
  return avisos.map(function (a) {
    return 'Há ' + contagem_(Math.max(0, agora - Date.parse(a.quando))) + ' · ' + (a.voo ? a.voo + ': ' : '') + a.mensagem;
  }).join('\n\n');
}

/** Consulta a API agora para o próximo voo, respeitando a cota e no máximo a cada 15 min. */
function consultarRelogio_(agora) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return 'Ocupado, tente de novo em instantes.';
  var avisos = [], pre = '';
  try {
    var voos = lerVoos_();
    var v = proximoVoo_(voos, agora);
    if (!v) return 'Nenhum voo pela frente.';
    var h = (partidaMs_(v) - agora) / 3600e3;
    var ultima = Date.parse(v.api_checado) || 0;
    if (agora - ultima < 15 * 60000) pre = 'Consultado há ' + contagem_(agora - ultima) + '.';
    else if (!podeConsultar_(Math.max(0, h))) pre = 'Sem consulta: a cota do mês está reservada para voos mais próximos.';
    else {
      try {
        var res = verificarVoo_(v, agora);
        avisos = res.avisos;
        v.atualizado = agoraIso_();
        gravarVoo_(v);
        pre = avisos.length ? avisos.map(function (a) { return a.mensagem; }).join(' ') : 'Consultado agora: nada mudou.';
      } catch (e) { pre = 'A API de voos não respondeu: ' + e.message; }
    }
    return pre + '\n\n' + proximoTxt_(voos, agora);
  } finally {
    lock.releaseLock();
    if (avisos.length) notificar_(avisos);
  }
}
