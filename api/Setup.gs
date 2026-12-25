/**
 * Instalação. Rodar UMA vez no editor do Apps Script, depois de preencher as propriedades
 * (Configurações do projeto › Propriedades do script):
 *   SPREADSHEET_ID     ID da planilha "Meus Voos" (o trecho da URL entre /d/ e /edit)
 *   AVS_KEY            chave do Aviationstack Free (e/ou ADB_KEY do AeroDataBox)
 * Opcionais: ALLOWED_EMAILS (padrão: só o dono), ALERT_EMAIL, GOOGLE_CLIENT_ID, FORNECEDOR,
 * ADB_VIA, LIMITE_aviationstack, LIMITE_aerodatabox, GMAIL_MONITOR (0 desliga todo o Gmail),
 * GMAIL_IMPORTAR (0 desliga só o cadastro pelo e-mail), LEMBRETES (0 desliga check-in e saída),
 * SAIDA_NACIONAL e SAIDA_INTERNACIONAL (horas antes do voo para o lembrete de saída: 3 e 4),
 * SERPAPI_KEY (busca de passagens e promoções; Passagens.gs), LIMITE_PASSAGENS (padrão 240 por mês),
 * BACKUP (0 desliga o backup mensal; Backup.gs), SEGURANCA_ALERTAS (0 desliga os e-mails de segurança;
 * Seguranca.gs).
 * Gravadas pelo próprio script: BACKUP_ID e BACKUP_ULTIMO (backup), ACOMP (links de acompanhamento),
 * CAL_TOKEN, RELOGIO_TOKEN, SEG_LOG e SEG_DIA (alertas de segurança), SYNC_* e outras de controle.
 */

function configurar() {
  var p = propsScript_();
  if (!p.getProperty('SPREADSHEET_ID')) throw new Error('Falta a propriedade SPREADSHEET_ID.');
  if (!p.getProperty('ALLOWED_EMAILS')) p.setProperty('ALLOWED_EMAILS', Session.getEffectiveUser().getEmail());
  if (!p.getProperty('SESSION_SECRET')) {
    var bytes = [];
    for (var i = 0; i < 4; i++) bytes = bytes.concat(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Date.now() + Math.random()));
    p.setProperty('SESSION_SECRET', Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''));
  }
  if (!p.getProperty('SESSION_VERSION')) p.setProperty('SESSION_VERSION', '1');

  // Abas e formato texto (evita o Sheets converter datas e horários).
  aba_('Voos', COLS).getRange('A:AD').setNumberFormat('@');
  aba_('Avisos', COLS_AVISOS);
  aba_('Auditoria', COLS_AUDITORIA);

  // Gatilhos: monitor de hora em hora e e-mails a cada 6 h. Recria sem duplicar.
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['monitorar', 'lerEmails'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('monitorar').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('lerEmails').timeBased().everyHours(6).create();

  Logger.log('Pronto. Acesso: ' + p.getProperty('ALLOWED_EMAILS') + '. API de voos: ' + (fornecedores_().join(' > ') || 'nenhuma (configure AVS_KEY)'));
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
