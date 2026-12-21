/**
 * Alertas de segurança por e-mail.
 *
 * O que vira alerta:
 *  - negado:     uma conta Google fora da lista de acesso tentou entrar (aviso na hora;
 *                no máximo 1 por hora para a mesma conta).
 *  - credencial: sessão adulterada ou token de login inválido, várias vezes em 10 min
 *                (alguém tentando forjar o acesso, sem passar pelo Google).
 *  - link:       endereço secreto errado na agenda, no relógio ou no link da família,
 *                muitas vezes em 10 min (alguém tentando adivinhar o endereço).
 *
 * Senha errada do Google não chega até o app: quem confere a senha é o próprio Google, que já
 * manda o "Alerta de segurança" dele e pede a verificação em duas etapas.
 *
 * Custos: a contagem fica no CacheService (sem cota diária). Só o alerta em si grava algo
 * (Auditoria + propriedade SEG_LOG) e manda e-mail, e há teto diário de e-mails de segurança
 * para não gastar a cota do Gmail que os avisos de voo usam.
 * SEGURANCA_ALERTAS=0 nas propriedades desliga os e-mails (o registro continua).
 */

var SEG_JANELA_MS = 10 * 60 * 1000;
var SEG_LIMITE = { credencial: 5, link: 20 };
var SEG_PAUSA_S = { credencial: 6 * 3600, link: 6 * 3600 };
var SEG_EMAILS_DIA = 8;
var SEG_LOG_MAX = 15;
var SEG_NOMES = {
  negado: 'Conta sem acesso tentou entrar',
  credencial: 'Sessão ou login adulterado',
  link: 'Endereço secreto errado',
  teste: 'Teste do alerta',
};
var SEG_LINKS = { agenda: 'agenda', relogio: 'relógio', familia: 'link da família' };

function segAgora_(agora) { return agora || Date.now(); }

/** Para onde vão os alertas: ALERT_EMAIL ou o primeiro e-mail da lista de acesso. */
function destinoAlerta_() {
  return PropertiesService.getScriptProperties().getProperty('ALERT_EMAIL') || allowedEmails_()[0];
}

function quandoSp_(ms) {
  return Utilities.formatDate(new Date(ms), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm');
}

function lerSegLog_(p) {
  try {
    var l = JSON.parse(p.getProperty('SEG_LOG') || '[]');
    return Array.isArray(l) ? l : [];
  } catch (e) { return []; }
}

function anotarSeg_(tipo, detalhe, agora) {
  var p = PropertiesService.getScriptProperties();
  var l = lerSegLog_(p);
  l.unshift({ q: new Date(segAgora_(agora)).toISOString(), t: tipo, d: limpo_(detalhe, 200) });
  p.setProperty('SEG_LOG', JSON.stringify(l.slice(0, SEG_LOG_MAX)));
}

/** Manda o e-mail de segurança, respeitando o teto diário. Devolve true se mandou. */
function emailSeg_(assunto, corpo, agora) {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('SEGURANCA_ALERTAS') === '0') return false;
  var dia = Utilities.formatDate(new Date(segAgora_(agora)), 'America/Sao_Paulo', 'yyyy-MM-dd');
  var cont = {};
  try { cont = JSON.parse(p.getProperty('SEG_DIA') || '{}'); } catch (e) { cont = {}; }
  if (cont.dia !== dia) cont = { dia: dia, n: 0 };
  if (cont.n >= SEG_EMAILS_DIA) return false;
  cont.n++;
  p.setProperty('SEG_DIA', JSON.stringify(cont));
  MailApp.sendEmail({ to: destinoAlerta_(), subject: 'Meus Voos: ' + assunto, body: corpo });
  return true;
}

var SEG_RODAPE_ =
  '\n\nSenha errada do Google não aparece aqui: quem confere a senha é o Google, e ele manda o próprio '
  + '"Alerta de segurança" no Gmail. Vale manter a verificação em duas etapas ligada.\n'
  + 'Os últimos alertas também aparecem no app, em Mais → Segurança.';

/**
 * Conta Google fora da lista tentou entrar. info: { email, nome, aparelho }.
 * Aviso na hora, no máximo 1 por hora para a mesma conta.
 */
function alertDeniedLogin_(info, agora) {
  try {
    if (typeof info === 'string') info = { email: info };
    info = info || {};
    var email = limpo_(info.email, 120) || '(desconhecida)';
    var cache = CacheService.getScriptCache();
    var key = 'alert:' + Utilities.base64EncodeWebSafe(email).slice(0, 200);
    if (cache.get(key)) return;
    cache.put(key, '1', ALERT_THROTTLE_SECONDS);
    var aparelho = limpo_(info.aparelho, 60);
    audit_(email, 'auth.negado', 'Tentativa de login negada' + (aparelho ? ' (' + aparelho + ')' : ''));
    anotarSeg_('negado', email + (aparelho ? ' · ' + aparelho : ''), agora);
    emailSeg_('tentativa de acesso negada',
      'Uma conta Google fora da lista de acesso tentou entrar no app.\n\n'
      + 'Conta: ' + email + '\n'
      + (info.nome ? 'Nome na conta: ' + limpo_(info.nome, 80) + '\n' : '')
      + (aparelho ? 'Aparelho (informado pelo navegador): ' + aparelho + '\n' : '')
      + 'Quando: ' + quandoSp_(segAgora_(agora)) + '\n\n'
      + 'Nenhum dado foi enviado: o acesso foi bloqueado. Se foi um de vocês testando com outra conta, '
      + 'pode ignorar. Se não reconhece a conta e isso se repetir, não precisa fazer nada no app '
      + '(continua bloqueado), mas confira a lista ALLOWED_EMAILS.'
      + SEG_RODAPE_, agora);
  } catch (e) {
    console.warn('Alerta de login negado não enviado: ' + e);
  }
}

