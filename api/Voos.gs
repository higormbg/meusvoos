/**
 * Planilha de voos: leitura, gravação, avisos e auditoria.
 * Abas: Voos (um trecho por linha), Avisos (o que o monitor encontrou) e Auditoria.
 * Todas as colunas da aba Voos ficam em formato texto (Setup.gs), para o Sheets não
 * converter datas e horas.
 */

var TZ = 'America/Sao_Paulo';
var APP_URL = 'https://higormbg.github.io/meusvoos/';

var COLS = ['id', 'data', 'voo', 'origem', 'destino', 'partida', 'chegada', 'dias', 'duracao', 'aeronave', 'matricula',
  'assento', 'classe', 'reserva', 'status', 'notas', 'fonte', 'partida_utc', 'chegada_utc',
  'api_status', 'api_partida', 'api_chegada', 'api_terminal', 'api_portao', 'api_checado', 'api_proxima', 'api_falhas',
  'criado', 'atualizado', 'quem',
  // Dados ao vivo e reais (0.9): decolagem e pouso reais em UTC, chegada, esteira, posição e vigia de horário.
  'real_partida', 'real_chegada', 'api_portao_chegada', 'api_terminal_chegada', 'api_esteira', 'api_posicao', 'api_vigia',
  'real_aprox']; // horas aproximadas (a API não deu a certa): '1' decolagem, '2' pouso, '3' as duas
var COLS_AVISOS = ['quando', 'id', 'voo', 'tipo', 'mensagem', 'fonte'];
var COLS_AUDITORIA = ['quando', 'email', 'acao', 'detalhe'];
var STATUS_VALIDOS = ['programado', 'realizado', 'alterado', 'atrasado', 'cancelado', 'desviado', 'verificar'];

// ---------- Utilitários ----------

function hojeIso_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function str_(v) { return v === null || v === undefined ? '' : String(v); }
/**
 * Texto que vai para a planilha. Começando com = + - @ o Sheets trataria como fórmula
 * (dados vindos da API de voos ou de e-mails podem trazer qualquer coisa): o apóstrofo inicial
 * guarda como texto e não aparece na célula nem na leitura.
 */
