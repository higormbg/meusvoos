/**
 * Link para a família acompanhar uma viagem, sem login.
 * O app pede um link para os trechos de uma viagem; o script guarda { token: { ids, ate, titulo } }
 * na propriedade ACOMP. A página pública (acompanhar.html#t=<token>, no GitHub Pages) busca
 * GET ?acomp=<token> e recebe só o necessário para acompanhar: número do voo, aeroportos, horários,
 * situação, terminal, portão, esteira, horários reais e a posição do avião no ar.
 * Nunca vão: quem viaja, localizador, assento, classe, notas, e-mails.
 * O link vence 2 dias depois do último pouso da viagem e pode ser desativado no app a qualquer hora.
 * Token: 32 caracteres hexadecimais aleatórios (128 bits), comparado em tempo constante.
 */

var ACOMP_MAX_ = 10; // links ativos ao mesmo tempo
var ACOMP_FOLGA_MS_ = 2 * 86400e3;
var ACOMP_CAMPOS_ = ['id', 'data', 'voo', 'origem', 'destino', 'partida', 'chegada', 'dias', 'duracao', 'aeronave', 'status',
  'partida_utc', 'chegada_utc', 'api_partida', 'api_chegada', 'api_terminal', 'api_portao', 'api_checado',
  'real_partida', 'real_chegada', 'api_portao_chegada', 'api_terminal_chegada', 'api_esteira', 'api_posicao', 'real_aprox'];

function lerAcomp_(p, agora) {
  var m = {};
  try { m = JSON.parse(p.getProperty('ACOMP') || '{}') || {}; } catch (e) { m = {}; }
  Object.keys(m).forEach(function (k) { if (!m[k] || m[k].ate < agora) delete m[k]; });
  return m;
}

function novoTokenAcomp_() {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'acomp' + Utilities.getUuid() + Date.now() + Math.random());
  return bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('').slice(0, 32);
}

/** Até quando o link vale: 2 dias depois da última chegada dos trechos. */
function validadeAcomp_(trechos) {
  var fim = 0;
  trechos.forEach(function (v) { fim = Math.max(fim, chegadaMs_(v) || partidaMs_(v) || 0); });
  return fim + ACOMP_FOLGA_MS_;
}

/** Ação do app: cria (ou devolve o que já existe) o link de uma viagem. params: { ids, titulo } */
function handleAcompLink_(params, email) {
  var ids = (params && Array.isArray(params.ids) ? params.ids : []).map(function (x) { return limpo_(x, 40); }).filter(Boolean).slice(0, 20);
  if (!ids.length) throw apiError_('BAD_REQUEST', 'Escolha a viagem.');
  var voos = lerVoos_().filter(function (v) { return ids.indexOf(v.id) >= 0; });
  if (!voos.length) throw apiError_('NOT_FOUND', 'Viagem não encontrada.');
  var agora = Date.now();
  var ate = validadeAcomp_(voos);
  if (ate < agora) throw apiError_('BAD_REQUEST', 'Essa viagem já terminou.');
  var p = propsScript_();
  var m = lerAcomp_(p, agora);
  var chave = ids.slice().sort().join(',');
  var tok = Object.keys(m).filter(function (k) { return m[k].ids.slice().sort().join(',') === chave; })[0];
  if (!tok) {
    if (Object.keys(m).length >= ACOMP_MAX_) throw apiError_('BAD_REQUEST', 'Já há ' + ACOMP_MAX_ + ' links ativos. Desative algum em Mais.');
    tok = novoTokenAcomp_();
    m[tok] = { ids: ids, ate: ate, titulo: limpo_(params.titulo, 60), criado: agora };
    audit_(email, 'acomp.criar', 'Link de acompanhamento: ' + limpo_(params.titulo, 60));
  } else {
    m[tok].ate = ate; // a viagem pode ter mudado de data
  }
  p.setProperty('ACOMP', JSON.stringify(m));
  return { token: tok, ate: new Date(ate).toISOString() };
}

/** Ação do app: desativa um link (o endereço para de funcionar na hora). */
function handleAcompDesligar_(params, email) {
  var p = propsScript_();
  var m = lerAcomp_(p, Date.now());
  var tok = str_(params && params.token);
  Object.keys(m).forEach(function (k) { if (mesmoToken_(k, tok)) delete m[k]; });
  p.setProperty('ACOMP', JSON.stringify(m));
  audit_(email, 'acomp.desligar', 'Link de acompanhamento desativado');
  return { ok: true };
}

/** Para o app (só quem entrou): links ativos. */
function listaAcomp_() {
  var m = lerAcomp_(propsScript_(), Date.now());
  return Object.keys(m).map(function (k) { return { token: k, ids: m[k].ids, titulo: m[k].titulo, ate: new Date(m[k].ate).toISOString() }; });
}

/** Trecho só com o que a página pública precisa (posição do avião só se for recente). */
function trechoPublico_(v, agora) {
  var out = {};
  ACOMP_CAMPOS_.forEach(function (c) { out[c] = str_(v[c]); });
  try {
    var viva = posicaoAoVivo_(v, agora);
    if (viva) { out.api_posicao = JSON.stringify(viva); return out; }
  } catch (e) { console.warn('Posição: ' + e.message); }
  try {
    var pos = v.api_posicao ? JSON.parse(v.api_posicao) : null;
    if (!pos || agora - Date.parse(pos.quando) > 3 * 3600e3) out.api_posicao = '';
  } catch (e) { out.api_posicao = ''; }
  return out;
}

/** GET ?acomp=<token> → JSON para a página pública. */
function acompanharGet_(token, agora) {
  rateLimit_('acomp', 60);
  agora = agora || Date.now();
  var p = propsScript_();
  var m = lerAcomp_(p, agora);
  var achado = null;
  Object.keys(m).forEach(function (k) { if (mesmoToken_(k, token)) achado = m[k]; });
  if (!achado) suspeita_('link', 'familia');
  if (!achado) return json_({ ok: false, error: 'NOT_FOUND', message: 'Este link expirou ou foi desativado.' });
  var trechos = lerVoos_().filter(function (v) { return achado.ids.indexOf(v.id) >= 0; })
    .sort(function (a, b) { return (partidaMs_(a) || 0) - (partidaMs_(b) || 0); })
    .map(function (v) { return trechoPublico_(v, agora); });
  registrarSync_('acompanhar', true, 'link de acompanhamento aberto', false);
  return json_({ ok: true, result: { titulo: achado.titulo, ate: new Date(achado.ate).toISOString(), agora: new Date(agora).toISOString(), trechos: trechos } });
}
