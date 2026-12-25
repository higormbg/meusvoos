/**
 * Registro das sincronizações (aparece em Mais › Sincronização).
 * Cada rotina grava o resultado da última execução (SYNC_<rotina>) e, quando algo aconteceu
 * (consultou, cadastrou, avisou) ou deu erro, uma linha no histórico (SYNC_LOG, últimas ~60).
 * Rotinas: monitor (API de voos + lembretes), gmail (e-mails de alteração), reservas (cadastro
 * pelo e-mail), email (aviso por e-mail), push (aviso no celular), agenda (leitura do calendário),
 * relogio (Apple Watch pelo app Atalhos), backup (cópia mensal da planilha), acompanhar
 * (link público de acompanhamento aberto) , precos (aviso de preço de
 * passagem), cambio (aviso de câmbio) e posicao (avião em tempo real).
 * Guarda só contagens e mensagens de erro, nunca dados de voo nem de e-mail.
 */

var SYNC_ROTINAS_ = ['monitor', 'gmail', 'reservas', 'push', 'email', 'agenda', 'relogio', 'backup', 'acompanhar', 'precos', 'cambio', 'posicao'];

function registrarSync_(rotina, ok, msg, relevante) {
  try {
    var p = propsScript_();
    var item = { q: agoraIso_(), ok: !!ok, m: str_(msg).replace(/\s+/g, ' ').slice(0, 160) };
    p.setProperty('SYNC_' + rotina, JSON.stringify(item));
    if (ok && !relevante) return;
    var log = [];
    try { log = JSON.parse(p.getProperty('SYNC_LOG') || '[]'); } catch (e) { log = []; }
    log.push({ q: item.q, r: rotina, ok: item.ok, m: item.m });
    log = log.slice(-60);
    while (log.length > 1 && JSON.stringify(log).length > 8500) log.shift();
    p.setProperty('SYNC_LOG', JSON.stringify(log));
  } catch (e) {
    console.warn('Sync: ' + e);
  }
}

function statusSync_() {
  var p = propsScript_();
  var ler = function (k, padrao) { try { return JSON.parse(p.getProperty(k) || padrao); } catch (e) { return JSON.parse(padrao); } };
  var rotinas = {};
  SYNC_ROTINAS_.forEach(function (r) { rotinas[r] = ler('SYNC_' + r, 'null'); });
  return { rotinas: rotinas, historico: ler('SYNC_LOG', '[]').slice().reverse() };
}

function plural_(n, um, varios) { return n + ' ' + (n === 1 ? um : varios); }