function seguro_(v) { var s = str_(v); return /^[=+\-@\t\r]/.test(s) ? "'" + s : s; }
function iso_(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd'); }
function agoraIso_() { return new Date().toISOString(); }

var PLANILHA_ = null;
/**
 * Propriedades do script. Durante a leitura do app (voos.listar) vêm de uma cópia tirada numa
 * chamada só; gravar continua indo direto para o Apps Script (e atualiza a cópia).
 */
var PROPS_LEITURA_ = null;
function propsScript_() {
  var real = PropertiesService.getScriptProperties();
  if (!PROPS_LEITURA_) return real;
  var c = PROPS_LEITURA_;
  return {
    getProperty: function (k) { return Object.prototype.hasOwnProperty.call(c, k) ? c[k] : null; },
    getProperties: function () { var o = {}; Object.keys(c).forEach(function (k) { o[k] = c[k]; }); return o; },
    setProperty: function (k, v) { real.setProperty(k, v); c[k] = String(v); return this; },
    setProperties: function (o) { real.setProperties(o); Object.keys(o).forEach(function (k) { c[k] = String(o[k]); }); return this; },
    deleteProperty: function (k) { real.deleteProperty(k); delete c[k]; return this; },
  };
}

function planilha_() {
  if (!PLANILHA_) PLANILHA_ = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  return PLANILHA_;
}

function aba_(nome, cols) {
  var ss = planilha_();
  var sh = ss.getSheetByName(nome);
  if (!sh) {
    sh = ss.insertSheet(nome);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:ZZ').setNumberFormat('@');
  } else {
    // Coluna nova no código (ex.: "quem"): entra no fim do cabeçalho, sem mexer nas outras.
    var cab = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(str_);
    var falta = cols.filter(function (c) { return cab.indexOf(c) < 0; });
    if (falta.length) {
      // A grade da planilha pode não ter colunas sobrando: cria as que faltam antes de escrever.
      var precisa = cab.length + falta.length;
      if (sh.getMaxColumns && sh.getMaxColumns() < precisa) sh.insertColumnsAfter(sh.getMaxColumns(), precisa - sh.getMaxColumns());
      sh.getRange(1, cab.length + 1, sh.getMaxRows ? sh.getMaxRows() : 1, falta.length).setNumberFormat('@');
      sh.getRange(1, cab.length + 1, 1, falta.length).setValues([falta]).setFontWeight('bold');
    }
  }
  return sh;
}

/** Valor da célula como texto, mesmo se o Sheets tiver convertido para data/hora. */
function celula_(col, v) {
  if (v instanceof Date) {
    if (col === 'data') return iso_(v);
    if (col === 'partida' || col === 'chegada') return Utilities.formatDate(v, TZ, 'HH:mm');
    return v.toISOString();
  }
  return str_(v);
}

/** Lê a aba Voos. Cada voo traz _linha (linha na planilha) para gravar no lugar certo. */
function lerVoos_() {
  var sh = aba_('Voos', COLS);
  var n = sh.getLastRow();
  if (n < 2) return [];
  var cab = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(str_);
  return sh.getRange(2, 1, n - 1, cab.length).getValues().map(function (row, i) {
    var v = { _linha: i + 2 };
    cab.forEach(function (c, j) { if (c) v[c] = celula_(c, row[j]); });
    return v;
  }).filter(function (v) { return v.id; });
}

/** Mudou algum voo: as respostas guardadas do link da família deixam de valer. */
function voosMudaram_() { try { CacheService.getScriptCache().put('voos:v', String(Date.now()) + Math.random(), 21600); } catch (e) { /* sem cache */ } }

function gravarVoo_(v) {
  var sh = aba_('Voos', COLS);
  var cab = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(str_);
  var linha = cab.map(function (c) { return seguro_(v[c]); });
  if (v._linha) sh.getRange(v._linha, 1, 1, cab.length).setValues([linha]);
  else { sh.appendRow(linha); v._linha = sh.getLastRow(); }
  voosMudaram_();
}

function publico_(v) {
  var out = {};
  COLS.forEach(function (c) { if (c !== 'api_falhas') out[c] = str_(v[c]); });
  return out;
}

function registrarAvisos_(avisos) {
  if (!avisos.length) return;
  var sh = aba_('Avisos', COLS_AVISOS);
  var linhas = avisos.map(function (a) { return COLS_AVISOS.map(function (c) { return seguro_(a[c]); }); });
  sh.getRange(sh.getLastRow() + 1, 1, linhas.length, COLS_AVISOS.length).setValues(linhas);
}

function ultimosAvisos_(n) {
  var sh = aba_('Avisos', COLS_AVISOS);
  var total = sh.getLastRow() - 1;
  if (total < 1) return [];
  var ini = Math.max(2, sh.getLastRow() - n + 1);
  return sh.getRange(ini, 1, sh.getLastRow() - ini + 1, COLS_AVISOS.length).getValues().map(function (r) {
    var a = {};
    COLS_AVISOS.forEach(function (c, j) { a[c] = celula_(c, r[j]); });
    return a;
  }).reverse();
}

function audit_(email, acao, detalhe) {
  try {
    var sh = aba_('Auditoria', COLS_AUDITORIA);
    sh.appendRow([agoraIso_(), seguro_(email), seguro_(acao), seguro_(str_(detalhe).slice(0, 500))]);
  } catch (e) {
    console.warn('Auditoria falhou: ' + e);
  }
}

// ---------- Validação ----------

function limpo_(v, max) { return str_(v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max); }

function normalizarVoo_(p) {
  var m = /^\s*([A-Z0-9]{2})\s*0*(\d{1,4})\s*$/i.exec(str_(p));
  return m ? m[1].toUpperCase() + ' ' + m[2] : '';
}

function validarVoo_(entrada, existente) {
  var e = entrada || {};
  var v = {};
  v.voo = normalizarVoo_(e.voo);
  if (!v.voo) throw apiError_('BAD_REQUEST', 'Número do voo inválido.');
  v.data = str_(e.data);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.data)) throw apiError_('BAD_REQUEST', 'Data inválida.');
  ['origem', 'destino'].forEach(function (k) {
    v[k] = str_(e[k]).toUpperCase().trim();
    if (v[k] && !/^[A-Z]{3}$/.test(v[k])) throw apiError_('BAD_REQUEST', 'Aeroporto inválido: use o código de 3 letras.');
  });
  ['partida', 'chegada'].forEach(function (k) {
    v[k] = str_(e[k]);
    if (v[k] && !/^\d{2}:\d{2}$/.test(v[k])) throw apiError_('BAD_REQUEST', 'Horário inválido.');
  });
  v.dias = Math.max(0, Math.min(2, Number(e.dias) || 0));
  v.duracao = e.duracao === '' || e.duracao === null || e.duracao === undefined ? '' : Math.max(0, Math.min(2000, Math.round(Number(e.duracao) || 0))) || '';
  v.aeronave = limpo_(e.aeronave, 30).toUpperCase();
  v.matricula = limpo_(e.matricula, 12).toUpperCase();
  v.assento = limpo_(e.assento, 6).toUpperCase();
  v.classe = limpo_(e.classe, 20);
  v.reserva = limpo_(e.reserva, 10).toUpperCase();
  v.notas = limpo_(e.notas, 500);
  // Quem voou: nomes separados por vírgula ("Ana, Beto").
  v.quem = limpo_(e.quem, 80).split(',').map(function (x) { return x.trim(); }).filter(Boolean).join(', ');
  v.status = STATUS_VALIDOS.indexOf(str_(e.status)) >= 0 ? str_(e.status) : 'programado';
  v.fonte = limpo_(e.fonte, 20) || 'app';
  ['partida_utc', 'chegada_utc'].forEach(function (k) {
    var t = str_(e[k]);
    v[k] = t && !isNaN(Date.parse(t)) ? new Date(t).toISOString() : '';
  });
  // Campos do monitor: mantém o que já havia; se o voo ou a data mudaram, é outro voo: começa do zero.
  var base = existente || {};
  var outro = !existente || existente.voo !== v.voo || existente.data !== v.data;
  ['api_status', 'api_partida', 'api_chegada', 'api_terminal', 'api_portao', 'api_checado', 'api_proxima', 'api_falhas', 'criado',
    'real_partida', 'real_chegada', 'api_portao_chegada', 'api_terminal_chegada', 'api_esteira', 'api_posicao', 'api_vigia', 'real_aprox'].forEach(function (k) {
    v[k] = outro && k !== 'criado' ? '' : str_(base[k]);
  });
  if (existente && existente.partida_utc !== v.partida_utc) v.api_proxima = '';
  // Reacomodação: voo cancelado trocado por outro número ou data volta a ser Programado e a nota guarda o anterior.
  if (existente && outro && existente.status === 'cancelado' && v.status === 'cancelado' && v.data >= hojeIso_()) v.status = 'programado';
  if (existente && outro && existente.status === 'cancelado' && v.status !== 'cancelado' && v.notas.indexOf('antes ' + existente.voo) < 0) {
    v.notas = (v.notas ? v.notas + '; ' : '') + 'reacomodado (antes ' + existente.voo + ' ' + dataBr_(existente.data) + (existente.partida ? ' ' + existente.partida : '') + ')';
    v.notas = v.notas.slice(0, 500);
  }
  return v;
}

