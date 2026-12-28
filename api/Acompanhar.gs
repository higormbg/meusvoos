/**
 * Link para a família acompanhar uma viagem, sem login.
 * O app pede um link para os trechos de uma viagem; o script guarda { token: { ids, ate, titulo } }
 * na propriedade ACOMP. A página pública (acompanhar.html#t=<token>, no GitHub Pages) busca
 * GET ?acomp=<token> e recebe só o necessário para acompanhar: número do voo, aeroportos, horários,
 * situação, terminal, portão, esteira, horários reais e a posição do avião no ar.
 * Nunca vão: quem viaja, localizador, assento, classe, notas, e-mails.
 * Pode ser criado com qualquer antecedência. Vence 2 dias depois do último pouso, e o monitor empurra
 * esse prazo se a viagem atrasar ou mudar de data: atraso nunca derruba o link. Dá para desativar no app.
 * Link vencido ou desativado fica lembrado por 30 dias só para a página explicar o motivo.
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
  Object.keys(m).forEach(function (k) { if (!m[k] || m[k].ate < agora - 30 * 86400e3) delete m[k]; });
  return m;
}
function ativosAcomp_(m, agora) { return Object.keys(m).filter(function (k) { return !m[k].off && m[k].ate >= agora; }); }

function novoTokenAcomp_() {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'acomp' + Utilities.getUuid() + Date.now() + Math.random());
  return bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('').slice(0, 32);
}

/** Até quando o link vale: 2 dias depois da última chegada dos trechos. */
function validadeAcomp_(trechos) {
  var fim = 0;
  trechos.forEach(function (v) { fim = Math.max(fim, chegadaPrevistaMs_(v) || partidaMs_(v) || 0); });
  return fim + ACOMP_FOLGA_MS_;
}

/** Ação do app: cria (ou devolve o que já existe) o link de uma viagem. params: { ids, titulo } */
function handleAcompLink_(params, email) {
  var ids = (params && Array.isArray(params.ids) ? params.ids : []).map(function (x) { return limpo_(x, 40); }).filter(Boolean).slice(0, 20);
  if (!ids.length) throw apiError_('BAD_REQUEST', 'Escolha a viagem.');
  var voos = lerVoos_().filter(function (v) { return ids.indexOf(v.id) >= 0; });
  if (!voos.length) throw apiError_('NOT_FOUND', 'Este voo foi apagado ou trocado. A lista já foi atualizada.');
  var agora = Date.now();
  var ate = validadeAcomp_(voos);
  if (ate < agora) throw apiError_('BAD_REQUEST', 'Essa viagem já terminou.');
  var p = propsScript_();
  var m = lerAcomp_(p, agora);
  // Mesma viagem (um voo em comum), mesmo link: voo novo da reacomodação entra no link que a família já tem.
  var ativos = ativosAcomp_(m, agora);
  var tok = ativos.filter(function (k) { return m[k].ids.some(function (x) { return ids.indexOf(x) >= 0; }); })[0];
  if (!tok) {
    if (ativos.length >= ACOMP_MAX_) throw apiError_('BAD_REQUEST', 'Já há ' + ACOMP_MAX_ + ' links ativos. Desative algum em Mais.');
    tok = novoTokenAcomp_();
    m[tok] = { ids: ids, ate: ate, titulo: limpo_(params.titulo, 60), criado: agora };
    audit_(email, 'acomp.criar', 'Link de acompanhamento: ' + limpo_(params.titulo, 60));
  } else {
    m[tok].ids = ids; m[tok].ate = ate; // a viagem pode ter mudado de data ou de voos
  }
  p.setProperty('ACOMP', JSON.stringify(m));
  voosMudaram_();
  return { token: tok, ate: new Date(ate).toISOString() };
}

/** Ação do app: desativa um link (o endereço para de funcionar na hora). */
function handleAcompDesligar_(params, email) {
  var p = propsScript_();
  var m = lerAcomp_(p, Date.now());
  var tok = str_(params && params.token);
  Object.keys(m).forEach(function (k) { if (mesmoToken_(k, tok)) m[k] = { ids: [], ate: Date.now(), off: 1 }; });
  p.setProperty('ACOMP', JSON.stringify(m));
  voosMudaram_(); // a resposta guardada para de valer na hora
  audit_(email, 'acomp.desligar', 'Link de acompanhamento desativado');
  return { ok: true };
}

/** Para o app (só quem entrou): links ativos. */
function listaAcomp_() {
  var agora = Date.now(), m = lerAcomp_(propsScript_(), agora);
  return ativosAcomp_(m, agora).map(function (k) { return { token: k, ids: m[k].ids, titulo: m[k].titulo, ate: new Date(m[k].ate).toISOString() }; });
}

