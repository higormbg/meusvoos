/**
 * Backup semanal: copia as abas Voos e Avisos para uma planilha separada ("Meus Voos — backup"),
 * no Drive do dono, uma aba por semana ("Voos 2026-12-21"), guardando as últimas 8 semanas.
 * Roda junto com o monitor (de hora em hora), mas só faz a cópia quando já passou uma semana.
 * Usa só a permissão de planilhas que o script já tem (não pede acesso novo ao Drive).
 * A planilha de backup é criada pelo próprio script, então é privada como a principal.
 * Para restaurar: abrir a aba da semana, copiar as linhas e colar na aba Voos da planilha principal.
 * Propriedades: BACKUP_ID (planilha de backup), BACKUP_ULTIMO (ms da última cópia), BACKUP=0 desliga.
 */

var BACKUP_ABAS_ = ['Voos', 'Avisos'];
var BACKUP_SEMANAS_ = 8;
var BACKUP_INTERVALO_MS_ = 7 * 86400e3 - 2 * 3600e3; // uma semana (com folga para o horário do gatilho)

function planilhaBackup_(p) {
  var id = p.getProperty('BACKUP_ID');
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (e) { console.warn('Backup: planilha sumiu, criando outra'); }
  }
  var bk = SpreadsheetApp.create('Meus Voos — backup');
  p.setProperty('BACKUP_ID', bk.getId());
  return bk;
}

/** Abas de backup a apagar: guarda as `semanas` mais novas de cada aba de origem. */
function backupsVelhos_(nomes, semanas) {
  var apagar = [];
  BACKUP_ABAS_.forEach(function (aba) {
    var re = new RegExp('^' + aba + ' (\\d{4}-\\d{2}-\\d{2})$');
    var datas = nomes.filter(function (n) { return re.test(n); }).sort().reverse();
    datas.slice(semanas).forEach(function (n) { apagar.push(n); });
  });
  return apagar;
}

/** Faz o backup se já passou uma semana (ou se forcar). Devolve um resumo ou null. */
function backupSemanal_(forcar, agora) {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('BACKUP') === '0') return null;
  agora = agora || Date.now();
  var ultimo = Number(p.getProperty('BACKUP_ULTIMO') || 0);
  if (!forcar && agora - ultimo < BACKUP_INTERVALO_MS_) return null;
  try {
    var ss = planilha_();
    var bk = planilhaBackup_(p);
    var dia = Utilities.formatDate(new Date(agora), TZ, 'yyyy-MM-dd');
    var linhas = 0;
    BACKUP_ABAS_.forEach(function (nome) {
      var aba = ss.getSheetByName(nome);
      if (!aba) return;
      var titulo = nome + ' ' + dia;
      var velha = bk.getSheetByName(titulo);
      if (velha) bk.deleteSheet(velha);
      var copia = aba.copyTo(bk);
      copia.setName(titulo);
      if (nome === 'Voos') linhas = Math.max(0, aba.getLastRow() - 1);
    });
    // Apaga a aba vazia da planilha nova e as cópias além das 8 semanas.
    var nomes = bk.getSheets().map(function (s) { return s.getName(); });
    var apagar = backupsVelhos_(nomes, BACKUP_SEMANAS_);
    bk.getSheets().forEach(function (s) {
      var n = s.getName();
      var deBackup = BACKUP_ABAS_.some(function (a) { return n.indexOf(a + ' ') === 0; });
      if ((!deBackup || apagar.indexOf(n) >= 0) && bk.getSheets().length > 1) bk.deleteSheet(s);
    });
    p.setProperty('BACKUP_ULTIMO', String(agora));
    var msg = 'cópia de ' + dia + ' (' + plural_(linhas, 'voo', 'voos') + ')';
    registrarSync_('backup', true, msg, true);
    return { dia: dia, voos: linhas };
  } catch (e) {
    registrarSync_('backup', false, 'backup: ' + (e && e.message ? e.message : e), true);
    return null;
  }
}

/** Para rodar no editor do Apps Script, se quiser um backup na hora. */
function backupAgora() { return backupSemanal_(true); }

/** Ação do app: "Fazer backup agora" (em Mais). */
function handleBackupAgora_(params, email) {
  audit_(email, 'backup.agora', 'Backup feito pelo app');
  var r = backupSemanal_(true);
  if (!r) throw apiError_('INTERNAL', 'O backup não deu certo agora. Veja Mais › Sincronização.');
  return infoBackup_();
}

/** Para o app: quando foi o último backup e o link da planilha (só para quem entrou). */
function infoBackup_() {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty('BACKUP_ID');
  return {
    ligado: p.getProperty('BACKUP') !== '0',
    ultimo: Number(p.getProperty('BACKUP_ULTIMO') || 0) ? new Date(Number(p.getProperty('BACKUP_ULTIMO'))).toISOString() : '',
    url: id ? 'https://docs.google.com/spreadsheets/d/' + id + '/edit' : '',
    semanas: BACKUP_SEMANAS_,
  };
}