// ---------- Ações da API ----------

function handleListar_() {
  // Tudo aqui só lê: as propriedades vêm numa chamada só (em vez de ~30) e a aba Voos é lida uma vez.
  PROPS_LEITURA_ = PropertiesService.getScriptProperties().getProperties();
  try {
    return montarListar_();
  } finally {
    PROPS_LEITURA_ = null;
  }
}

function montarListar_() {
  var p = propsScript_();
  var lidos = lerVoos_();
  return {
    voos: lidos.map(publico_), avisos: ultimosAvisos_(20), uso: usoApi_(),
    gmail: { ligado: p.getProperty('GMAIL_MONITOR') !== '0' && p.getProperty('GMAIL_IMPORTAR') !== '0', ultimo: p.getProperty('GMAIL_IMPORT_ULTIMO') || '' },
    lembretes: p.getProperty('LEMBRETES') !== '0',
    sync: statusSync_(),
    cota: (function () { try { return previsaoCota_(lidos, Date.now()); } catch (e) { return []; } })(),
    backup: infoBackup_(),
    seguranca: infoSeguranca_(),
    acomp: listaAcomp_(),
    precos: lerAlvos_(),
    cambio: lerCambio_(),
  };
}

function handleSalvar_(params, email) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var voos = lerVoos_();
    var id = str_(params.voo && params.voo.id);
    var existente = id ? voos.filter(function (x) { return x.id === id; })[0] : null;
    if (id && !existente) throw apiError_('NOT_FOUND', 'Voo não encontrado.');
    var v = validarVoo_(params.voo, existente);
    // Só número e data: completa pela API de voos.
    if (!v.origem || !v.destino) {
      var r = consultarApi_(v.voo, v.data, { modelo: true });
      var f = r.encontrado ? escolherTrecho_(r.voos, v) : null;
      if (!f) throw apiError_('BAD_REQUEST', 'A API não encontrou esse voo. Preencha origem e destino.');
      completarDe_(v, f);
      if (f.modelo) v.api_status = 'Horário de costume (visto em ' + dataBr_(f.modelo) + '); confirma no dia do voo';
    }
    v.id = existente ? existente.id : Utilities.getUuid().slice(0, 12);
    v.criado = existente ? existente.criado : agoraIso_();
    v.atualizado = agoraIso_();
    if (existente) v._linha = existente._linha;
    gravarVoo_(v);
    audit_(email, existente ? 'voo.editar' : 'voo.criar', v.voo + ' ' + v.data + ' ' + v.origem + '-' + v.destino);
    return publico_(v);
  } finally {
    lock.releaseLock();
  }
}

