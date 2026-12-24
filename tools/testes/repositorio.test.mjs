// O repositório é público: barra e-mail real, ID de planilha, chave, senha, CPF e arquivo de dados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const raiz = new URL('../../', import.meta.url);
const arquivos = execSync('git ls-files', { cwd: raiz }).toString().trim().split('\n');
const PADROES = [
  [/(?<![A-Za-z0-9_-])1[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/, 'ID de planilha do Google'],
  [/[A-Za-z0-9._%+-]+@(gmail|hotmail|outlook|icloud|yahoo|live)\.[a-z.]{2,}/i, 'e-mail pessoal'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'chave privada'],
  [/gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{40,}|AIza[\w-]{35}|ya29\.[\w-]+|1\/\/0[\w-]{30,}|GOCSPX-[\w-]{20,}/, 'token de acesso'],
  [/\b(SESSION_SECRET|CLIENT_SECRET|ADB_KEY|AVS_KEY|CAL_TOKEN|RELOGIO_TOKEN|PUSH_VAPID_D)\b['"]?\s*[:=]\s*['"][^'"\s]{20,}['"]/, 'segredo no código'],
  [/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/, 'CPF'],
];
// Exemplos de preenchimento usados na documentação.
const EXEMPLOS = /\b(seu|seu-email|dela|email-dela)@gmail\.com\b/g;

test('nenhum dado pessoal ou segredo no repositório público', () => {
  const achados = [];
  for (const f of arquivos) {
    if (/\.(xlsx?|csv|ofx|qfx|pdf|ics|env|pem|key)$|clasprc|credentials/i.test(f)) achados.push(`${f}: arquivo de dados ou credencial`);
    if (/\.(png|jpe?g|woff2|ico|gif|webp)$|\/vendor\/|package-lock\.json$|repositorio\.test\.mjs$/i.test(f)) continue;
    const txt = readFileSync(new URL(f, raiz), 'utf8').replace(EXEMPLOS, '');
    for (const [re, nome] of PADROES) if (re.test(txt)) achados.push(`${f}: ${nome}`); // sem mostrar o valor: o log é público
  }
  assert.deepEqual(achados, []);
});