/**
 * Registra uma tentativa suspeita que só vira alerta quando se repete (credencial, link).
 * qual: para link, 'agenda' | 'relogio' | 'familia'.
 */
function suspeita_(tipo, qual, agora) {
  try {
    agora = segAgora_(agora);
    var limite = SEG_LIMITE[tipo];
    if (!limite) return;
    var cache = CacheService.getScriptCache();
    var chave = 'seg:' + tipo + ':' + Math.floor(agora / SEG_JANELA_MS);
    var n = Number(cache.get(chave) || 0) + 1;
    cache.put(chave, String(n), Math.ceil(SEG_JANELA_MS / 1000) + 60);
    if (qual) {
      var kq = chave + ':' + qual;
      cache.put(kq, String(Number(cache.get(kq) || 0) + 1), Math.ceil(SEG_JANELA_MS / 1000) + 60);
    }
    if (n !== limite) return;  // avisa uma vez, quando cruza o limite
    var pausa = 'segpausa:' + tipo;
    if (cache.get(pausa)) return;
    cache.put(pausa, '1', SEG_PAUSA_S[tipo]);

    var onde = '';
    if (tipo === 'link') {
      onde = Object.keys(SEG_LINKS).filter(function (k) { return Number(cache.get(chave + ':' + k) || 0) > 0; })
        .map(function (k) { return SEG_LINKS[k]; }).join(', ');
    }
    var detalhe = tipo === 'link'
      ? limite + '+ tentativas em 10 min' + (onde ? ' (' + onde + ')' : '')
      : limite + '+ tentativas em 10 min';
    audit_('(anônimo)', 'seguranca.' + tipo, detalhe);
    anotarSeg_(tipo, detalhe, agora);

    var corpo = tipo === 'credencial'
      ? 'Nos últimos 10 minutos, chegaram ' + limite + ' ou mais pedidos ao app com sessão adulterada ou '
        + 'login inválido (sem passar pelo Google).\n\nQuando: ' + quandoSp_(agora) + '\n\n'
        + 'Todos foram recusados e nenhum dado saiu. Se continuar, dá para derrubar todas as sessões: '
        + 'no Apps Script, rode a função revogarSessoes (vocês entram de novo com o Google).'
      : 'Nos últimos 10 minutos, alguém abriu ' + limite + ' ou mais vezes um endereço secreto errado'
        + (onde ? ' (' + onde + ')' : '') + '.\n\nQuando: ' + quandoSp_(agora) + '\n\n'
        + 'Todos foram recusados e nenhum dado saiu. Pode ser um calendário ou link antigo que ficou '
        + 'assinado em algum aparelho. Se não for, troque o endereço no app (Mais → Agenda, Apple Watch '
        + 'ou Link da família).';
    emailSeg_(tipo === 'credencial' ? 'tentativas de acesso com sessão inválida' : 'tentativas com endereço secreto errado',
      corpo + SEG_RODAPE_, agora);
  } catch (e) {
    console.warn('Registro de segurança falhou: ' + e);
  }
}

/** E-mail mascarado para mostrar no app: hi•••@gmail.com. */
function mascararEmail_(e) {
  var m = /^([^@]{0,2})[^@]*(@.+)$/.exec(String(e || ''));
  return m ? m[1] + '•••' + m[2] : '';
}

/** Resumo para a tela Mais. */
function infoSeguranca_() {
  var p = PropertiesService.getScriptProperties();
  var para = '';
  try { para = mascararEmail_(destinoAlerta_()); } catch (e) { para = ''; }
  return {
    ligado: p.getProperty('SEGURANCA_ALERTAS') !== '0',
    para: para,
    eventos: lerSegLog_(p).map(function (x) { return { quando: x.q, tipo: x.t, nome: SEG_NOMES[x.t] || x.t, detalhe: x.d }; }),
  };
}

/** Ação do app: manda um e-mail de teste para conferir que os alertas chegam. */
function handleSegurancaTeste_(params, email) {
  var cache = CacheService.getScriptCache();
  if (cache.get('segteste')) throw apiError_('RATE_LIMITED', 'Já mandei um teste há pouco. Tente de novo em 10 minutos.');
  cache.put('segteste', '1', 600);
  var mandou = emailSeg_('teste do alerta de segurança',
    'Este é um teste pedido no app (Mais → Segurança).\n\nQuando: ' + quandoSp_(Date.now()) + '\n\n'
    + 'Se este e-mail chegou, os alertas de segurança estão funcionando.' + SEG_RODAPE_);
  if (!mandou) throw apiError_('UNAVAILABLE', 'Alertas desligados ou teto de e-mails de segurança do dia atingido.');
  audit_(email, 'seguranca.teste', 'E-mail de teste do alerta');
  anotarSeg_('teste', 'pedido no app', Date.now());
  return { ok: true, para: mascararEmail_(destinoAlerta_()) };
}

/** Utilitário para o dono, no editor: derruba todas as sessões (todo mundo entra de novo com o Google). */
function revogarSessoes() {
  var p = PropertiesService.getScriptProperties();
  var v = Number(p.getProperty('SESSION_VERSION') || 1) + 1;
  p.setProperty('SESSION_VERSION', String(v));
  PROPS_ = null; // relê as propriedades nesta mesma execução
  console.log('Sessões revogadas. SESSION_VERSION agora é ' + v + '.');
}