function handleExcluir_(params, email) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var id = str_(params.id);
    var v = lerVoos_().filter(function (x) { return x.id === id; })[0];
    if (!v) throw apiError_('NOT_FOUND', 'Voo não encontrado.');
    aba_('Voos', COLS).deleteRow(v._linha);
    voosMudaram_();
    audit_(email, 'voo.excluir', v.voo + ' ' + v.data);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/** Consulta a API agora para um voo (botão "Consultar agora"). */
function handleVerificar_(params, email) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var id = str_(params.id);
    var v = lerVoos_().filter(function (x) { return x.id === id; })[0];
    if (!v) throw apiError_('NOT_FOUND', 'Voo não encontrado.');
    if (!podeConsultar_(0)) throw apiError_('RATE_LIMITED', 'A cota grátis da API de voos deste mês acabou.');
    var agora = Date.now(), h = (partidaMs_(v) - agora) / 3600e3;
    var res;
    if (fornecedor_() === 'aviationstack' && h > 30) {
      // O plano grátis não enxerga a data futura: responde com o horário de costume do mesmo número.
      res = vigiarUm_(v, h <= VIGIA_DIAS_ * 24);
    } else {
      res = verificarVoo_(v, agora);
      gravarVoo_(v);
      if (v.api_status === 'Não encontrado na API') res.resumo = 'a API ainda não mostra este voo na sua data. Confira na companhia.';
    }
    if (res.avisos.length) notificar_(res.avisos);
    audit_(email, 'voo.verificar', v.voo + ' ' + v.data);
    var u = usoApi_();
    return {
      mudancas: res.avisos.map(function (a) { return a.mensagem; }), resumo: res.resumo || '',
      restam: Math.max(0, Math.floor((u.limite - u.unidades) / custo_())),
    };
  } finally {
    lock.releaseLock();
  }
}

/** Busca origem, destino e horários pelo número e data (cadastro). Não grava nada. */
function handleConsultar_(params) {
  var voo = normalizarVoo_(params.voo), data = str_(params.data);
  if (!voo || !/^\d{4}-\d{2}-\d{2}$/.test(data)) throw apiError_('BAD_REQUEST', 'Informe número e data.');
  if (!podeConsultar_(0)) throw apiError_('RATE_LIMITED', 'A cota grátis da API de voos deste mês acabou.');
  var r = consultarApi_(voo, data, { modelo: true });
  if (!r.encontrado || !r.voos.length) return { encontrado: false };
  var f = r.voos[0];
  return {
    encontrado: true, origem: f.origem, destino: f.destino, partida: f.partida, chegada: f.chegada, dias: f.dias,
    duracao: f.duracao || '', aeronave: f.aeronave, matricula: f.matricula, status: f.cancelado ? 'cancelado' : '',
    trechos: r.voos.length, modelo: f.modelo || '',
  };
}