/** Pelo monitor: viagem que atrasou ou mudou de data empurra a validade do link (só aumenta). */
function renovarAcomp_(lista, agora) {
  var p = propsScript_(), m = lerAcomp_(p, agora), mudou = false;
  ativosAcomp_(m, agora).forEach(function (k) {
    var ate = validadeAcomp_(lista.filter(function (v) { return m[k].ids.indexOf(v.id) >= 0 && v.status !== 'cancelado'; }));
    if (ate > m[k].ate) { m[k].ate = ate; mudou = true; }
  });
  if (mudou) p.setProperty('ACOMP', JSON.stringify(m));
}

/** Trecho só com o que a página pública precisa (posição do avião só se for recente). */
function trechoPublico_(v, agora) {
  var out = {};
  ACOMP_CAMPOS_.forEach(function (c) { out[c] = str_(v[c]); });
  try {
    var pos = v.api_posicao ? JSON.parse(v.api_posicao) : null;
    if (!pos || agora - Date.parse(pos.quando) > 3 * 3600e3) out.api_posicao = '';
  } catch (e) { out.api_posicao = ''; }
  return out;
}

/**
 * GET ?acomp=<token> → JSON para a página pública. Rápido de propósito: a resposta fica guardada até
 * algum voo mudar (no máximo 5 min) e nunca espera o serviço de posição.
 * GET ?acomp=<token>&pos=1 → { pos: { id: posição } }: a página pede à parte, a cada minuto, com voo no ar.
 */
function acompanharGet_(token, agora, soPos) {
  rateLimit_('acomp', 60);
  agora = agora || Date.now();
  var cache = CacheService.getScriptCache(), chave = 'ac:' + token + ':' + (cache.get('voos:v') || '0');
  var g = /^[a-f0-9]{32}$/.test(token) ? cache.get(chave) : null, r = g ? JSON.parse(g) : null;
  if (!r) {
    r = montarAcomp_(token, agora);
    if (r.ok) cache.put(chave, JSON.stringify(r), 300);
  }
  if (!r.ok) return json_(r);
  if (soPos) return json_({ ok: true, pos: posicoesAcomp_(r.result.trechos, agora) });
  r.result.agora = new Date(agora).toISOString();
  r.result.trechos.forEach(function (t) { var p = cache.get('pos:' + t.id); if (p && p !== 'null') t.api_posicao = p; });
  return json_(r);
}

function montarAcomp_(token, agora) {
  var m = lerAcomp_(propsScript_(), agora);
  var achado = null;
  Object.keys(m).forEach(function (k) { if (mesmoToken_(k, token)) achado = m[k]; });
  if (!achado) suspeita_('link', 'familia');
  if (!achado) return { ok: false, error: 'NOT_FOUND', message: 'Este link não existe. Peça de novo para quem está viajando.' };
  if (achado.off) return { ok: false, error: 'NOT_FOUND', titulo: 'Link desativado', message: 'Quem está viajando desativou este link pelo app.' };
  if (achado.ate < agora) return { ok: false, error: 'NOT_FOUND', titulo: 'Viagem encerrada', message: 'Os voos já aconteceram, e este link venceu em ' + dataBr_(iso_(new Date(achado.ate))) + ', como previsto.' };
  var trechos = lerVoos_().filter(function (v) { return achado.ids.indexOf(v.id) >= 0; })
    .sort(function (a, b) { return (partidaMs_(a) || 0) - (partidaMs_(b) || 0); })
    .map(function (v) { return trechoPublico_(v, agora); });
  if (!trechos.length) return { ok: false, error: 'NOT_FOUND', titulo: 'Voos retirados', message: 'Os voos desta viagem foram apagados do app. Fale com quem está viajando.' };
  registrarSync_('acompanhar', true, 'link de acompanhamento aberto', false);
  return { ok: true, result: { titulo: achado.titulo, ate: new Date(achado.ate).toISOString(), trechos: trechos } };
}

/** Posição ao vivo dos voos que podem estar no ar agora. */
function posicoesAcomp_(trechos, agora) {
  var out = {}, voos = null, cache = CacheService.getScriptCache();
  trechos.forEach(function (t) {
    if (!podeEstarNoAr_(t, agora)) return;
    var g = cache.get('pos:' + t.id);
    if (g) { out[t.id] = JSON.parse(g); return; }
    voos = voos || lerVoos_();
    var v = voos.filter(function (x) { return x.id === t.id; })[0];
    try { out[t.id] = v ? posicaoAoVivo_(v, agora) : null; } catch (e) { out[t.id] = null; }
  });
  return out;
}
