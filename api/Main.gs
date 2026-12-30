/**
 * Ponto de entrada da API (Web App), no mesmo esquema do Minhas Despesas.
 * Implantação: Executar como "Eu" e acesso "Qualquer pessoa". A proteção NÃO depende disso:
 * toda ação, exceto auth.login, exige sessão válida e e-mail na lista de acesso.
 * Gmail e o monitor rodam só por gatilho de tempo; nenhuma ação da API web lê e-mails.
 * GET só serve a agenda (?cal=<token>, Agenda.gs) e o Apple Watch (?relogio=<token>, Relogio.gs),
 * cada um com o seu token secreto; qualquer outro GET dá erro.
 */

var PUBLIC_ACTIONS = { 'auth.login': true };

function handlers_() {
  return {
    'auth.login': function (params) {
      var email;
      try {
        email = verifyGoogleIdToken_(params.idToken);
      } catch (e) {
        if (e && e.suspeita) suspeita_('credencial');
        if (e && e.code === 'FORBIDDEN') alertDeniedLogin_({ email: e.email, nome: e.nome, aparelho: params.aparelho });
        throw e;
      }
      audit_(email, 'auth.login', 'Login');
      return { session: issueSession_(email), user: email };
    },
    'auth.logout': function (params, email) {
      audit_(email, 'auth.logout', 'Logout');
      return { ok: true };
    },
    'voos.listar': handleListar_,
    'voos.salvar': handleSalvar_,
    'voos.excluir': handleExcluir_,
    'voos.verificar': handleVerificar_,
    'voos.consultar': handleConsultar_,
    'push.chave': handlePushChave_,
    'push.assinar': handlePushAssinar_,
    'push.cancelar': handlePushCancelar_,
    'push.teste': handlePushTeste_,
    'avisos.ultimos': handleAvisosUltimos_,
    'agenda.link': handleAgendaLink_,
    'relogio.link': handleRelogioLink_,
    'backup.agora': handleBackupAgora_,
    'acomp.link': handleAcompLink_,
    'acomp.desligar': handleAcompDesligar_,
    'seguranca.teste': handleSegurancaTeste_,
    'passagens.promos': handlePassagensPromos_,
    'passagens.buscar': handlePassagensBuscar_,
    'passagens.vendedores': handlePassagensVendedores_,
    'voos.posicao': handlePosicao_,
    'voos.ceu': handleCeu_,
    'voos.rota': handleRota_,
    'cambio.ver': handleCambioVer_,
    'cambio.salvar': handleCambioSalvar_,
    'cambio.excluir': handleCambioExcluir_,
    'preco.salvar': handlePrecoSalvar_,
    'preco.excluir': handlePrecoExcluir_,
    'preco.comprado': handlePrecoComprado_,
    'preco.pausar': handlePrecoPausar_,
  };
}

function doPost(e) {
  try {
    var bruto = (e && e.postData && e.postData.contents) || '{}';
    if (bruto.length > 64000) throw apiError_('BAD_REQUEST', 'Requisição grande demais.');
    var body = JSON.parse(bruto);
    if (!body || typeof body !== 'object') throw apiError_('BAD_REQUEST', 'Requisição inválida.');
    var action = String(body.action || '');
    var params = body.params && typeof body.params === 'object' ? body.params : {};
    // Só nomes da lista: "constructor" e outros herdados do objeto não contam como ação.
    var lista = handlers_();
    var handler = temChave_(lista, action) ? lista[action] : null;
    if (!handler) throw apiError_('NOT_FOUND', 'Ação desconhecida.');
    var email = null, session = null;
    if (temChave_(PUBLIC_ACTIONS, action)) {
      rateLimit_('anon', 30);
    } else {
      try {
        session = verifySession_(body.session);
      } catch (e) {
        if (e && e.suspeita) suspeita_('credencial');
        throw e;
      }
      email = session.email;
      rateLimit_(email, 60);
    }
    var out = { ok: true, result: handler(params, email) };
    var renovada = session && action !== 'auth.logout' ? renewedSession_(session) : null;
    if (renovada) out.session = renovada;
    return json_(out);
  } catch (err) {
    var code = err && err.code ? err.code : 'INTERNAL';
    var message = err && err.code ? err.message : 'Erro interno.';
    if (!err || !err.code) console.error(err);
    return json_({ ok: false, error: code, message: message });
  }
}

function doGet(e) {
  var par = (e && e.parameter) || {};
  if (par.cal) {
    try { return agendaGet_(str_(par.cal)); } catch (err) { return ContentService.createTextOutput('Erro').setMimeType(ContentService.MimeType.TEXT); }
  }
  if (par.acomp) {
    try { return acompanharGet_(str_(par.acomp).slice(0, 64), 0, par.pos === '1'); } catch (err) { return json_({ ok: false, error: err.code || 'INTERNAL', message: err.code ? err.message : 'Tente de novo em instantes.' }); }
  }
  if (par.relogio) {
    try { return relogioGet_(str_(par.relogio), str_(par.q).slice(0, 20)); } catch (err) { return ContentService.createTextOutput('Erro: ' + (err.code ? err.message : 'tente de novo')).setMimeType(ContentService.MimeType.TEXT); }
  }
  return json_({ ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Use POST.' });
}

function temChave_(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function apiError_(code, message) {
  var err = new Error(message);
  err.code = code;
  return err;
}
