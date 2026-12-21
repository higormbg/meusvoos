/**
 * Autenticação e sessão.
 * Segredos e configuração ficam em Script Properties (nunca no código):
 *   GOOGLE_CLIENT_ID, ALLOWED_EMAILS, SPREADSHEET_ID, SESSION_SECRET, SESSION_VERSION, ADB_KEY
 */

var SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;   // 7 dias
var SESSION_RENEW_BELOW = 3 * 24 * 60 * 60;   // faltando menos de 3 dias, a API devolve uma sessão nova
var ALERT_THROTTLE_SECONDS = 60 * 60;          // no máximo 1 alerta por e-mail negado por hora
var VALID_ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

// Lidas uma vez por execução (cada chamada à API é uma execução nova).
var PROPS_ = null;
// Padrões públicos: o Client ID do OAuth é público (está no app). A lista de acesso, se não for
// preenchida, é só o dono do script.
var PADROES_ = { GOOGLE_CLIENT_ID: '408089292111-hr51798btbhq1uh8p3h8s43smfoe5jnt.apps.googleusercontent.com' };
function prop_(key) {
  if (!PROPS_) PROPS_ = PropertiesService.getScriptProperties().getProperties();
  var value = PROPS_[key] || PADROES_[key];
  if (!value && key === 'ALLOWED_EMAILS') value = Session.getEffectiveUser().getEmail();
  if (!value) throw apiError_('MISCONFIGURED', 'Propriedade ausente: ' + key);
  return value;
}

function allowedEmails_() {
  return prop_('ALLOWED_EMAILS').split(',').map(function (e) { return e.trim().toLowerCase(); }).filter(String);
}

function isAllowed_(email) {
  return allowedEmails_().indexOf(String(email || '').toLowerCase()) !== -1;
}

/**
 * Valida o ID token do Google no endpoint oficial tokeninfo e aplica todas as checagens.
 * Retorna o e-mail verificado ou lança erro.
 */
function verifyGoogleIdToken_(idToken) {
  if (!idToken || typeof idToken !== 'string' || idToken.length > 4096) {
    throw apiError_('UNAUTHENTICATED', 'Token ausente ou inválido.');
  }
  var res = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
    { muteHttpExceptions: true }
  );
  if (res.getResponseCode() !== 200) throw suspeito_(apiError_('UNAUTHENTICATED', 'Token recusado pelo Google.'));
  var info = JSON.parse(res.getContentText());
  var now = Math.floor(Date.now() / 1000);

  if (info.aud !== prop_('GOOGLE_CLIENT_ID')) throw suspeito_(apiError_('UNAUTHENTICATED', 'Audiência inválida.'));
  if (VALID_ISSUERS.indexOf(info.iss) === -1) throw suspeito_(apiError_('UNAUTHENTICATED', 'Emissor inválido.'));
  if (!info.exp || Number(info.exp) <= now) throw apiError_('UNAUTHENTICATED', 'Token expirado.');
  if (String(info.email_verified) !== 'true') throw apiError_('UNAUTHENTICATED', 'E-mail não verificado.');
  if (!isAllowed_(info.email)) {
    var denied = apiError_('FORBIDDEN', 'E-mail sem acesso.');
    denied.email = String(info.email).toLowerCase(); // só para o alerta; não volta ao cliente
    denied.nome = info.name ? String(info.name) : '';
    throw denied;
  }

  return String(info.email).toLowerCase();
}

/** Marca um erro de credencial que conta para o alerta de tentativas repetidas (Seguranca.gs). */
function suspeito_(err) {
  err.suspeita = true;
  return err;
}

// ---------- Sessão própria assinada (HMAC-SHA256) ----------

function b64url_(bytesOrString) {
  return Utilities.base64EncodeWebSafe(bytesOrString).replace(/=+$/, '');
}

function b64urlDecodeToString_(s) {
  var pad = s.length % 4 === 0 ? '' : '===='.slice(s.length % 4);
  return Utilities.newBlob(Utilities.base64DecodeWebSafe(s + pad)).getDataAsString();
}

function sign_(payloadB64) {
  return b64url_(Utilities.computeHmacSha256Signature(payloadB64, prop_('SESSION_SECRET')));
}

function constantTimeEquals_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function issueSession_(email) {
  var payload = {
    email: email,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
    v: Number(prop_('SESSION_VERSION')),
  };
  var payloadB64 = b64url_(JSON.stringify(payload));
  return payloadB64 + '.' + sign_(payloadB64);
}

/** Valida a sessão e devolve { email, exp }. Revalida a lista de acesso a cada chamada. */
function verifySession_(token) {
  if (!token || typeof token !== 'string' || token.length > 2048) throw apiError_('UNAUTHENTICATED', 'Sessão ausente.');
  var parts = token.split('.');
  if (parts.length !== 2) throw suspeito_(apiError_('UNAUTHENTICATED', 'Sessão malformada.'));
  if (!constantTimeEquals_(sign_(parts[0]), parts[1])) throw suspeito_(apiError_('UNAUTHENTICATED', 'Assinatura inválida.'));

  var payload = JSON.parse(b64urlDecodeToString_(parts[0]));
  if (!payload.exp || payload.exp <= Math.floor(Date.now() / 1000)) throw apiError_('UNAUTHENTICATED', 'Sessão expirada.');
  if (payload.v !== Number(prop_('SESSION_VERSION'))) throw apiError_('UNAUTHENTICATED', 'Sessão revogada.');
  if (!isAllowed_(payload.email)) throw apiError_('FORBIDDEN', 'E-mail sem acesso.');
  return { email: payload.email, exp: payload.exp };
}

/** Sessão perto de vencer: emite uma nova (renovação enquanto o app é usado). */
function renewedSession_(session) {
  var faltam = session.exp - Math.floor(Date.now() / 1000);
  return faltam < SESSION_RENEW_BELOW ? issueSession_(session.email) : null;
}

// O alerta de conta sem acesso (alertDeniedLogin_) e os demais alertas ficam em Seguranca.gs.

/** Limite simples: N requisições por minuto por usuário (ou por "anon" antes do login). */
function rateLimit_(key, maxPerMinute) {
  var cache = CacheService.getScriptCache();
  var bucket = 'rl:' + key + ':' + Math.floor(Date.now() / 60000);
  var count = Number(cache.get(bucket) || 0) + 1;
  cache.put(bucket, String(count), 70);
  if (count > maxPerMinute) throw apiError_('RATE_LIMITED', 'Muitas requisições. Tente em instantes.');
}

/** Utilitário para o mantenedor: gera um segredo aleatório para SESSION_SECRET. Rodar no editor. */
function generateSessionSecret() {
  var bytes = [];
  for (var i = 0; i < 4; i++) bytes = bytes.concat(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Date.now() + Math.random()));
  Logger.log(b64url_(bytes));
}
