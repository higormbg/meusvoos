/**
 * Instalação. Rodar UMA vez no editor do Apps Script, depois de preencher as propriedades
 * (Configurações do projeto › Propriedades do script):
 *   GOOGLE_CLIENT_ID   mesmo do Minhas Despesas
 *   ALLOWED_EMAILS     e-mails que podem entrar, separados por vírgula
 *   SPREADSHEET_ID     ID da planilha "Meus Voos" (o trecho da URL entre /d/ e /edit)
 *   ADB_KEY ou AVS_KEY chave da API de voos (AeroDataBox no API.market ou Aviationstack Free)
 * Opcionais: ALERT_EMAIL, FORNECEDOR, ADB_VIA, LIMITE_MES, GMAIL_MONITOR (0 desliga).
 */

function configurar() {
  var p = PropertiesService.getScriptProperties();
  ['GOOGLE_CLIENT_ID', 'ALLOWED_EMAILS', 'SPREADSHEET_ID'].forEach(function (k) {
    if (!p.getProperty(k)) throw new Error('Falta a propriedade ' + k + '.');
  });
  if (!p.getProperty('SESSION_SECRET')) {
    var bytes = [];
    for (var i = 0; i < 4; i++) bytes = bytes.concat(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Date.now() + Math.random()));
    p.setProperty('SESSION_SECRET', Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''));
  }
  if (!p.getProperty('SESSION_VERSION')) p.setProperty('SESSION_VERSION', '1');

  // Abas e formato texto (evita o Sheets converter datas e horários).
  aba_('Voos', COLS).getRange('A:AC').setNumberFormat('@');
  aba_('Avisos', COLS_AVISOS);
  aba_('Auditoria', COLS_AUDITORIA);

  // Gatilhos: monitor de hora em hora e e-mails a cada 6 h. Recria sem duplicar.
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['monitorar', 'lerEmails'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('monitorar').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('lerEmails').timeBased().everyHours(6).create();

  Logger.log('Pronto. Fornecedor da API de voos: ' + (fornecedor_() || 'nenhum (configure ADB_KEY ou AVS_KEY)'));
}

/** Teste da API de voos: consulta um voo e mostra o resultado no registro de execução. */
function testarApi() {
  var r = consultarApi_('LA 3422', Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'));
  Logger.log(JSON.stringify(r, null, 2));
  Logger.log('Uso no mês: ' + JSON.stringify(usoApi_()));
}

/** Teste do aviso: manda um e-mail e um push de exemplo. */
function testarAviso() {
  notificar_([{ quando: agoraIso_(), id: '', voo: 'TESTE', tipo: 'teste', fonte: 'api', mensagem: 'aviso de teste do Meus Voos. Se chegou, está tudo certo.' }]);
}
