// Testes do monitor (api/*.gs) com Apps Script simulado e respostas fictícias da API de voos.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// Utilities.formatDate(d, tz, 'Z') de verdade: "+0200", "-0300".
function zona(d, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  const min = Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - Math.floor(d.getTime() / 60000) * 60000) / 60000);
  const a = Math.abs(min);
  return (min < 0 ? '-' : '+') + String(Math.floor(a / 60)).padStart(2, '0') + String(a % 60).padStart(2, '0');
}
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import cripto from 'node:crypto';

// Base de aeroportos mínima (mesmo formato de web/data/aeroportos.json).
const AEROPORTOS = {
  POA: ['Salgado Filho', 'Porto Alegre', 'BR', 0, 0, 'America/Sao_Paulo'], GRU: ['Guarulhos', 'São Paulo', 'BR', 0, 0, 'America/Sao_Paulo'],
  CGH: ['Congonhas', 'São Paulo', 'BR', 0, 0, 'America/Sao_Paulo'], FCO: ['Fiumicino', 'Roma', 'IT', 0, 0, 'Europe/Rome'],
  MCZ: ['', 'Maceió', 'BR', 0, 0, 'America/Maceio'], VCP: ['Viracopos', 'Campinas', 'BR', 0, 0, 'America/Sao_Paulo'],
  MIA: ['', 'Miami', 'US', 0, 0, 'America/New_York'], IDA: ['', 'Idaho Falls', 'US', 0, 0, 'America/Boise'],
};

function ambiente(respostas) {
  const props = { SPREADSHEET_ID: 'x', ALLOWED_EMAILS: 'a@b.com', ADB_KEY: 'k' };
  const linhas = [];
  let cab = null;
  let maxCols = 30;
  const sheet = {
    getLastRow: () => (cab ? 1 + linhas.length : 0),
    getLastColumn: () => (cab ? cab.length : 0),
    getRange: (r, c, nr, nc) => ({
      getValues: () => (r === 1 ? [cab] : linhas.slice(r - 2, r - 2 + nr).map((l) => [...l])),
      setValues: (vals) => { if (r === 1) cab = vals[0]; else vals.forEach((v, i) => { linhas[r - 2 + i] = v; }); return { setFontWeight() {} }; },
      setNumberFormat() {}, setFontWeight() {},
    }),
    appendRow: (v) => { linhas.push(v); },
    setFrozenRows() {}, deleteRow: (n) => linhas.splice(n - 2, 1),
    getMaxColumns: () => maxCols, getMaxRows: () => 1000, insertColumnsAfter: (c, n) => { maxCols += n; },
  };
  const abas = {};
  const enviados = [];
  const ctx = {
    console, JSON, Math, Date, Number, String, Array, Object, RegExp, BigInt, isNaN, encodeURIComponent,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: (k) => { delete props[k]; }, getProperties: () => ({ ...props }), setProperties: (o) => Object.assign(props, o) }) },
    ContentService: { MimeType: { TEXT: 'text', ICAL: 'ical', JSON: 'json' }, createTextOutput: (t) => ({ texto: t, setMimeType(m) { this.tipo = m; return this; } }) },
    unescape,
    SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => abas[n] || null, insertSheet: (n) => { abas[n] = n === 'Voos' ? sheet : { ...mini(), }; return abas[n]; } }) },
    Utilities: {
      formatDate: (d, tz, f) => (f === 'Z' ? zona(d, tz) : f === 'HH:mm' ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d) : f === 'yyyy-MM-dd' ? new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d) : f === 'yyyy-MM' ? d.toISOString().slice(0, 7) : f === 'MM/yyyy' ? d.toISOString().slice(5, 7) + '/' + d.toISOString().slice(0, 4) : d.toISOString().slice(0, 10)),
      getUuid: () => cripto.randomUUID(), sleep: () => {},
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (alg, txt) => [...cripto.createHash('sha256').update(String(txt)).digest()].map((b) => (b > 127 ? b - 256 : b)),
      base64EncodeWebSafe: (b) => Buffer.from((typeof b === 'string' ? Buffer.from(b) : b.map((x) => x & 255))).toString('base64url') + '=',
    },
    UrlFetchApp: { fetchAll: (l) => l.map((x) => ctx.UrlFetchApp.fetch(x.url)), fetch: (url) => {
      if (String(url).includes('aeroportos.json')) return { getResponseCode: () => 200, getContentText: () => JSON.stringify(AEROPORTOS) };
      const r = respostas.shift(); return { getResponseCode: () => r.code, getContentText: () => JSON.stringify(r.body ?? '') };
    } },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    MailApp: { sendEmail: (m) => enviados.push(m) },
    CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
  };
  function mini() { const ls = []; let c = null; return { getLastRow: () => (c ? 1 + ls.length : 0), getLastColumn: () => (c ? c.length : 0), getRange: (r) => ({ getValues: () => [c], setValues: (v) => { if (r === 1) c = v[0]; else ls.push(...v); return { setFontWeight() {} }; }, setNumberFormat() {}, setFontWeight() {} }), appendRow: (v) => ls.push(v), setFrozenRows() {}, linhas: ls }; }
  vm.createContext(ctx);
  const dir = new URL('../../api/', import.meta.url);
  readdirSync(dir).filter((f) => f.endsWith('.gs')).forEach((f) => vm.runInContext(readFileSync(new URL(f, dir), 'utf8'), ctx, { filename: f }));
  return { ctx, props, enviados, abas };
}

const adb = (o = {}) => [{
  number: 'LA 9001', status: o.status || 'Expected',
  departure: { airport: { iata: 'POA' }, scheduledTime: { utc: '2030-03-10 16:00Z', local: '2030-03-10 13:00-03:00' },
    ...(o.rev ? { revisedTime: { utc: o.rev[0], local: o.rev[1] } } : {}), terminal: o.terminal, gate: o.gate },
  arrival: { airport: { iata: 'GRU' }, scheduledTime: { utc: '2030-03-10 17:50Z', local: '2030-03-10 14:50-03:00' } },
  aircraft: { reg: 'PR-MYV', model: 'Airbus A320 NEO' },
}];

const voo = () => ({ id: 'v1', voo: 'LA 9001', data: '2030-03-10', origem: 'POA', destino: 'GRU', partida: '13:00', chegada: '14:50', partida_utc: '2030-03-10T16:00:00.000Z', status: 'programado' });

test('lê a resposta do AeroDataBox', () => {
  const { ctx } = ambiente([{ code: 200, body: adb() }]);
  const r = ctx.consultarApi_('LA 9001', '2030-03-10');
  assert.equal(r.encontrado, true);
  const f = r.voos[0];
  assert.equal(f.origem, 'POA'); assert.equal(f.destino, 'GRU');
  assert.equal(f.partida, '13:00'); assert.equal(f.chegada, '14:50');
  assert.equal(f.duracao, 110); assert.equal(f.aeronave, 'A20N'); assert.equal(f.matricula, 'PR-MYV');
  assert.equal(ctx.usoApi_().unidades, 2);
});

test('atraso e portão geram avisos no dia do voo', () => {
  const { ctx } = ambiente([{ code: 200, body: adb({ status: 'Delayed', rev: ['2030-03-10 16:45Z', '2030-03-10 13:45-03:00'], gate: '7', terminal: '1' }) }]);
  const v = voo();
  const r = ctx.verificarVoo_(v, Date.parse('2030-03-10T10:00:00Z'));
  const tipos = Array.from(r.avisos, (a) => a.tipo).sort();
  assert.deepEqual(tipos, ['atraso', 'portao']);
  assert.equal(v.status, 'atrasado'); assert.equal(v.api_partida, '13:45'); assert.equal(v.api_portao, '7');
  // Segunda consulta com o mesmo atraso e portão: não repete aviso.
  const { ctx: c2 } = ambiente([{ code: 200, body: adb({ status: 'Delayed', rev: ['2030-03-10 16:45Z', '2030-03-10 13:45-03:00'], gate: '7' }) }]);
  assert.equal(c2.verificarVoo_(v, Date.parse('2030-03-10T11:00:00Z')).avisos.length, 0);
});

test('cancelamento e mudança de horário', () => {
  const { ctx } = ambiente([{ code: 200, body: adb({ status: 'Canceled' }) }]);
  const v = voo();
  const r = ctx.verificarVoo_(v, Date.parse('2027-03-01T10:00:00Z'));
  assert.equal(r.avisos[0].tipo, 'cancelado'); assert.equal(v.status, 'cancelado');
  const { ctx: c2 } = ambiente([{ code: 200, body: adb() }]);
  const v2 = { ...voo(), partida: '12:30' };
  const r2 = c2.verificarVoo_(v2, Date.parse('2027-03-01T10:00:00Z'));
  assert.equal(r2.avisos[0].tipo, 'horario'); assert.equal(v2.partida, '13:00'); assert.equal(v2.status, 'alterado');
});

test('voo não encontrado: aviso só perto do dia e na segunda vez', () => {
  const { ctx } = ambiente([{ code: 204 }, { code: 204 }]);
  const v = voo();
  assert.equal(ctx.verificarVoo_(v, Date.parse('2030-03-09T10:00:00Z')).avisos.length, 0);
  assert.equal(ctx.verificarVoo_(v, Date.parse('2030-03-09T16:00:00Z')).avisos[0].tipo, 'sumiu');
});

test('cota: para antes do limite e guarda o fim para o dia do voo', () => {
  const { ctx, props } = ambiente([]);
  props[ctx.chaveUso_()] = '300';
  assert.equal(ctx.podeConsultar_(200), false);
  assert.equal(ctx.podeConsultar_(10), true);
  props[ctx.chaveUso_()] = '389';
  assert.equal(ctx.podeConsultar_(1), false);
});

test('teste do AeroDataBox vencido: troca sozinho para o Aviationstack', () => {
  const avs = { data: [{ flight_date: '2030-03-10', flight_status: 'scheduled', departure: { iata: 'POA', scheduled: '2030-03-10T13:00:00+00:00' }, arrival: { iata: 'GRU', scheduled: '2030-03-10T14:50:00+00:00' } }] };
  const { ctx, props } = ambiente([{ code: 403 }, { code: 200, body: avs }, { code: 200, body: avs }]);
  props.AVS_KEY = 'x';
  assert.equal(ctx.fornecedor_(), 'aerodatabox');
  const r = ctx.consultarApi_('LA 9001', '2030-03-10');
  assert.equal(r.voos[0].origem, 'POA');
  assert.equal(ctx.fornecedor_(), 'aviationstack');
  // Próxima consulta já vai direto ao Aviationstack.
  assert.equal(ctx.consultarApi_('LA 9001', '2030-03-10').voos[0].destino, 'GRU');
});

test('cadastro de voo futuro: usa rota e horário de costume', () => {
  const avs = { data: [{ flight_date: '2030-03-08', flight_status: 'landed', departure: { iata: 'POA', scheduled: '2030-03-08T13:00:00+00:00', delay: 20 }, arrival: { iata: 'GRU', scheduled: '2030-03-08T14:50:00+00:00' }, aircraft: { registration: 'PR-XYZ' } }] };
  const { ctx, props } = ambiente([{ code: 200, body: avs }, { code: 200, body: avs }]);
  delete props.ADB_KEY; props.AVS_KEY = 'x';
  // O monitor não aceita outro dia como se fosse o voo.
  assert.equal(ctx.consultarApi_('LA 9001', '2030-06-12').encontrado, false);
  const f = ctx.consultarApi_('LA 9001', '2030-06-12', { modelo: true }).voos[0];
  assert.equal(f.modelo, '2030-03-08'); assert.equal(f.data, '2030-06-12');
  assert.equal(f.partida, '13:00'); assert.equal(f.chegada, '14:50');
  assert.equal(f.matricula, ''); assert.equal(f.atraso, 0); assert.equal(f.chegou, false);
});

test('intervalo entre consultas', () => {
  const { ctx } = ambiente([]);
  assert.equal(ctx.intervaloMs_(24 * 60) / 3600e3, 168);
  assert.equal(ctx.intervaloMs_(24 * 10) / 3600e3, 72);
  assert.equal(ctx.intervaloMs_(30) / 3600e3, 6);
  assert.equal(ctx.intervaloMs_(2) / 3600e3, 1);
  // Só com Aviationstack: nada antes da véspera.
  const { ctx: c2, props } = ambiente([]);
  delete props.ADB_KEY; props.AVS_KEY = 'x';
  assert.equal(c2.intervaloMs_(24 * 10) / 3600e3, 24 * 10 - 30);
  assert.equal(c2.intervaloMs_(20) / 3600e3, 6);
});

test('números de voo nos e-mails', () => {
  const { ctx } = ambiente([]);
  const n = ctx.numerosDeVoo_('Seu voo LA9001 de 10/03 foi alterado. Novo voo: LA 3217 e JJ-04567');
  assert.ok(n['LA 9001']); assert.ok(n['LA 3217']); assert.ok(n['JJ 4567']);
});

test('aviationstack: hora local e atraso', () => {
  const { ctx, props } = ambiente([{ code: 200, body: { data: [{ flight_date: '2030-03-10', flight_status: 'scheduled', departure: { iata: 'POA', scheduled: '2030-03-10T13:00:00+00:00', estimated: '2030-03-10T13:40:00+00:00', delay: 40, gate: '3' }, arrival: { iata: 'GRU', scheduled: '2030-03-10T14:50:00+00:00' }, aircraft: null }] } }]);
  delete props.ADB_KEY; props.AVS_KEY = 'x';
  const r = ctx.consultarApi_('LA 9001', '2030-03-10');
  assert.equal(r.voos[0].partida, '13:00'); assert.equal(r.voos[0].rev_partida, '13:40'); assert.equal(r.voos[0].atraso, 40);
});

test('texto que parece fórmula vai para a planilha como texto', () => {
  const { ctx } = ambiente([]);
  assert.equal(ctx.seguro_('=IMPORTXML("x")'), `'=IMPORTXML("x")`);
  assert.equal(ctx.seguro_('+55'), "'+55");
  assert.equal(ctx.seguro_('@x'), "'@x");
  assert.equal(ctx.seguro_('LA 9001'), 'LA 9001');
  assert.equal(ctx.seguro_('05:30'), '05:30');
  assert.equal(ctx.seguro_(''), '');
});

test('voo longe demais: AeroDataBox usa o mesmo voo na semana como modelo', () => {
  const perto = [{ number: 'G3 9001', status: 'Expected', departure: { airport: { iata: 'POA' }, scheduledTime: { local: '2030-03-14 20:20-03:00', utc: '2030-03-14 23:20Z' } }, arrival: { airport: { iata: 'CGH' }, scheduledTime: { local: '2030-03-14 22:00-03:00', utc: '2030-03-15 01:00Z' } }, aircraft: { model: 'Boeing 737-700' } }];
  const { ctx } = ambiente([{ code: 204 }, { code: 200, body: perto }]);
  const r = ctx.consultarApi_('G3 9001', '2030-11-07', { modelo: true });
  assert.equal(r.encontrado, true);
  const f = r.voos[0];
  assert.equal(f.origem, 'POA'); assert.equal(f.destino, 'CGH'); assert.equal(f.partida, '20:20'); assert.equal(f.data, '2030-11-07');
  assert.ok(f.modelo); assert.equal(f.partida_utc.slice(0, 10), '2030-11-07');
  // Sem a opção de modelo (monitor), não inventa nada.
  const { ctx: c2 } = ambiente([{ code: 204 }]);
  assert.equal(c2.consultarApi_('G3 9001', '2030-11-07').encontrado, false);
});

test('edição: voo cancelado trocado por outro volta a Programado e zera o acompanhamento', () => {
  const { ctx } = ambiente([]);
  const antes = { voo: 'LA 9001', data: '2099-06-12', partida: '13:00', status: 'cancelado', notas: 'Viagem', api_status: 'Canceled', api_checado: 'x', api_proxima: 'y', api_falhas: '2', criado: 'c' };
  const v = ctx.validarVoo_({ voo: 'LA 9002', data: '2099-06-12', partida: '13:45', status: 'cancelado', notas: 'Viagem' }, antes);
  assert.equal(v.status, 'programado');
  assert.equal(v.api_status, ''); assert.equal(v.api_proxima, ''); assert.equal(v.api_falhas, ''); assert.equal(v.criado, 'c');
  assert.match(v.notas, /reacomodado \(antes LA 9001 12\/06 13:00\)/);
  // Mesmo voo, só mudou a nota: mantém a situação e o acompanhamento.
  const w = ctx.validarVoo_({ voo: 'LA 9001', data: '2099-06-12', status: 'cancelado', notas: 'x' }, antes);
  assert.equal(w.status, 'cancelado'); assert.equal(w.api_status, 'Canceled');
});

test('quem voou: nomes separados por vírgula, sem espaços sobrando', () => {
  const { ctx } = ambiente([]);
  assert.equal(ctx.validarVoo_({ voo: 'LA 9001', data: '2099-06-12', quem: ' Ana ,Beto,, ' }).quem, 'Ana, Beto');
  assert.equal(ctx.validarVoo_({ voo: 'LA 9001', data: '2099-06-12' }).quem, '');
  assert.equal(ctx.seguro_(ctx.validarVoo_({ voo: 'LA 9001', data: '2099-06-12', quem: '=Ana' }).quem), "'=Ana");
});

test('fuso: hora local de cada aeroporto vira UTC certo (com horário de verão)', () => {
  const { ctx } = ambiente([]);
  assert.equal(ctx.utcLocal_('2030-06-12', '17:50', 'America/Sao_Paulo'), '2030-06-12T20:50:00.000Z');
  assert.equal(ctx.utcLocal_('2030-06-13', '10:15', 'Europe/Rome'), '2030-06-13T08:15:00.000Z'); // CEST, UTC+2
  assert.equal(ctx.utcLocal_('2030-01-13', '10:15', 'Europe/Rome'), '2030-01-13T09:15:00.000Z'); // inverno, UTC+1
  // Aviationstack: hora local com +00:00 e o fuso no campo timezone.
  const f = ctx.lerAvs_({ flight_status: 'scheduled', departure: { iata: 'GRU', timezone: 'America/Sao_Paulo', scheduled: '2030-06-12T17:50:00+00:00' }, arrival: { iata: 'FCO', timezone: 'Europe/Rome', scheduled: '2030-06-13T10:15:00+00:00' } });
  assert.equal(f.partida_utc, '2030-06-12T20:50:00.000Z'); assert.equal(f.chegada_utc, '2030-06-13T08:15:00.000Z');
  assert.equal(f.duracao, 685); assert.equal(f.dias, 1);
});

test('conexão: avisa quando o atraso aperta ou derruba a conexão, uma vez por nível', () => {
  const { ctx } = ambiente([]);
  const agora = Date.parse('2030-06-12T12:00:00Z');
  const a = { id: 'a', voo: 'LA 9001', origem: 'POA', destino: 'GRU', data: '2030-06-12', partida: '13:45', chegada: '15:35', partida_utc: '2030-06-12T16:45:00.000Z', chegada_utc: '2030-06-12T18:35:00.000Z', status: 'atrasado', api_chegada: '17:20' };
  const b = { id: 'b', voo: 'LA 9002', origem: 'GRU', destino: 'FCO', data: '2030-06-12', partida: '17:50', chegada: '10:15', partida_utc: '2030-06-12T20:50:00.000Z', chegada_utc: '2030-06-13T08:15:00.000Z', status: 'programado' };
  let av = ctx.conexoesEmRisco_([a, b], agora);
  assert.equal(av.length, 1); assert.equal(av[0].tipo, 'conexao'); assert.match(av[0].mensagem, /apertada.*30 min/);
  assert.equal(ctx.conexoesEmRisco_([a, b], agora).length, 0); // não repete
  a.api_chegada = '18:05';
  av = ctx.conexoesEmRisco_([a, b], agora);
  assert.equal(av.length, 1); assert.match(av[0].mensagem, /não fecha/);
  // Folga boa: nada.
  const { ctx: c2 } = ambiente([]);
  assert.equal(c2.conexoesEmRisco_([{ ...a, api_chegada: '' }, b], agora).length, 0);
});


// ---------- Reservas pelo e-mail ----------

const EMAIL_AGENCIA = `Núm. pedido 1234567
Olá Ana Souza, seu pedido está aprovado!
Porto Alegre - Sao Paulo Voo de Ida e Volta , 2 passageiros
  Ida Gol (73G)
Qui - 7 mar 2030
20:20
Duração 01h40 - Voo: G3 9287
22:00
POA
Salgado Filho
CGH
Congonhas
Voo Direto Tarifa: LIGHT
  Volta LATAM (320)
Dom - 10 mar 2030
22:50
Duração 01h45 - Voo: LA 9678
00:35
GRU
Guarulhos
POA
Salgado Filho
Detalhes dos Viajantes
Data de nascimento 12/03/2031
Localizador(es) IDA
Total da viagem R$ 1.356,98`;

const EMAIL_CIA = `---------- Mensagem encaminhada ---------
De: Companhia <no-reply@exemplo.com>
Data: qua., 11 de jan. de 2030 às 22:48
Assunto: Sua reserva está confirmada
Código de reserva: XKQ7PZ
Passageiro: BETO LIMA
Voo LA9001 · 12 jun 2030 · Porto Alegre (POA) 13:45 → São Paulo (GRU) 15:35
Voo LA 9120 · 12 jun 2030 · São Paulo (GRU) 17:50 → Roma (FCO) 10:15 (+1) · 2h15 de conexão em GRU
Emitido em 10/01/2030`;

test('e-mail de agência: dois trechos com data, horários e aeroportos; ignora duração e nascimento', () => {
  const { ctx } = ambiente([]);
  const t = ctx.trechosDoTexto_(ctx.limparTextoEmail_(EMAIL_AGENCIA));
  assert.deepEqual(JSON.parse(JSON.stringify(t)), [
    { voo: 'G3 9287', data: '2030-03-07', partida: '20:20', chegada: '22:00', origem: 'POA', destino: 'CGH' },
    { voo: 'LA 9678', data: '2030-03-10', partida: '22:50', chegada: '00:35', origem: 'GRU', destino: 'POA' },
  ]);
  assert.equal(ctx.pessoasNoTexto_(EMAIL_AGENCIA, ['Ana', 'Beto', 'Caio']), 'Ana, Beto');
});

test('e-mail encaminhado: tira o cabeçalho, lê localizador e conexão sem confundir com horário', () => {
  const { ctx } = ambiente([]);
  const limpo = ctx.limparTextoEmail_(EMAIL_CIA);
  const t = JSON.parse(JSON.stringify(ctx.trechosDoTexto_(limpo)));
  assert.deepEqual(t, [
    { voo: 'LA 9001', data: '2030-06-12', partida: '13:45', chegada: '15:35', origem: 'POA', destino: 'GRU' },
    { voo: 'LA 9120', data: '2030-06-12', partida: '17:50', chegada: '10:15', origem: 'GRU', destino: 'FCO' },
  ]);
  assert.equal(ctx.localizadorDoTexto_(limpo), 'XKQ7PZ');
  assert.equal(ctx.pessoasNoTexto_(limpo, ['Ana', 'Beto']), 'Beto');
});

test('importar: cadastra voo futuro com UTC e duração, não duplica e completa trecho antigo sem número', () => {
  const { ctx } = ambiente([]);
  const voos = [
    { id: 'old1', voo: 'AD', data: '2021-07-22', origem: 'POA', destino: 'VCP', status: 'realizado', notas: 'Viagem' },
  ];
  voos.forEach((v) => ctx.gravarVoo_(v));
  const lidos = ctx.lerVoos_();
  const av = ctx.importarTexto_('Fwd: Sua reserva', EMAIL_CIA, lidos, ['Ana', 'Beto']);
  assert.equal(av.length, 2);
  assert.equal(av[0].tipo, 'importado');
  const novo = ctx.lerVoos_().find((v) => v.voo === 'LA 9120');
  assert.equal(novo.partida_utc, '2030-06-12T20:50:00.000Z');
  assert.equal(novo.chegada_utc, '2030-06-13T08:15:00.000Z');
  assert.equal(String(novo.dias), '1');
  assert.equal(String(novo.duracao), '685');
  assert.equal(novo.reserva, 'XKQ7PZ');
  assert.equal(novo.quem, 'Beto');
  assert.equal(novo.fonte, 'gmail');
  // De novo: nada muda.
  assert.equal(ctx.importarTexto_('Fwd: Sua reserva', EMAIL_CIA, ctx.lerVoos_(), ['Ana', 'Beto']).length, 0);
  // E-mail antigo encaminhado: completa o número do trecho sem número (data 1 dia antes).
  const antigo = 'Voo AD 4123 · 21 jul 2021 · Porto Alegre (POA) 23:05 → Campinas (VCP) 00:55';
  const a2 = ctx.importarTexto_('Enc: Azul', antigo, ctx.lerVoos_(), ['Ana']);
  assert.equal(a2[0].tipo, 'completado');
  const old = ctx.lerVoos_().find((v) => v.id === 'old1');
  assert.equal(old.voo, 'AD 4123'); assert.equal(old.data, '2021-07-21'); assert.equal(old.partida, '23:05');
  assert.match(old.notas, /número e data pelo e-mail «Azul»/);
});

// ---------- Lembretes ----------

test('lembretes: check-in na janela da companhia e saída, uma vez; conexão entra no texto do primeiro', () => {
  const { ctx, props } = ambiente([]);
  const base = Date.parse('2030-06-12T16:45:00Z'); // 13:45 em Porto Alegre
  const voos = [
    { id: 'a1', voo: 'LA 9001', data: '2030-06-12', origem: 'POA', destino: 'GRU', partida: '13:45', chegada: '15:35', partida_utc: '2030-06-12T16:45:00.000Z', chegada_utc: '2030-06-12T18:35:00.000Z', status: 'programado', reserva: 'XKQ7PZ' },
    { id: 'a2', voo: 'LA 9120', data: '2030-06-12', origem: 'GRU', destino: 'FCO', partida: '17:50', chegada: '10:15', partida_utc: '2030-06-12T20:50:00.000Z', chegada_utc: '2030-06-13T08:15:00.000Z', status: 'programado' },
    { id: 'a3', voo: 'AD 9400', data: '2030-06-18', origem: 'POA', destino: 'VCP', partida: '08:00', status: 'programado' },
  ];
  const tipos = (xs) => JSON.parse(JSON.stringify(xs.map((a) => a.tipo + ':' + a.voo)));
  let av = ctx.lembretes_(voos, base - 47 * 3600e3);
  assert.deepEqual(tipos(av), ['checkin:LA 9001']);
  assert.match(av[0].mensagem, /LATAM abre 48 h antes.*Localizador XKQ7PZ.*Depois: LA 9120 GRU → FCO 17:50/);
  assert.equal(ctx.lembretes_(voos, base - 46 * 3600e3).length, 0);
  av = ctx.lembretes_(voos, base - 3.5 * 3600e3);
  assert.deepEqual(tipos(av), ['saida:LA 9001']);
  assert.match(av[0].mensagem, /chegar 3 h antes/); // a viagem segue para fora do país
  // Azul abre 72 h antes.
  av = ctx.lembretes_(voos, Date.parse('2030-06-18T11:00:00Z') - 71 * 3600e3);
  assert.deepEqual(tipos(av), ['checkin:AD 9400']);
  // Voo que passou: marca apagada.
  ctx.lembretes_(voos.slice(2), Date.parse('2030-06-18T11:00:00Z') - 70 * 3600e3);
  assert.ok(!Object.keys(props).some((k) => k.includes('_a1_')));
});

// ---------- Agenda ----------

test('agenda: link secreto devolve calendário com hora certa; token errado não', () => {
  const { ctx } = ambiente([]);
  ctx.gravarVoo_({ id: 'c1', voo: 'LA 9120', data: '2030-06-12', origem: 'GRU', destino: 'FCO', partida: '17:50', chegada: '10:15', dias: 1, status: 'programado', reserva: 'XKQ7PZ', quem: 'Ana, Beto' });
  ctx.gravarVoo_({ id: 'c2', voo: 'LA 9002', data: '2030-06-20', origem: 'FCO', destino: 'GRU', status: 'cancelado' });
  const tok = ctx.handleAgendaLink_({}, 'a@b.com').token;
  assert.equal(tok.length, 32);
  const r = ctx.doGet({ parameter: { cal: tok } });
  assert.equal(r.tipo, 'ical');
  assert.match(r.texto, /DTSTART:20300612T205000Z\r\nDTEND:20300613T081500Z/);
  assert.match(r.texto.replace(/\r\n /g, ''), /Localizador: XKQ7PZ\\nQuem: Ana e Beto/);
  assert.ok(!r.texto.includes('LA 9002'));
  assert.ok(r.texto.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
  assert.equal(ctx.doGet({ parameter: { cal: tok.slice(0, -1) + (tok.endsWith('0') ? '1' : '0') } }).texto, 'Not found');
  const novo = ctx.handleAgendaLink_({ novo: true }, 'a@b.com').token;
  assert.notEqual(novo, tok);
  assert.equal(ctx.doGet({ parameter: { cal: tok } }).texto, 'Not found');
});


// ---------- Sincronização e cancelamento ----------

test('sincronização: última execução de cada rotina e histórico só do que aconteceu ou deu erro', () => {
  const { ctx } = ambiente([]);
  ctx.registrarSync_('monitor', true, 'nenhum voo para consultar agora', false);
  ctx.registrarSync_('monitor', true, '2 voos consultados na API', true);
  ctx.registrarSync_('gmail', false, 'Gmail fora do ar');
  ctx.registrarSync_('agenda', true, 'calendário lido (3 voos)', false);
  const st = JSON.parse(JSON.stringify(ctx.statusSync_()));
  assert.equal(st.rotinas.monitor.m, '2 voos consultados na API');
  assert.equal(st.rotinas.agenda.ok, true);
  assert.equal(st.rotinas.push, null);
  assert.deepEqual(st.historico.map((h) => `${h.r}:${h.ok}`), ['gmail:false', 'monitor:true']);
  for (let i = 0; i < 200; i++) ctx.registrarSync_('monitor', false, 'erro '.repeat(30) + i);
  const h = ctx.statusSync_().historico;
  assert.ok(h.length <= 60 && JSON.stringify(h).length <= 8600);
  assert.match(h[0].m, /199$/);
});

test('monitor registra o resultado; cancelamento pede para ver o voo novo com a companhia', () => {
  const { ctx, enviados } = ambiente([{ code: 200, body: adb({ status: 'Canceled' }) }]);
  ctx.gravarVoo_({ ...voo(), partida_utc: new Date(Date.now() + 5 * 3600e3).toISOString(), data: new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10) });
  ctx.monitorar();
  const st = JSON.parse(JSON.stringify(ctx.statusSync_()));
  assert.equal(st.rotinas.monitor.ok, true);
  assert.match(st.rotinas.monitor.m, /1 voo consultado na API, 1 aviso/);
  assert.equal(st.rotinas.email.ok, true);
  assert.match(enviados[0].subject, /cancelado/);
  assert.match(enviados[0].body, /Veja com ela o voo novo/);
});

test('e-mail de cancelamento: sugere o voo novo da mesma origem, sem repetir voos que já tenho', () => {
  const { ctx } = ambiente([]);
  const v = { voo: 'LA 9001', data: '2030-06-12', origem: 'POA', destino: 'GRU' };
  const texto = `Seu voo LA 9001 de 12 jun 2030 foi cancelado.
Nova opção: Voo LA 9003 · 12 jun 2030 · Porto Alegre (POA) 16:10 → São Paulo (GRU) 17:55
Volta: Voo LA 9500 · 20 jun 2030 · São Paulo (GRU) 10:00 → Porto Alegre (POA) 11:40`;
  assert.equal(ctx.vooNovoNoEmail_(v, texto, []), 'LA 9003 (12/06, POA → GRU, 16:10)');
  assert.equal(ctx.vooNovoNoEmail_(v, texto, [{ voo: 'LA 9003', data: '2030-06-12' }]), '');
});


// ---------- Apple Watch (Atalhos) ----------

test('relógio: menu com links, próximo voo com contagem, check-in e conexão; viagem até voltar; token errado não', () => {
  const { ctx } = ambiente([]);
  const agora = Date.now();
  const dia = (n) => new Date(agora + n * 864e5).toISOString().slice(0, 10);
  const base = (d, h) => new Date(Date.parse(`${d}T${h}:00-03:00`)).toISOString();
  ctx.gravarVoo_({ id: 'r1', voo: 'LA 9001', data: dia(1), origem: 'POA', destino: 'GRU', partida: '13:45', chegada: '15:35', partida_utc: base(dia(1), '13:45'), chegada_utc: base(dia(1), '15:35'), status: 'programado', reserva: 'XKQ7PZ', quem: 'Ana, Beto', api_portao: '5' });
  ctx.gravarVoo_({ id: 'r2', voo: 'LA 9120', data: dia(1), origem: 'GRU', destino: 'FCO', partida: '17:50', partida_utc: base(dia(1), '17:50'), status: 'programado' });
  ctx.gravarVoo_({ id: 'r3', voo: 'LA 9121', data: dia(10), origem: 'FCO', destino: 'GRU', partida: '13:05', status: 'programado' });
  ctx.gravarVoo_({ id: 'r4', voo: 'LA 9002', data: dia(11), origem: 'GRU', destino: 'POA', partida: '22:50', status: 'programado' });
  ctx.gravarVoo_({ id: 'r5', voo: 'LA 9003', data: dia(30), origem: 'POA', destino: 'CGH', partida: '08:00', status: 'programado' });
  const tok = ctx.handleRelogioLink_({ base: 'https://script.google.com/macros/s/ABC_123/exec' }, 'a@b.com').token;
  const menu = JSON.parse(ctx.doGet({ parameter: { relogio: tok } }).texto);
  assert.deepEqual(Object.keys(menu), ['Próximo voo', 'Viagem', 'Avisos']);
  assert.equal(menu['Próximo voo'], ctx.doGet({ parameter: { relogio: tok, q: 'proximo' } }).texto);
  const prox = menu['Próximo voo'];
  assert.match(prox, /^LA 9001 · POA → GRU\n/);
  assert.match(prox, /Sai em \d+ h/);
  assert.match(prox, /portão 5/);
  assert.match(prox, /Check-in aberto/);
  assert.match(prox, /Conexão: LA 9120 GRU → FCO 17:50 \(2 h 15 min\)/);
  assert.match(prox, /Localizador XKQ7PZ\nAna e Beto$/);
  const vg = ctx.doGet({ parameter: { relogio: tok, q: 'viagem' } }).texto.split('\n');
  assert.equal(vg.length, 4);
  assert.match(vg[3], /LA 9002 GRU → POA/);
  assert.equal(ctx.doGet({ parameter: { relogio: tok.slice(0, -1) + (tok.endsWith('0') ? '1' : '0'), q: 'proximo' } }).texto, 'Not found');
  assert.equal(menu['Avisos'], 'Nenhum aviso.');
});


// ---------- Ao vivo, vigia e cota (0.9) ----------

const avs = (o = {}) => ({ data: [{
  flight_date: o.data || '2030-03-10', flight_status: o.status || 'scheduled',
  departure: { iata: 'POA', timezone: 'America/Sao_Paulo', scheduled: `${o.data || '2030-03-10'}T13:00:00+00:00`, estimated: `${o.data || '2030-03-10'}T13:00:00+00:00`,
    actual: o.decolou || null, actual_runway: o.decolou || null, delay: o.atraso || null, gate: o.portao || null, terminal: '1' },
  arrival: { iata: 'GRU', timezone: 'America/Sao_Paulo', scheduled: `${o.data || '2030-03-10'}T14:50:00+00:00`, estimated: o.prevChegada || `${o.data || '2030-03-10'}T14:50:00+00:00`,
    actual: o.pousou || null, actual_runway: o.pousou || null, gate: o.portaoChegada || null, terminal: '2', baggage: o.esteira || null },
  aircraft: { registration: 'PR-XBF', iata: '320', icao: 'A320' },
  live: o.live || null,
}] });

function soAvs(ctx, props) { delete props.ADB_KEY; props.AVS_KEY = 'k'; }

test('Aviationstack: lê decolagem e pouso reais, chegada, esteira e posição', () => {
  const { ctx } = ambiente([]);
  const f = JSON.parse(JSON.stringify(ctx.lerAvs_(avs({ status: 'active', decolou: '2030-03-10T13:12:00+00:00', live: { updated: '2030-03-10T16:40:00+00:00', latitude: -27.1, longitude: -49.2, altitude: 10600, direction: 40, speed_horizontal: 830, is_ground: false } }).data[0])));
  assert.equal(f.real_partida, '2030-03-10T16:12:00.000Z');
  assert.equal(f.decolou, true); assert.equal(f.chegou, false);
  assert.deepEqual(f.posicao, { lat: -27.1, lon: -49.2, alt: 10600, vel: 830, dir: 40, quando: '2030-03-10T16:40:00.000Z' });
  const g = JSON.parse(JSON.stringify(ctx.lerAvs_(avs({ status: 'landed', pousou: '2030-03-10T14:43:00+00:00', esteira: '5', portaoChegada: 'B12' }).data[0])));
  assert.equal(g.real_chegada, '2030-03-10T17:43:00.000Z');
  assert.equal(g.esteira, '5'); assert.equal(g.portao_chegada, 'B12'); assert.equal(g.chegou, true);
});

test('ao vivo: avisa decolou, pousou e esteira uma vez cada; voo vira Realizado e duração real', () => {
  const { ctx, props } = ambiente([
    { code: 200, body: avs({ status: 'active', decolou: '2030-03-10T13:12:00+00:00', live: { updated: '2030-03-10T16:40:00+00:00', latitude: -27, longitude: -49, altitude: 10600, speed_horizontal: 830, is_ground: false } }) },
    { code: 200, body: avs({ status: 'active', decolou: '2030-03-10T13:12:00+00:00' }) },
    { code: 200, body: avs({ status: 'landed', decolou: '2030-03-10T13:12:00+00:00', pousou: '2030-03-10T14:58:00+00:00' }) },
    { code: 200, body: avs({ status: 'landed', decolou: '2030-03-10T13:12:00+00:00', pousou: '2030-03-10T14:58:00+00:00', esteira: '5' }) },
  ]);
  soAvs(ctx, props);
  const v = { ...voo(), chegada_utc: '2030-03-10T17:50:00.000Z', duracao: 110 };
  const t = (iso) => Date.parse(iso);
  let r = ctx.verificarVoo_(v, t('2030-03-10T16:30:00Z'));
  assert.deepEqual(JSON.parse(JSON.stringify(r.avisos.map((a) => a.tipo))), ['decolou']);
  assert.match(r.avisos[0].mensagem, /decolou às 13:12 \(12 min de atraso\)/);
  assert.equal(JSON.parse(v.api_posicao).alt, 10600);
  r = ctx.verificarVoo_(v, t('2030-03-10T17:00:00Z'));
  assert.equal(r.avisos.length, 0);
  r = ctx.verificarVoo_(v, t('2030-03-10T18:00:00Z'));
  assert.deepEqual(JSON.parse(JSON.stringify(r.avisos.map((a) => a.tipo))), ['pousou']);
  assert.match(r.avisos[0].mensagem, /pousou em GRU às 14:58 \(8 min de atraso\)/);
  assert.notEqual(v.status, 'realizado'); // falta a esteira
  assert.equal(v.api_posicao, '');
  assert.equal(ctx.proximaConsultaMs_(v, t('2030-03-10T18:00:00Z')), 15 * 60000);
  r = ctx.verificarVoo_(v, t('2030-03-10T18:40:00Z'));
  assert.deepEqual(JSON.parse(JSON.stringify(r.avisos.map((a) => a.tipo))), ['esteira']);
  assert.match(r.avisos[0].mensagem, /bagagem na esteira 5, terminal 2/);
  assert.equal(v.status, 'realizado');
  assert.equal(String(v.duracao), '106');
});

test('voo longo: no meio do voo consulta a cada 3 h, perto do pouso mira a hora certa', () => {
  const { ctx } = ambiente([]);
  const v = { voo: 'LA 9120', data: '2030-06-12', origem: 'GRU', destino: 'FCO', partida: '17:50', chegada: '10:15', dias: 1,
    partida_utc: '2030-06-12T20:50:00.000Z', chegada_utc: '2030-06-13T08:15:00.000Z', real_partida: '2030-06-12T21:05:00.000Z', status: 'programado' };
  const H = 3600e3;
  assert.equal(ctx.proximaConsultaMs_(v, Date.parse('2030-06-12T22:00:00Z')), 3 * H);
  assert.equal(ctx.proximaConsultaMs_(v, Date.parse('2030-06-13T05:00:00Z')), 1.75 * H);
  assert.equal(ctx.proximaConsultaMs_(v, Date.parse('2030-06-13T07:05:00Z')), 78 * 60000, 'mira 8 min depois do pouso previsto');
  assert.equal(ctx.proximaConsultaMs_(v, Date.parse('2030-06-13T08:30:00Z')), 15 * 60000);
  assert.equal(ctx.proximaConsultaMs_(v, Date.parse('2030-06-13T10:00:00Z')), H, 'passou muito: volta ao normal');
  assert.equal(ctx.proximaConsultaMs_({ ...v, real_partida: '' }, Date.parse('2030-06-12T21:00:00Z')), 15 * 60000);
});

test('vigia: com sobra de cota, olha o horário de costume e avisa mudança uma vez; sem sobra, não gasta', () => {
  const agora = Date.parse('2030-05-20T12:00:00Z');
  const modelo = avs({ data: '2030-05-18' });
  modelo.data[0].departure.scheduled = '2030-05-18T14:10:00+00:00';
  const { ctx, props } = ambiente([{ code: 200, body: modelo }, { code: 200, body: modelo }]);
  soAvs(ctx, props);
  const v = { id: 'v9', voo: 'LA 9001', data: '2030-06-10', origem: 'POA', destino: 'GRU', partida: '13:00', chegada: '14:50', status: 'programado' };
  ctx.gravarVoo_(v);
  let av = ctx.vigia_(ctx.lerVoos_(), agora);
  assert.equal(av.length, 1);
  assert.match(av[0].mensagem, /tem saído às 14:10 \(visto em 18\/05\); aqui está 13:00/);
  const lido = ctx.lerVoos_()[0];
  assert.equal(lido.status, 'verificar');
  // Dois dias depois: ainda não é hora (de 7 em 7 dias a mais de uma semana do voo).
  assert.equal(ctx.vigia_(ctx.lerVoos_(), agora + 2 * 864e5).length, 0);
  // Oito dias depois: consulta de novo, mas o mesmo horário não gera aviso repetido.
  assert.equal(ctx.vigia_(ctx.lerVoos_(), agora + 8 * 864e5).length, 0);
  assert.equal(JSON.parse(ctx.lerVoos_()[0].api_vigia).p, '14:10');
  // Cota quase no fim: a vigia não consulta.
  props['USO_aviationstack_' + new Date().toISOString().slice(0, 7)] = '90';
  assert.equal(ctx.cotaLivre_(ctx.lerVoos_(), agora + 20 * 864e5) < 1, true);
});

test('previsão da cota: soma o que cada voo costuma gastar, por mês', () => {
  const { ctx, props } = ambiente([]);
  soAvs(ctx, props);
  const agora = Date.now();
  const em = (d) => new Date(agora + d * 864e5).toISOString().slice(0, 10);
  [['a', 40, 'POA', 'GRU', 110], ['b', 40, 'GRU', 'FCO', 685], ['c', 41, 'FCO', 'GRU', 720]].forEach(([id, d, o, de, dur]) =>
    ctx.gravarVoo_({ id, voo: 'LA 90' + id.charCodeAt(0), data: em(d), origem: o, destino: de, partida: '12:00', duracao: dur, status: 'programado' }));
  const p = JSON.parse(JSON.stringify(ctx.previsaoCota_(ctx.lerVoos_(), agora)));
  const total = p.reduce((s, x) => s + x.monitor, 0);
  assert.equal(total, 14 + 18 + 18);
  assert.equal(p[0].limite, 95);
});

test('AeroDataBox ativo: voo distante marcado pela regra do Aviationstack é consultado já (foto)', () => {
  const { ctx } = ambiente([{ code: 200, body: adb() }]);
  const futuro = new Date(Date.now() + 200 * 864e5).toISOString().slice(0, 10);
  ctx.gravarVoo_({ ...voo(), data: futuro, partida_utc: '', api_proxima: new Date(Date.now() + 180 * 864e5).toISOString(), api_checado: '' });
  ctx.monitorar();
  assert.notEqual(ctx.lerVoos_()[0].api_checado, '');
});

test('arquivos da API não repetem nomes de função (o Apps Script junta tudo num lugar só)', () => {
  const nomes = {};
  readdirSync(new URL('../../api/', import.meta.url)).filter((f) => f.endsWith('.gs')).forEach((f) => {
    const src = readFileSync(new URL(`../../api/${f}`, import.meta.url), 'utf8');
    for (const m of src.matchAll(/^function ([\w$]+)/gm)) { assert.ok(!nomes[m[1]], `${m[1]} em ${f} e ${nomes[m[1]]}`); nomes[m[1]] = f; }
  });
});

// ---------- Acompanhamento e backup ----------

test('acompanhar: link da viagem mostra só o necessário; expira, desativa e não vaza dados pessoais', () => {
  const { ctx } = ambiente([]);
  ctx.gravarVoo_({ id: 'a1', voo: 'LA 9120', data: '2030-06-12', origem: 'GRU', destino: 'FCO', partida: '17:50', chegada: '10:15', dias: 1, status: 'programado', reserva: 'XKQ7PZ', quem: 'Ana, Beto', assento: '12A', notas: 'nota pessoal', api_portao: 'B12' });
  ctx.gravarVoo_({ id: 'a2', voo: 'LA 9121', data: '2030-06-26', origem: 'FCO', destino: 'GRU', partida: '13:05', chegada: '19:55', status: 'programado', reserva: 'XKQ7PZ', quem: 'Ana, Beto' });
  ctx.gravarVoo_({ id: 'outro', voo: 'G3 9999', data: '2030-07-01', origem: 'POA', destino: 'GRU', status: 'programado' });
  const r = ctx.handleAcompLink_({ ids: ['a2', 'a1'], titulo: 'Roma' }, 'a@b.com');
  assert.equal(r.token.length, 32);
  assert.equal(ctx.handleAcompLink_({ ids: ['a1', 'a2'], titulo: 'Roma' }, 'a@b.com').token, r.token, 'mesma viagem, mesmo link');
  const out = JSON.parse(ctx.doGet({ parameter: { acomp: r.token } }).texto);
  assert.equal(out.ok, true);
  assert.equal(out.result.titulo, 'Roma');
  assert.deepEqual(out.result.trechos.map((t) => t.voo), ['LA 9120', 'LA 9121'], 'só os trechos da viagem, em ordem');
  const txt = JSON.stringify(out);
  ['XKQ7PZ', 'Ana', 'Beto', '12A', 'nota pessoal', 'G3 9999'].forEach((x) => assert.ok(!txt.includes(x), `não pode vazar: ${x}`));
  assert.equal(out.result.trechos[0].api_portao, 'B12');
  // Token errado, desativado ou vencido: não mostra nada.
  const errado = r.token.slice(0, -1) + (r.token.endsWith('0') ? '1' : '0');
  assert.equal(JSON.parse(ctx.doGet({ parameter: { acomp: errado } }).texto).ok, false);
  assert.equal(JSON.parse(ctx.acompanharGet_(r.token, Date.parse('2030-06-29T00:00:00Z')).texto).ok, false, 'vence 2 dias depois do pouso');
  assert.equal(ctx.listaAcomp_().length, 1);
  ctx.handleAcompDesligar_({ token: r.token }, 'a@b.com');
  assert.equal(JSON.parse(ctx.doGet({ parameter: { acomp: r.token } }).texto).ok, false);
  assert.equal(ctx.listaAcomp_().length, 0);
  assert.throws(() => ctx.handleAcompLink_({ ids: ['nao-existe'] }, 'a@b.com'), /apagado ou trocado/);
});

test('backup: copia Voos e Avisos uma vez por mês e guarda só as últimas 12 cópias', () => {
  const { ctx, props } = ambiente([]);
  ctx.gravarVoo_({ id: 'b1', voo: 'LA 9120', data: '2030-06-12', origem: 'GRU', destino: 'FCO', status: 'programado' });
  ctx.registrarAvisos_([{ voo: 'LA 9120', tipo: 'portao', mensagem: 'portão B12' }]);
  // Planilha de backup simulada: abas com nome; copyTo põe uma aba nova nela.
  const abasBk = [{ nome: 'Página1' }];
  const bk = {
    getId: () => 'BK',
    getSheets: () => abasBk.map((a) => ({ getName: () => a.nome, _a: a })),
    getSheetByName: (n) => { const a = abasBk.find((x) => x.nome === n); return a ? { getName: () => a.nome, _a: a } : null; },
    deleteSheet: (s) => { const i = abasBk.indexOf(s._a); if (i >= 0) abasBk.splice(i, 1); },
  };
  const principal = ctx.planilha_();
  ['Voos', 'Avisos'].forEach((n) => {
    const aba = principal.getSheetByName(n);
    aba.copyTo = () => { const a = { nome: `Cópia de ${n}` }; abasBk.push(a); return { setName: (x) => { a.nome = x; } }; };
  });
  let criadas = 0;
  ctx.SpreadsheetApp.create = () => { criadas += 1; return bk; };
  const abrir = ctx.SpreadsheetApp.openById;
  ctx.SpreadsheetApp.openById = (id) => (id === 'BK' ? bk : abrir(id));
  const t0 = Date.parse('2030-01-06T12:00:00Z');
  const r = ctx.backupMensal_(false, t0);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), { dia: '2030-01-06', voos: 1 });
  assert.deepEqual(abasBk.map((a) => a.nome).sort(), ['Avisos 2030-01-06', 'Voos 2030-01-06']);
  assert.equal(props.BACKUP_ID, 'BK');
  assert.equal(ctx.backupMensal_(false, t0 + 20 * 86400e3), null, 'menos de um mês: não copia');
  for (let s = 1; s <= 14; s++) ctx.backupMensal_(false, t0 + s * 30 * 86400e3);
  assert.equal(criadas, 1, 'usa sempre a mesma planilha de backup');
  const voos = abasBk.map((a) => a.nome).filter((n) => n.startsWith('Voos ')).sort();
  assert.equal(voos.length, 12);
  assert.equal(voos[0], 'Voos 2030-04-06');
  assert.equal(voos[11], 'Voos 2031-03-02');
  assert.match(ctx.statusSync_().rotinas.backup.m, /cópia de 2031-03-02/);
  props.BACKUP = '0';
  assert.equal(ctx.backupMensal_(true, t0 + 100 * 86400e3), null, 'BACKUP=0 desliga');
  assert.equal(ctx.infoBackup_().url, 'https://docs.google.com/spreadsheets/d/BK/edit');
});

test('segurança: alerta de conta sem acesso, tentativas repetidas, teto diário e teste', () => {
  const { ctx, props, enviados } = ambiente([]);
  // Cache de verdade (o padrão do ambiente não guarda nada).
  const mem = new Map();
  ctx.CacheService.getScriptCache = () => ({ get: (k) => (mem.has(k) ? mem.get(k) : null), put: (k, v) => { mem.set(k, String(v)); } });
  props.SESSION_SECRET = 'segredo-de-teste';
  props.SESSION_VERSION = '1';
  ctx.Utilities.computeHmacSha256Signature = (v, k) => [...cripto.createHmac('sha256', k).update(v).digest()].map((b) => (b > 127 ? b - 256 : b));
  ctx.Utilities.base64DecodeWebSafe = (s) => [...Buffer.from(s, 'base64url')];
  ctx.Utilities.newBlob = (b) => ({ getDataAsString: () => Buffer.from(b.map((x) => x & 255)).toString('utf8') });
  const t = Date.parse('2030-01-01T12:00:00Z');

  // Conta sem acesso: e-mail na hora, com aparelho; a mesma conta não repete na hora seguinte.
  ctx.alertDeniedLogin_({ email: 'estranho@exemplo.com', nome: 'Fulano', aparelho: 'Android · Chrome' }, t);
  ctx.alertDeniedLogin_({ email: 'estranho@exemplo.com' }, t + 60e3);
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].to, 'a@b.com');
  assert.match(enviados[0].subject, /acesso negada/);
  assert.match(enviados[0].body, /estranho@exemplo\.com/);
  assert.match(enviados[0].body, /Nome na conta: Fulano/);
  assert.match(enviados[0].body, /Android · Chrome/);
  assert.match(enviados[0].body, /Senha errada do Google/);

  // Sessão adulterada: só avisa ao chegar em 5 na janela de 10 min, e uma vez só.
  const post = (session) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ action: 'voos.listar', session }) } }).texto);
  for (let i = 0; i < 4; i++) assert.equal(post(i % 2 ? 'malformada' : 'eyJ4IjoxfQ.assinatura-falsa').error, 'UNAUTHENTICATED');
  assert.equal(enviados.length, 1, 'abaixo do limite: sem e-mail');
  post('eyJ4IjoxfQ.assinatura-falsa');
  assert.equal(enviados.length, 2);
  assert.match(enviados[1].subject, /sessão inválida/);
  assert.match(enviados[1].body, /revogarSessoes/);
  for (let i = 0; i < 6; i++) post('x.y');
  assert.equal(enviados.length, 2, 'não repete o alerta');
  // Nomes herdados do JavaScript não contam como ação (não passam pela porta sem login).
  for (const action of ['constructor', 'toString', '__proto__']) {
    assert.equal(JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ action }) } }).texto).error, 'NOT_FOUND', action);
  }
  // Sem sessão nenhuma não conta (é só o app sem login).
  assert.equal(post('').error, 'UNAUTHENTICATED');

  // Endereço secreto errado: 20 tentativas na agenda viram um alerta que diz onde.
  props.CAL_TOKEN = 'c'.repeat(32);
  for (let i = 0; i < 19; i++) ctx.doGet({ parameter: { cal: 'errado' + i } });
  assert.equal(enviados.length, 2);
  ctx.doGet({ parameter: { cal: 'errado' } });
  assert.equal(enviados.length, 3);
  assert.match(enviados[2].body, /agenda/);
  assert.equal(ctx.doGet({ parameter: { cal: 'c'.repeat(32) } }).tipo, 'ical', 'o endereço certo continua funcionando');

  // O que aparece no app: e-mail mascarado e os eventos, do mais novo para o mais velho.
  const info = ctx.infoSeguranca_();
  assert.equal(info.para, 'a•••@b.com');
  assert.deepEqual(info.eventos.map((e) => e.tipo), ['link', 'credencial', 'negado']);
  assert.match(info.eventos[0].detalhe, /agenda/);
  assert.ok(!JSON.stringify(info).includes('segredo'), 'nada de segredo na resposta');

  // Teste pedido no app; o segundo em seguida é recusado.
  assert.equal(ctx.handleSegurancaTeste_({}, 'a@b.com').ok, true);
  assert.equal(enviados.length, 4);
  assert.throws(() => ctx.handleSegurancaTeste_({}, 'a@b.com'), /10 minutos/);

  // Teto diário de e-mails de segurança (para não gastar a cota dos avisos de voo).
  const hoje = ctx.Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd');
  props.SEG_DIA = JSON.stringify({ dia: hoje, n: 8 });
  ctx.alertDeniedLogin_({ email: 'outro@exemplo.com' });
  assert.equal(enviados.length, 4);
  assert.equal(ctx.infoSeguranca_().eventos[0].tipo, 'negado', 'registra mesmo sem mandar e-mail');
  // Desligado: registra, mas não manda.
  props.SEG_DIA = '{}';
  props.SEGURANCA_ALERTAS = '0';
  ctx.alertDeniedLogin_({ email: 'mais@exemplo.com' });
  assert.equal(enviados.length, 4);
  assert.equal(ctx.infoSeguranca_().ligado, false);

  // revogarSessoes derruba as sessões existentes.
  const sessao = ctx.issueSession_('a@b.com');
  assert.equal(ctx.verifySession_(sessao).email, 'a@b.com');
  ctx.revogarSessoes();
  assert.throws(() => ctx.verifySession_(sessao), /revogada/);
});

test('desempenho: voos.listar lê as propriedades numa chamada só e a aba Voos uma vez', () => {
  const { ctx, props } = ambiente([]);
  ctx.gravarVoo_({ id: 'p1', voo: 'LA 9120', data: '2030-06-12', origem: 'GRU', destino: 'FCO', status: 'programado' });
  props.ACOMP = JSON.stringify({ ['a'.repeat(32)]: { ids: ['p1'], ate: Date.parse('2030-06-20T00:00:00Z'), titulo: 'Roma' } });
  const real = ctx.PropertiesService.getScriptProperties;
  let individuais = 0, todas = 0, leiturasVoos = 0;
  ctx.PropertiesService.getScriptProperties = () => {
    const p = real();
    return { ...p, getProperty: (k) => { individuais += 1; return p.getProperty(k); }, getProperties: () => { todas += 1; return p.getProperties(); } };
  };
  const ler = ctx.lerVoos_;
  ctx.lerVoos_ = () => { leiturasVoos += 1; return ler(); };
  const r = ctx.handleListar_();
  assert.equal(individuais, 0, 'nenhuma leitura de propriedade uma a uma');
  assert.equal(todas, 1);
  assert.equal(leiturasVoos, 1);
  assert.equal(r.voos.length, 1);
  assert.equal(r.acomp.length, 1);
  assert.ok(Array.isArray(r.cota));
  assert.equal(ctx.PROPS_LEITURA_, null, 'fora da listagem, volta a ler direto');
  // Gravar durante a listagem vai para o Apps Script de verdade.
  ctx.PROPS_LEITURA_ = { X: '1' };
  ctx.propsScript_().setProperty('Y', '2');
  assert.equal(props.Y, '2');
  assert.equal(ctx.propsScript_().getProperty('Y'), '2');
  ctx.PROPS_LEITURA_ = null;
});

test('voo não encontrado meses antes não gasta o aviso de perto do dia', () => {
  const { ctx } = ambiente([{ code: 204 }, { code: 204 }, { code: 204 }, { code: 204 }, { code: 204 }, { code: 204 }]);
  const v = voo();
  for (const d of ['2030-01-01', '2030-01-08', '2030-01-15']) assert.equal(ctx.verificarVoo_(v, Date.parse(`${d}T10:00:00Z`)).avisos.length, 0);
  assert.equal(ctx.verificarVoo_(v, Date.parse('2030-03-09T10:00:00Z')).avisos.length, 0);
  assert.equal(ctx.verificarVoo_(v, Date.parse('2030-03-09T16:00:00Z')).avisos[0].tipo, 'sumiu');
  assert.equal(ctx.verificarVoo_(v, Date.parse('2030-03-09T20:00:00Z')).avisos.length, 0, 'avisa uma vez só');
});

test('consultar agora longe da viagem: responde com o horário de costume, sem avisar nem mudar o status', () => {
  const dia = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
  const modelo = avs({ data: dia(-1) });
  modelo.data[0].departure.scheduled = `${dia(-1)}T14:10:00+00:00`;
  const { ctx, props, enviados } = ambiente([{ code: 200, body: modelo }, { code: 200, body: { data: [] } }, { code: 200, body: modelo }]);
  soAvs(ctx, props);
  ctx.gravarVoo_({ id: 'longe', voo: 'LA 9001', data: dia(170), origem: 'POA', destino: 'GRU', partida: '13:00', chegada: '14:50', status: 'programado' });
  ctx.gravarVoo_({ id: 'perto', voo: 'LA 9001', data: dia(20), origem: 'POA', destino: 'GRU', partida: '14:10', chegada: '16:00', status: 'programado' });
  let r = ctx.handleVerificar_({ id: 'longe' }, 'a@b.com');
  assert.match(r.resumo, /tem saído às 14:10 .*o seu está às 13:00.*temporada/);
  assert.equal(r.mudancas.length, 0); assert.equal(r.restam, 94); assert.equal(enviados.length, 0);
  assert.equal(ctx.lerVoos_().find((v) => v.id === 'longe').status, 'programado');
  assert.match(ctx.handleVerificar_({ id: 'longe' }, 'a@b.com').resumo, /não achei o LA 9001/);
  assert.match(ctx.handleVerificar_({ id: 'perto' }, 'a@b.com').resumo, /continua operando, saindo às 14:10/);
});

test('passagens: promoções e busca pelo Google Flights, com cache, teto e sem vazar a chave', () => {
  const promos = { deals: [
    { name: 'Santiago', country: 'Chile', price: 1190, average_price: 1500, discount_percentage: 20, outbound_date: '2030-03-10', return_date: '2030-03-17', arrival_airport_code: 'SCL', stops: 1, airline: 'LATAM', airline_code: 'LA', flight_link: 'https://www.google.com/travel/flights?x=1' },
    { name: 'Rio', country: 'Brasil', price: 400, average_price: 800, discount_percentage: 50, outbound_date: '2030-04-01', return_date: '2030-04-08', arrival_airport_code: 'GIG', stops: 0, flight_link: 'javascript:alert(1)' },
    { name: 'Sem preço' }] };
  const seg = (o, d, a, b, n) => ({ departure_airport: { id: o, time: a }, arrival_airport: { id: d, time: b }, airline: 'GOL', flight_number: n });
  const busca = { search_metadata: { google_flights_url: 'https://www.google.com/travel/flights?y=2' }, price_insights: { price_level: 'low', typical_price_range: [450, 820] },
    best_flights: [{ price: 520, total_duration: 285, layovers: [{ id: 'VCP' }], flights: [seg('POA', 'VCP', '2030-05-01 12:20', '2030-05-01 14:00', 'G3 1'), seg('VCP', 'GRU', '2030-05-01 16:00', '2030-05-01 17:05', 'G3 2')] }],
    other_flights: [{ price: 398, total_duration: 100, flights: [seg('POA', 'GRU', '2030-05-01 06:10', '2030-05-01 07:50', 'G3 3')] }] };
  const fila = [{ code: 200, body: promos }, { code: 200, body: busca }, { code: 200, body: { error: "Google Flights hasn't returned any results for this query." } }, { code: 401, body: { error: 'Invalid API key.' } }];
  const { ctx, props } = ambiente(fila);
  const mem = new Map(), urls = [], fetch = ctx.UrlFetchApp.fetch;
  ctx.CacheService.getScriptCache = () => ({ get: (k) => mem.get(k) ?? null, put: (k, v) => { mem.set(k, v); } });
  ctx.UrlFetchApp.fetch = (u) => { urls.push(u); return fetch(u); };
  assert.equal(ctx.handlePassagensPromos_({}).semChave, true);
  props.SERPAPI_KEY = 'segredo123';
  const p = ctx.handlePassagensPromos_({ tipo: 'fds' });
  assert.deepEqual(p.itens.map((x) => x.cidade).join(), 'Rio,Santiago', 'maior desconto primeiro');
  assert.equal(p.itens[0].link, '', 'só link do Google'); assert.equal(p.restam, 239);
  assert.match(urls[0], /engine=google_flights_deals.*departure_id=POA.*travel_duration=2/);
  ctx.handlePassagensPromos_({ tipo: 'fds' });
  assert.equal(urls.length, 1, 'segunda vez vem do cache');
  const f = { de: 'poa', para: 'GRU', ida: '2030-05-01', volta: '2030-05-05' };
  const b = ctx.handlePassagensBuscar_(f);
  assert.equal(b.itens.map((x) => x.preco).join(), '398,520'); assert.equal(b.itens[1].conexoes.join(), 'VCP');
  assert.equal(b.nivel, 'baixo'); assert.equal(b.itens[0].cod, 'G3');
  assert.match(urls[1], /type=1.*return_date=2030-05-05/);
  assert.equal(ctx.handlePassagensBuscar_({ ...f, direto: true }).itens.length, 0, 'sem resultado não é erro');
  assert.throws(() => ctx.handlePassagensBuscar_({ ...f, volta: '2030-04-01' }), /depois da ida/);
  assert.throws(() => ctx.handlePassagensBuscar_({ ...f, ida: '2020-01-01' }), /a partir de hoje/);
  let msg = ''; try { ctx.handlePassagensBuscar_({ ...f, volta: '' }); } catch (e) { msg = e.message; }
  assert.match(msg, /recusada/); assert.ok(!msg.includes('segredo123'));
  assert.ok(![...mem.values()].join().includes('segredo123'));
  props.LIMITE_PASSAGENS = '1'; mem.clear();
  assert.throws(() => ctx.handlePassagensPromos_({}), /acabaram/);
});

test('aviso de preço: confere uma vez por semana, avisa só no limite e só de novo se cair mais', () => {
  const r = (preco) => ({ code: 200, body: { best_flights: [{ price: preco, total_duration: 100, flights: [{ departure_airport: { id: 'POA', time: '2030-05-01 06:10' }, arrival_airport: { id: 'GRU', time: '2030-05-01 07:50' }, airline: 'GOL', flight_number: 'G3 3' }] }] } });
  const { ctx, props } = ambiente([r(700), r(480), r(478), r(420), { code: 500, body: {} }]);
  props.SERPAPI_KEY = 'x';
  const f = { de: 'POA', para: 'GRU', ida: '2030-05-01', volta: '2030-05-05', max: 500, atual: 640 };
  const l = ctx.handlePrecoSalvar_(f, 'a@b.com').precos;
  assert.equal(l.length, 1); assert.equal(l[0].preco, 640); assert.equal(l[0].avisado, 0);
  assert.equal(ctx.handlePrecoSalvar_({ ...f, max: 510 }, 'a@b.com').precos.length, 1, 'mesma busca troca o limite');
  const S = 7 * 864e5, base = new Date(); base.setUTCHours(18, 0, 0, 0);
  const t0 = base.getTime() + 864e5;
  assert.equal(ctx.vigiaPrecos_(t0).length, 0, 'ainda não fez uma semana');
  assert.equal(props['PASSAGENS_USO_' + ctx.chaveUsoPassagens_().slice(14)], undefined, 'não gastou busca');
  assert.equal(ctx.vigiaPrecos_(t0 + S).length, 0, '700 está acima do limite');
  assert.equal(ctx.lerAlvos_()[0].preco, 700);
  assert.equal(ctx.vigiaPrecos_(t0 + 2 * S + 10 * 3600e3).length, 0, 'de madrugada não confere');
  const a = ctx.vigiaPrecos_(t0 + 2 * S);
  assert.equal(a.length, 1); assert.equal(a[0].tipo, 'preco');
  assert.match(a[0].mensagem, /POA → GRU.*R\$ 480 por pessoa \(seu limite: R\$ 510\)/);
  assert.match(ctx.vigiaPrecos_(t0 + 3 * S)[0].mensagem, /R\$ 478.*menor preço já visto\. Antes: R\$ 480, em \d\d\/\d\d às 15:00\./, 'cada preço menor avisa de novo');
  assert.equal(ctx.vigiaPrecos_(t0 + 4 * S).length, 1, 'caiu mais: avisa');
  assert.equal(ctx.vigiaPrecos_(t0 + 5 * S).length, 0, 'erro da busca não derruba o monitor');
  assert.equal(JSON.parse(props.SYNC_precos).ok, false);
  for (let i = 1; i <= 4; i++) ctx.handlePrecoSalvar_({ ...f, ida: `2030-04-0${i}` }, 'a@b.com');
  assert.throws(() => ctx.handlePrecoSalvar_({ ...f, ida: '2030-04-09' }, 'a@b.com'), /Já são 5/);
  assert.throws(() => ctx.handlePrecoSalvar_({ ...f, max: 'x' }, 'a@b.com'), /valor máximo/);
  assert.equal(ctx.handlePrecoExcluir_({ id: ctx.lerAlvos_()[0].id }, 'a@b.com').precos.length, 4);
  ctx.vigiaPrecos_(Date.parse('2030-06-01T18:00:00Z'));
  assert.equal(ctx.lerAlvos_().length, 0, 'viagem que já passou sai da lista');
});

test('monitor não fecha voo com atraso longo antes de ele sair', () => {
  const { ctx } = ambiente([]);
  const v = { data: '2030-05-01', partida: '09:00', chegada: '10:40', origem: 'POA', destino: 'GRU', partida_utc: '2030-05-01T12:00:00Z', chegada_utc: '2030-05-01T13:40:00Z', api_partida: '14:30' };
  assert.equal((ctx.chegadaPrevistaMs_(v) - ctx.chegadaMs_(v)) / 6e4, 330);
  assert.equal(ctx.chegadaPrevistaMs_({ ...v, api_partida: '' }), ctx.chegadaMs_(v));
});

test('quem vende: ida e volta escolhe a volta mais barata e lista os vendedores do menor para o maior', () => {
  const seg = (o, d, a, b) => [{ departure_airport: { id: o, time: a }, arrival_airport: { id: d, time: b }, airline: 'GOL', flight_number: 'G3 3' }];
  const TI = 'aWRhLWRvLXZvbw==', TV = 'dm9sdGEtYmFyYXRh';
  const ida = { best_flights: [{ price: 640, total_duration: 100, departure_token: TI, flights: seg('POA', 'GRU', '2030-05-01 06:10', '2030-05-01 07:50') }, { price: 700, total_duration: 90, departure_token: 'x"><script>alert(1)</script>', flights: seg('POA', 'GRU', '2030-05-01 09:10', '2030-05-01 10:50') }] };
  const voltas = { other_flights: [{ price: 720, booking_token: 'b3V0cmEtdm9sdGE=', flights: seg('GRU', 'POA', '2030-05-05 08:00', '2030-05-05 09:40') }, { price: 640, booking_token: TV, flights: seg('GRU', 'POA', '2030-05-05 18:00', '2030-05-05 19:40') }] };
  const opcoes = { search_metadata: { google_flights_url: 'https://www.google.com/travel/flights/booking?tfs=1' }, booking_options: [
    { together: { book_with: 'GOL', airline: true, price: 668 } }, { together: { book_with: 'Zupper', price: 640 } }, { together: { book_with: 'GOL', airline: true, price: 900, option_title: 'Max' } },
    { separate_tickets: true, departing: { book_with: 'A', price: 300 }, returning: { book_with: 'B', price: 350 } }, { together: { book_with: 'Sem preço' } }] };
  const { ctx, props } = ambiente([ida, voltas, opcoes].map((body) => ({ code: 200, body })));
  const mem = new Map(), urls = [], fetch = ctx.UrlFetchApp.fetch;
  ctx.CacheService.getScriptCache = () => ({ get: (k) => mem.get(k) ?? null, put: (k, v) => { assert.ok(k.length <= 250); mem.set(k, v); } });
  ctx.UrlFetchApp.fetch = (u) => { urls.push(u); return fetch(u); };
  props.SERPAPI_KEY = 'segredo123';
  const f = { de: 'POA', para: 'GRU', ida: '2030-05-01', volta: '2030-05-05' };
  const b = ctx.handlePassagensBuscar_(f);
  assert.equal(b.itens[0].tok, 'i:' + TI); assert.equal(b.itens[1].tok, '', 'código estranho é descartado');
  const r = ctx.handlePassagensVendedores_({ ...f, tok: b.itens[0].tok });
  assert.equal(r.itens.map((x) => `${x.nome} ${x.preco}`).join(', '), 'Zupper 640, A + B 650, GOL 668');
  assert.equal(r.itens[2].cia, true); assert.equal(r.volta.sai, '2030-05-05 18:00'); assert.equal(r.volta.tok, undefined);
  assert.equal(r.restam, 237); assert.match(r.link, /booking/);
  assert.ok(urls[1].includes('departure_token=' + encodeURIComponent(TI)) && !urls[1].includes('booking_token'));
  assert.ok(urls[2].includes('booking_token=' + TV) && !urls[2].includes('departure_token'));
  ctx.handlePassagensVendedores_({ ...f, tok: b.itens[0].tok });
  assert.equal(urls.length, 3, 'segunda vez vem do cache');
  assert.throws(() => ctx.handlePassagensVendedores_({ ...f, tok: 'i:a&api_key=outra' }), /busca de novo/);
});

test('quem vende: só ida gasta uma busca', () => {
  const { ctx, props } = ambiente([{ code: 200, body: { booking_options: [{ together: { book_with: 'Zupper', price: 300 } }] } }]);
  props.SERPAPI_KEY = 'x';
  const r = ctx.handlePassagensVendedores_({ de: 'POA', para: 'GRU', ida: '2030-05-01', volta: '', tok: 'c:dm9vLXNvLWlkYQ==' });
  assert.equal(r.itens[0].nome, 'Zupper'); assert.equal(r.volta, null); assert.equal(r.restam, 239);
});

const vooSerp = (preco, h, n) => ({ price: preco, total_duration: 100, departure_token: 'dG9rZW4tZGEtaWRh', flights: [{ departure_airport: { id: 'POA', time: `2030-05-01 ${h}` }, arrival_airport: { id: 'GRU', time: '2030-05-01 23:00' }, airline: 'GOL', flight_number: n }] });

for (const [nome, k] of [['somado', 2], ['por pessoa', 1]]) {
  test(`2 pessoas: preço que vem ${nome} vira por pessoa e total, e mostra se compensa separado`, () => {
    const para2 = { best_flights: [vooSerp(600 * k, '06:10', 'G3 1'), vooSerp(700 * k, '09:00', 'G3 2'), vooSerp(720 * k, '12:00', 'G3 3')], price_insights: { price_level: 'low', typical_price_range: [450, 820] } };
    const para1 = { best_flights: [vooSerp(500, '06:10', 'G3 1'), vooSerp(690, '09:00', 'G3 2'), vooSerp(720, '12:00', 'G3 3')] };
    const { ctx, props } = ambiente([{ code: 200, body: para2 }, { code: 200, body: para1 }, { code: 200, body: { booking_options: [{ together: { book_with: 'Zupper', price: 600 * k } }] } }]);
    const mem = new Map(), urls = [], fetch = ctx.UrlFetchApp.fetch;
    ctx.CacheService.getScriptCache = () => ({ get: (c) => mem.get(c) ?? null, put: (c, v) => { mem.set(c, v); } });
    ctx.UrlFetchApp.fetch = (u) => { urls.push(u); return fetch(u); };
    props.SERPAPI_KEY = 'x';
    const f = { de: 'POA', para: 'GRU', ida: '2030-05-01', volta: '', pessoas: 2 };
    const r = ctx.handlePassagensBuscar_(f);
    assert.equal(r.itens.map((x) => `${x.preco}/${x.total}`).join(), '600/1200,700/1400,720/1440');
    assert.equal(props.PRECO_SOMADO_voos, k === 2 ? '1' : '0');
    assert.equal(r.comparado, true); assert.equal(r.itens[0].separado.economia, 100); assert.equal(r.itens[0].separado.um, 500);
    assert.equal(r.itens[1].separado, undefined, 'diferença pequena não vira aviso');
    assert.equal(r.faixa.length, 0); assert.equal(r.restam, 238);
    assert.match(urls[0], /adults=2/); assert.match(urls[1], /adults=1/);
    assert.equal(ctx.handlePassagensBuscar_({ ...f, pessoas: 1 }).itens[0].preco, 500);
    assert.equal(urls.length, 2, 'a busca de 1 já estava no cache');
    const v = ctx.handlePassagensVendedores_({ ...f, tok: 'c:dm9vLXNvLWlkYQ==' });
    assert.equal(v.itens[0].preco, 600); assert.equal(v.itens[0].total, 1200); assert.match(urls[2], /adults=2/);
  });
}

test('2 pessoas: promoções por pessoa e com total; sem cota para comparar, a busca continua', () => {
  const d = (preco, normal) => ({ code: 200, body: { deals: [{ name: 'Santiago', country: 'Chile', price: preco, average_price: normal, discount_percentage: 40, outbound_date: '2030-03-10', return_date: '2030-03-17', arrival_airport_code: 'SCL', airline_code: 'LA' }] } });
  const { ctx, props } = ambiente([d(2400, 4000), d(1200, 2000), { code: 200, body: { best_flights: [vooSerp(1200, '06:10', 'G3 1')] } }]);
  props.SERPAPI_KEY = 'x';
  const p = ctx.handlePassagensPromos_({ tipo: 'semana', pessoas: 2 }).itens[0];
  assert.equal(p.preco, 1200); assert.equal(p.total, 2400); assert.equal(p.normal, 2000); assert.equal(props.PRECO_SOMADO_promos, '1');
  props.LIMITE_PASSAGENS = '3';
  const r = ctx.handlePassagensBuscar_({ de: 'POA', para: 'GRU', ida: '2030-05-01', volta: '', pessoas: 2 });
  assert.equal(r.itens[0].total, 1200); assert.equal(r.comparado, undefined);
});

const aviaoSerp = (x) => ({ code: 200, body: { ac: x ? [{ flight: 'TAM9001 ', r: 'PR-AAA', lat: -27, lon: -49, alt_baro: 30000, gs: 400, track: 45, seen_pos: 2, ...x }] : [] } });
function comCache(ctx) { const mem = new Map(); ctx.CacheService.getScriptCache = () => ({ get: (k) => mem.get(k) ?? null, put: (k, v) => { mem.set(k, v); } }); return mem; }

test('avião em tempo real: acha pelo código do rádio, converte unidades e usa cache', () => {
  const { ctx, props } = ambiente([aviaoSerp({})]);
  comCache(ctx);
  const urls = [], fetch = ctx.UrlFetchApp.fetch; ctx.UrlFetchApp.fetch = (u) => { if (u.includes('adsb')) urls.push(u); return fetch(u); };
  const v = { id: 'x', voo: 'LA 9001', data: '2030-05-01', origem: 'POA', destino: 'GRU', partida_utc: '2030-05-01T12:00:00Z', chegada_utc: '2030-05-01T13:40:00Z', partida: '09:00', chegada: '10:40', status: 'programado' };
  const t = Date.parse('2030-05-01T12:40:00Z');
  const p = ctx.posicaoAoVivo_(v, t);
  assert.equal(p.alt, 9144); assert.equal(p.vel, 741); assert.equal(p.fonte, 'adsb'); assert.equal(p.quando, new Date(t - 2000).toISOString());
  assert.match(urls[0], /adsb\.fi\/api\/v2\/callsign\/TAM9001$/);
  ctx.posicaoAoVivo_(v, t); assert.equal(urls.length, 1);
  assert.equal(JSON.parse(props.SYNC_posicao).ok, true);
  assert.equal(ctx.posicaoAoVivo_({ ...v, id: 'y' }, t - 3 * 36e5), null, 'longe da partida nem consulta');
  assert.equal(ctx.posicaoAoVivo_({ ...v, id: 'z', status: 'cancelado' }, t), null); assert.equal(urls.length, 1);
  assert.equal(ctx.indicativos_('G3 0123').join(), 'GLO123'); assert.equal(ctx.indicativos_('ZZ 1').length, 0);
});

test('avião em tempo real: pela matrícula só se for o mesmo voo; no chão e com erro não mostra', () => {
  const v = { id: 'x', voo: 'G3 1447', matricula: 'PR-AAA', data: '2030-05-01', origem: 'POA', destino: 'GRU', partida_utc: '2030-05-01T12:00:00Z', chegada_utc: '2030-05-01T13:40:00Z', partida: '09:00', chegada: '10:40', status: 'programado' };
  const t = Date.parse('2030-05-01T12:40:00Z');
  const com = (fila, vv = v) => { const a = ambiente(fila); comCache(a.ctx); return [a.ctx.posicaoAoVivo_(vv, t), a.props]; };
  assert.equal(com([aviaoSerp(null), aviaoSerp({ flight: 'GLO1500' })])[0], null, 'avião ainda no voo anterior');
  assert.ok(com([aviaoSerp(null), aviaoSerp({ flight: 'GLO1447' })])[0]);
  assert.equal(com([aviaoSerp(null), aviaoSerp({ flight: 'GLO14AB' })])[0], null);
  assert.ok(com([aviaoSerp(null), aviaoSerp({ flight: 'GLO14AB' })], { ...v, real_partida: '2030-05-01T12:05:00Z' })[0]);
  assert.equal(com([aviaoSerp({ flight: 'GLO1447', alt_baro: 'ground' }), aviaoSerp(null)])[0], null);
  const [p, props] = com([{ code: 429, body: {} }, { code: 429, body: {} }]);
  assert.equal(p, null); assert.equal(JSON.parse(props.SYNC_posicao).ok, false);
});

test('câmbio: resumo de 30 dias, aviso uma vez por dia só no limite, some depois da viagem', () => {
  const r = (...v) => ({ code: 200, body: v.map((rate, i) => ({ date: `2030-01-${10 + i}`, base: 'EUR', quote: 'BRL', rate })) });
  const { ctx, props } = ambiente([r(6.4, 6.1, 6), r(6, 5.9), r(5.9, 5.75), r(5.75, 5.74), r(5.74, 5.5), { code: 500, body: {} }]);
  const c = ctx.handleCambioVer_({ moeda: 'eur' });
  assert.equal([c.hoje, c.min, c.max, c.data].join(), '6,6,6.4,2030-01-12');
  assert.throws(() => ctx.handleCambioVer_({ moeda: 'x&y' }), /inválida/);
  ctx.handleCambioSalvar_({ moeda: 'EUR', max: 5.8, ate: '2030-06-10' }, 'a@b.com');
  const D = 864e5, t = Date.parse('2030-01-14T15:00:00Z');
  assert.equal(ctx.vigiaCambio_(t - 6 * 36e5).length, 0, 'antes das 10h não confere');
  const a = ctx.vigiaCambio_(t);
  assert.equal(a.length, 1); assert.match(a[0].mensagem, /EUR chegou a R\$ 5,75 \(seu limite: R\$ 5,80\)/);
  assert.equal(ctx.vigiaCambio_(t + 36e5).length, 0, 'uma vez por dia');
  assert.equal(ctx.vigiaCambio_(t + D).length, 0, 'quase igual não repete');
  assert.equal(ctx.vigiaCambio_(t + 2 * D).length, 1, 'caiu mais');
  assert.equal(ctx.vigiaCambio_(t + 3 * D).length, 0); assert.equal(JSON.parse(props.SYNC_cambio).ok, false);
  ctx.vigiaCambio_(Date.parse('2030-06-11T15:00:00Z')); assert.equal(ctx.lerCambio_().length, 0);
});

test('promoções de feriadão: manda as janelas de datas e recusa data inválida', () => {
  const { ctx, props } = ambiente([{ code: 200, body: { deals: [{ name: 'A', country: 'Brasil', price: 400, outbound_date: '2030-03-01', return_date: '2030-03-05' }, { name: 'B', country: 'Brasil', price: 300, outbound_date: '2030-03-02', return_date: '2030-03-03' }] } }]);
  props.SERPAPI_KEY = 'x';
  let url; const fetch = ctx.UrlFetchApp.fetch; ctx.UrlFetchApp.fetch = (u) => { url = decodeURIComponent(u); return fetch(u); };
  const r = ctx.handlePassagensPromos_({ tipo: 'feriado', ida: '2030-03-02', volta: '2030-03-05' });
  assert.match(url, /outbound_date=2030-03-01,2030-03-02&return_date=2030-03-04,2030-03-05/); assert.ok(!url.includes('travel_duration'));
  assert.equal(r.itens.map((x) => x.cidade).join(), 'A', 'uma noite só não entra');
  assert.throws(() => ctx.handlePassagensPromos_({ tipo: 'feriado', ida: '2030-03-02', volta: '2030-04-05' }), /inválidas/);
});

test('aviões do globo: amostra só de linha em cruzeiro, espaçada, com teto, reserva e prioridade para o voo próprio', () => {
  const { ctx, props } = ambiente([]);
  const mem = comCache(ctx); let urls = [];
  const a = (lat, lon, x = {}) => ({ lat, lon, alt_baro: 35000, gs: 450, track: 90, seen_pos: 1, flight: 'TAM3410 ', t: 'A320', ...x });
  assert.equal(ctx.nomeVoo_('AEA024'), 'UX 24'); assert.equal(ctx.nomeVoo_('XYZ12'), 'XYZ12');
  const ac = [a(1, 1), a(1.5, 1.2), a(5, 5, { alt_baro: 'ground' }), a(9, 9, { gs: 200 }), a(20, 20, { track: undefined }), a(30, 30, { seen_pos: 90 }), a(10, 10)];
  let fi = 200, lol = 429;
  ctx.Utilities.sleep = () => {}; ctx.lerVoos_ = () => [];
  ctx.UrlFetchApp.fetch = (u) => { urls.push(u); const c = u.includes('adsb.fi') ? fi : lol; return { getResponseCode: () => c, getContentText: () => JSON.stringify({ ac }) }; };
  const r = ctx.handleCeu_({ g: 0 });
  assert.equal(JSON.stringify(r.avioes.slice(0, 2)), '[[1,1,90,833,"LA 3410","A320",10668,"TAM3410","",0],[10,10,90,833,"LA 3410","A320",10668,"TAM3410","",0]]');
  assert.equal(urls.length, 2); assert.match(urls[0], /adsb\.fi\/api\/v3\/lat\/-23\.4\/lon/);
  ctx.handleCeu_({ g: 0 }); assert.equal(urls.length, 2, 'cache');
  fi = 429; lol = 200; ctx.handleCeu_({ g: 1 }); assert.ok(urls.some((u) => u.includes('adsb.lol')), 'usa o reserva');
  lol = 429; const x = ctx.handleCeu_({ g: 2 }); assert.equal(x.avioes.length, 0); assert.equal(JSON.parse(props.SYNC_posicao).ok, true, 'falha solta não vira erro');
  ctx.handleCeu_({ g: 3 }); mem.delete('ceu:2'); ctx.handleCeu_({ g: 2 }); assert.equal(JSON.parse(props.SYNC_posicao).ok, false, 'três seguidas, sim');
  mem.clear(); urls = []; const pode = ctx.podeEstarNoAr_; ctx.podeEstarNoAr_ = () => true; ctx.lerVoos_ = () => [{}];
  ctx.handleCeu_({ g: 0 }); assert.equal(urls.length, 0, 'com voo próprio no ar não consulta');
  mem.clear(); ctx.podeEstarNoAr_ = pode; ctx.lerVoos_ = () => []; props.CEU_USO = props.CEU_USO.replace(/\|.*/, '|100');
  ctx.handleCeu_({ g: 0 }); assert.equal(urls.length, 0, 'teto do dia');
  assert.throws(() => ctx.handleCeu_({ g: 9 }), /inválido/);
  fi = 200; urls = []; ac.push(a(-30, -51, { category: 'C1' }), a(-30, -51.2, { alt_baro: 'ground', gs: 0, track: undefined, true_heading: 110, flight: '', r: 'PR-AAA' }));
  const z = ctx.handleCeu_({ lat: -29.99, lon: -51.17, raio: 40 });
  assert.match(urls[0], /v3\/lat\/-30\/lon\/-51\.25\/dist\/60$/); assert.equal(JSON.stringify(z.avioes.at(-1)), '[-30,-51.2,110,0,"PR-AAA","A320",0,"","PR-AAA",0]');
  assert.equal(z.avioes.length, 7, 'baixos e no chão entram; carro de pista e sinal velho, não');
  ctx.handleCeu_({ lat: -30.05, lon: -51.2, raio: 50 }); assert.equal(urls.length, 1, 'mesma região vem do cache');
  assert.throws(() => ctx.handleCeu_({ lat: 'x', lon: 0, raio: 50 }), /inválida/);
});

test('serviço dos aviões: fila de 1 por segundo entre pedidos e nova tentativa no limite', () => {
  const { ctx } = ambiente([]); comCache(ctx);
  const dormiu = [], urls = [], codigos = [200, 200, 429, 200, 500, 200];
  ctx.Utilities.sleep = (ms) => dormiu.push(ms);
  ctx.UrlFetchApp.fetch = (u) => { urls.push(u); const c = codigos.shift(); return { getResponseCode: () => c, getContentText: () => '{"ac":[{}]}' }; };
  ctx.adsb_('callsign/A'); assert.equal(dormiu.length, 0);
  ctx.adsb_('callsign/B'); assert.ok(dormiu[0] > 1000 && dormiu[0] <= 1200, 'o segundo pedido espera a vez');
  assert.equal(ctx.adsb_('callsign/C').length, 1); assert.equal(urls.filter((u) => u.endsWith('/C')).length, 2); assert.ok(!urls.some((u) => u.includes('adsb.lol')));
  ctx.adsb_('callsign/D'); assert.equal(urls.filter((u) => u.endsWith('/D')).length, 2); assert.match(urls.at(-1), /adsb\.lol/, 'outro erro vai direto para o reserva');
});

test('rota de um avião do mapa: junta as duas bases sem repetir, usa cache e tem teto por dia', () => {
  const { ctx, props } = ambiente([]); comCache(ctx);
  const urls = [], resp = { vrs: { _airport_codes_iata: 'POA-GRU' }, adsbdb: { response: { flightroute: { origin: { iata_code: 'VIX' }, destination: { iata_code: 'CGH' } } } } };
  ctx.UrlFetchApp.fetch = (u) => { urls.push(u); const b = u.includes('vrs') ? resp.vrs : resp.adsbdb; return { getResponseCode: () => (b === 500 ? 500 : b ? 200 : 404), getContentText: () => JSON.stringify(b) }; };
  const rota = (s) => JSON.stringify(ctx.handleRota_({ sinal: s }).rotas);
  assert.equal(rota('tam9001 '), '[["POA","GRU"],["VIX","CGH"]]');
  assert.match(urls[0], /\/routes\/TA\/TAM9001\.json$/);
  rota('TAM9001'); assert.equal(urls.length, 2);
  resp.vrs = null; resp.adsbdb.response.flightroute.midpoint = { iata_code: 'GRU' };
  assert.equal(rota('GLO9002'), '[["VIX","GRU","CGH"]]');
  resp.vrs = 500; resp.adsbdb = null; assert.equal(rota('AZU9003'), '[]');
  assert.equal(JSON.parse(props.SYNC_posicao).ok, false);
  ['PRAAA', '', 'TAM9001/../x', 'TAM 1'].forEach((s) => assert.throws(() => ctx.handleRota_({ sinal: s }), /inválido/));
  props.ROTAS_USO = props.ROTAS_USO.split('|')[0] + '|300'; const n = urls.length; assert.equal(rota('AZU9004'), '[]'); assert.equal(urls.length, n);
});

test('fim do teste do AeroDataBox (400): troca sozinho para o Aviationstack, sem erro na tela', () => {
  [400, 401, 402, 403].forEach((code) => {
    const { ctx, props } = ambiente([{ code, body: { message: 'x' } }, { code: 200, body: avs() }]);
    props.AVS_KEY = 'k';
    const r = ctx.consultarApi_('LA 9001', '2030-03-10');
    assert.equal(r.encontrado, true, `resposta ${code}`);
    assert.equal(ctx.fornecedor_(), 'aviationstack');
    assert.equal(ctx.usoApi_().unidades, 1);
    assert.ok(Number(props.BLOQ_aerodatabox) > Date.now() + 300 * 86400e3, 'não volta sozinho em um mês');
  });
  // Erro do serviço (500) não é fim do teste: não troca.
  const { ctx, props } = ambiente([{ code: 500 }]); props.AVS_KEY = 'k';
  assert.throws(() => ctx.consultarApi_('LA 9001', '2030-03-10'), /respondeu 500/);
  assert.equal(ctx.fornecedor_(), 'aerodatabox');
});

test('e-mail do aviso: nome das cidades e link do check-in; no app a mensagem segue com os códigos', () => {
  const { ctx, enviados, abas } = ambiente([]);
  const base = Date.parse('2030-03-10T16:00:00Z');
  const av = ctx.lembretes_([{ ...voo(), voo: 'LA 9001', partida_utc: new Date(base).toISOString() }], base - 40 * 3600e3);
  ctx.notificar_(av);
  const corpo = enviados[0].body;
  assert.match(corpo, /^LA 9001 · Porto Alegre \(POA\) → São Paulo \(GRU\), 10\/03: check-in aberto/);
  assert.match(corpo, /\. Sai dom[^.]* às 13:00\./); assert.equal(corpo.split('LA 9001').length, 2, 'número do voo uma vez só');
  const sd = ctx.lembretes_([{ ...voo(), voo: 'LA 9001', api_portao: '12', partida_utc: new Date(base).toISOString() }], base - 2.5 * 3600e3).find((a) => a.tipo === 'saida');
  assert.match(sd.mensagem, /: hora de ir para o aeroporto: sai às 13:00, portão 12\. O recomendado é chegar 2 h antes\./);
  assert.match(corpo, /Fazer o check-in na LATAM: https:\/\/www\.latamairlines\.com\/br\/pt\/check-in\n/);
  assert.match(JSON.stringify(abas.Avisos.linhas), /POA → GRU/);
  // Outros tipos não levam link; sigla fora da rota e aeroporto desconhecido ficam como estão.
  const t = ctx.textoEmail_([{ voo: 'G3 9002', tipo: 'pousou', mensagem: 'POA → XQX, 10/03: pousou em XQX; saiu de POA, em CGH não.' }]);
  assert.equal(t, 'G3 9002 · Porto Alegre (POA) → XQX, 10/03: pousou em XQX; saiu de Porto Alegre (POA), em CGH não.');
});

test('resumo da viagem: uma vez, às 7 h do dia ou às 19 h da véspera, com conexão, mala e clima', () => {
  const clima = { code: 200, body: { daily: { weather_code: [61], temperature_2m_min: [18.6], temperature_2m_max: [28.2] } } };
  const v = (x) => ({ id: 'r1', voo: 'LA 9001', data: '2030-06-12', origem: 'POA', destino: 'GRU', partida: '13:45', chegada: '15:35', partida_utc: '2030-06-12T16:45:00.000Z', chegada_utc: '2030-06-12T18:35:00.000Z', status: 'programado', api_terminal: '1', api_portao: '12', ...x });
  const seg = { id: 'r2', voo: 'LA 9120', data: '2030-06-12', origem: 'GRU', destino: 'FCO', partida: '17:50', chegada: '10:15', partida_utc: '2030-06-12T20:50:00.000Z', chegada_utc: '2030-06-13T08:15:00.000Z', status: 'programado' };
  const roda = (ctx, l, iso) => Array.from(ctx.lembretes_(l, Date.parse(iso))).filter((a) => a.tipo === 'resumo').map((a) => a.mensagem);
  let { ctx } = ambiente([clima]);
  assert.equal(roda(ctx, [v(), seg], '2030-06-12T09:32:00Z').length, 0, '6h32: cedo');
  const [m] = roda(ctx, [v(), seg], '2030-06-12T10:32:00Z');
  assert.equal(m, 'POA → GRU, 12/06: resumo da viagem: saia de casa às 09:45; o voo sai às 13:45 (terminal 1, portão 12). Depois: LA 9120 GRU → FCO às 17:50 (2h15 de conexão). Mala: confira se a etiqueta vai até FCO. Tempo em FCO: 19° a 28°, chuva.');
  assert.equal(roda(ctx, [v(), seg], '2030-06-12T11:32:00Z').length, 0, 'não repete');
  // Voo cedo: vai na véspera; sem resposta do clima, sai sem ele.
  ({ ctx } = ambiente([{ code: 429 }]));
  const cedo = v({ partida: '05:35', chegada: '07:25', partida_utc: '2030-06-12T08:35:00.000Z', chegada_utc: '2030-06-12T10:25:00.000Z', api_terminal: '', api_portao: '' });
  assert.equal(roda(ctx, [cedo], '2030-06-11T21:32:00Z').length, 0);
  assert.deepEqual(roda(ctx, [cedo], '2030-06-11T22:32:00Z'), ['POA → GRU, 12/06: resumo da viagem: saia de casa às 02:35 de amanhã; o voo sai às 05:35.']);
  // Voo cadastrado em cima da hora: só o lembrete de saída.
  assert.equal(roda(ambiente([]).ctx, [v()], '2030-06-12T13:40:00Z').length, 0);
});

test('e-mail com vários avisos do mesmo voo: rota uma vez só e assunto que diz o que houve', () => {
  const { ctx, enviados } = ambiente([]);
  const a = (tipo, texto, x = {}) => ({ id: 'v1', voo: 'LA 9001', tipo, mensagem: 'POA → GRU, 10/03: ' + texto, quando: '2030-03-10T10:00:00Z', ...x });
  const portao = a('portao', 'portão de embarque 122, terminal 1.'), ck = a('checkin', 'check-in aberto (LATAM abre 48 h antes). Sai de POA às 13:00.');
  ctx.notificar_([portao, ck]);
  assert.equal(enviados[0].subject, 'LA 9001: portão 122 e check-in aberto');
  assert.match(enviados[0].body, /^LA 9001 · Porto Alegre \(POA\) → São Paulo \(GRU\), 10\/03\n• portão de embarque 122, terminal 1\.\n• check-in aberto \(LATAM abre 48 h antes\)\. Sai de Porto Alegre \(POA\) às 13:00\.\nFazer o check-in na LATAM: https/);
  assert.equal(ctx.assuntoEmail_([a('portao', 'portão mudou de 108 para 120.')]), 'LA 9001: portão 120');
  assert.equal(ctx.assuntoEmail_([portao, a('decolou', 'x', { id: 'v2', voo: 'G3 9002' })]), 'LA 9001 e G3 9002: 2 avisos');
  assert.equal(ctx.assuntoEmail_([{ tipo: 'preco', mensagem: 'x' }]), 'Meus Voos: passagem no preço que você queria');
  assert.equal(ctx.textoEmail_([portao, a('decolou', 'x', { id: 'v2', voo: 'G3 9002' })]).split('\n\n').length, 2, 'voos diferentes seguem separados');
});

test('rota sem calendário: confere por datas em rodízio, repete a melhor e avisa o novo menor', () => {
  const { ctx, props } = ambiente([]); props.SERPAPI_KEY = 'x'; props.PRECO_SOMADO_voos = '1';
  let cal = 0, pedidos = [], preco = () => 1800;
  ctx.serpapiTodas_ = (l) => l.map((q) => {
    if (q.engine === 'google_flights_calendar') { cal += 1; return {}; }
    pedidos.push(q); const p = preco(q);
    return p ? { best_flights: [{ price: p * 2, total_duration: 300, flights: [{ airline: 'Azul', flight_number: 'AD 1', departure_airport: { id: 'POA', time: q.outbound_date + ' 08:00' }, arrival_airport: { id: 'XQX', time: q.outbound_date + ' 13:00' } }] }] } : {};
  });
  const D = 864e5, t = Date.parse('2030-02-10T15:00:00Z');
  ctx.mudarAlvos_(() => [{ id: 'p', flex: 1, de: 'POA', para: 'XQX', sai1: '', ida: '', volta: '', dmin: 3, dmax: 5, direto: false, pessoas: 2, max: 0, preco: null, quando: '2030-02-10T14:32:00Z', avisado: 0, hist: [] }]);
  // Já tinha vindo vazio: confere por datas na hora, sem perguntar o calendário de novo.
  assert.equal(ctx.vigiaPrecos_(t).length, 0); let x = ctx.lerAlvos_()[0];
  assert.equal(cal, 0); assert.equal(pedidos.length, 5); assert.equal(x.preco, 1800, 'por pessoa'); assert.ok(x.semCal); assert.equal(pedidos[0].adults, '2');
  assert.ok(new Set(pedidos.map((q) => q.outbound_date)).size === 5); pedidos.forEach((q) => { const d = (Date.parse(q.return_date) - Date.parse(q.outbound_date)) / D; assert.ok(d >= 3 && d <= 5); });
  assert.equal(ctx.vigiaPrecos_(t + 3600e3).length, 0); assert.equal(pedidos.length, 5, 'espera o prazo');
  // Próxima: a melhor data de novo + 4 novas; uma delas mais barata avisa sem gastar busca de confirmação.
  const antes = pedidos.map((q) => q.outbound_date), m = x.melhor.ida; pedidos = []; preco = (q) => (q.outbound_date === m ? 1900 : 1500);
  const a = ctx.vigiaPrecos_(t + 3 * D); assert.equal(pedidos.length, 5); assert.equal(pedidos[0].outbound_date, m);
  assert.ok(pedidos.slice(1).every((q) => !antes.includes(q.outbound_date)));
  assert.match(a[0].mensagem, /R\$ 1\.500 por pessoa, com 2 lugares, Azul.*menor preço já visto\. Antes: R\$ 1\.800/);
  // Nada à venda: guarda o menor e não entra em laço.
  preco = () => 0; pedidos = []; ctx.vigiaPrecos_(t + 6 * D); ctx.vigiaPrecos_(t + 6 * D + 3600e3); assert.equal(pedidos.length, 5); assert.equal(ctx.lerAlvos_()[0].menor.preco, 1500);
  ctx.vigiaPrecos_(t + 40 * D); assert.equal(cal, 5, 'um mês depois pergunta o calendário de novo');
});

test('pedido de monitoramento pela planilha: cria uma vez, marca a situação e mostra o erro', () => {
  const { ctx, abas } = ambiente([]);
  assert.equal(ctx.lerPedidos_(), 0, 'sem a aba, nada acontece');
  const ls = [['POA', 'XQX', '3', '5', '', '', '2', '', '', ''], ['POA', 'POA', '3', '5', '', '', '', '', '', ''], ['', '', '', '', '', '', '', '', '', '']];
  abas.Pedidos = { getLastRow: () => 1 + ls.length, getRange: (r, c, nr, nc) => ({ getValues: () => ls.slice(r - 2, r - 2 + nr).map((l) => l.slice(c - 1, c - 1 + nc)), setValues: (v) => { ls[r - 2][c - 1] = v[0][0]; } }) };
  assert.equal(ctx.lerPedidos_(), 1);
  const a = ctx.lerAlvos_(); assert.equal(a.length, 1); assert.equal(a[0].para, 'XQX'); assert.equal(a[0].dmin, 3); assert.equal(a[0].dmax, 5); assert.equal(a[0].pessoas, 2); assert.equal(a[0].direto, false);
  assert.match(ls[0][9], /^criado em /); assert.match(ls[1][9], /^erro: /);
  assert.equal(ctx.lerPedidos_(), 0, 'não repete'); assert.equal(ctx.lerAlvos_().length, 1); assert.match(ls[0][9], /; ainda não conferido$/);
  const muda = (c) => { ctx.mudarAlvos_((l) => { Object.assign(l[0], c); return l; }); ctx.lerPedidos_(); return ls[0][9]; };
  assert.match(muda({ quando: '2030-01-01T10:00:00Z', preco: null }), /^criado em [^;]+; conferido em .*sem preço nessas datas$/);
  assert.match(muda({ falha: 'não respondeu' }), /^criado em [^;]+; falhou: não respondeu$/); assert.match(muda({ falha: '', preco: 1780 }), /: R\$ 1\.780$/);
});

test('teste de notificação vai só para quem pediu, e o registro diz isso; aviso de voo vai para todos', () => {
  const { ctx, props } = ambiente([{ code: 201 }, { code: 201 }, { code: 201 }]);
  ctx.autorizacaoVapid_ = () => 'x'; ctx.chavesVapid_ = () => ({ d: '1', pub: 'p' });
  props.PUSH_SUBS = JSON.stringify([{ endpoint: 'https://web.push.apple.com/a', email: 'a@b.com' }, { endpoint: 'https://web.push.apple.com/b', email: 'c@d.com' }]);
  assert.equal(ctx.handlePushTeste_({}, 'c@d.com').enviados, 1);
  assert.equal(JSON.parse(props.SYNC_push).m, 'teste, só para quem pediu: entregue a 1 de 1 aparelho');
  assert.equal(ctx.enviarPush_(ctx.lerAssinaturas_()), 2);
  assert.equal(JSON.parse(props.SYNC_push).m, 'entregue a 2 de 2 aparelhos');
});

test('monitorar destino: espera a venda abrir e só então gasta busca', () => {
  const ini = Date.parse('2030-01-10T15:00:00Z'), vazio = { code: 200, body: { prices: [] } };
  const { ctx, props } = ambiente([vazio, vazio, vazio, vazio, vazio]);
  props.SERPAPI_KEY = 'x';
  const f = { flex: 1, de: 'POA', para: 'JFK', sai1: '2030-12-20', sai2: '2030-12-23', dmin: 5, dmax: 7, max: 3500 };
  assert.equal(ctx.handlePrecoSalvar_(f, 'a@b.com').precos.length, 1);
  assert.equal(ctx.handlePrecoSalvar_({ ...f, max: 3600 }, 'a@b.com').precos.length, 1, 'o mesmo destino só troca o valor');
  ctx.handlePrecoSalvar_({ ...f, max: 3500 }, 'a@b.com');
  assert.equal(ctx.diasFlex_(ctx.lerAlvos_()), 2);
  assert.equal(ctx.janelaFlex_(ctx.lerAlvos_()[0], '2030-01-10'), null, 'venda ainda não abriu');
  assert.deepEqual({ ...ctx.janelaFlex_(ctx.lerAlvos_()[0], '2030-02-01') }, { de: '2030-12-20', ate: '2030-12-23' });
  const uso = () => Number(props[ctx.chaveUsoPassagens_()] || 0);
  assert.equal(ctx.vigiaPrecos_(ini).length, 0); assert.equal(uso(), 0, 'não gasta antes da hora');
  const t = Date.parse('2030-02-10T15:00:00Z');
  assert.equal(ctx.vigiaPrecos_(t).length, 0);
  assert.equal(uso(), 5);
});

test('monitorar destino: avisa com o preço confirmado, a opção de mais dias e sem repetir', () => {
  const D = 864e5, t = Date.parse('2030-02-10T15:00:00Z');
  const cal = (...l) => ({ code: 200, body: { prices: l.map(([o, r, p]) => ({ outbound_date: o, return_date: r, price: p })) } });
  const voo1 = (p) => ({ code: 200, body: { best_flights: [{ price: p, total_duration: 900, flights: [{ departure_airport: { id: 'POA', time: '2030-12-20 01:20' }, arrival_airport: { id: 'EWR', time: '2030-12-20 15:00' }, airline: 'Copa Airlines', flight_number: 'CM 1' }] }] } });
  const { ctx, props } = ambiente([
    cal(['2030-12-20', '2030-12-25', 3400], ['2030-12-01', '2030-12-06', 900]), cal(), cal(), cal(['2030-12-20', '2030-12-28', 3000]), cal(), voo1(3450),
    cal(['2030-12-20', '2030-12-25', 3380]), cal(), cal(), cal(), cal(), voo1(3380),
    cal(['2030-12-20', '2030-12-25', 3390]), cal(), cal(), cal(), cal(),
    cal(['2030-12-20', '2030-12-25', 2900]), cal(), cal(), cal(), cal(), voo1(5200),
    { code: 500, body: {} },
  ]);
  props.SERPAPI_KEY = 'x';
  ctx.handlePrecoSalvar_({ flex: 1, de: 'POA', para: 'JFK', sai1: '2030-12-20', sai2: '2030-12-23', dmin: 5, dmax: 7, max: 3500 }, 'a@b.com');
  const a = ctx.vigiaPrecos_(t);
  assert.equal(a.length, 1); assert.equal(a[0].tipo, 'preco');
  assert.match(a[0].mensagem, /^POA → EWR, 5 dias, de 20\/12 a 25\/12: R\$ 3\.450 por pessoa, Copa Airlines \(seu limite: R\$ 3\.500\)\. Ficando 8 dias, de 20\/12 a 28\/12, sai por R\$ 3\.000\./);
  assert.equal(ctx.lerAlvos_()[0].melhor.preco, 3450, 'fica o preço confirmado; fora da janela de saída não conta');
  assert.equal(ctx.vigiaPrecos_(t + D).length, 0, 'só de 2 em 2 dias');
  assert.match(ctx.vigiaPrecos_(t + 2 * D)[0].mensagem, /R\$ 3\.380.*É o menor preço já visto\. Antes: R\$ 3\.450, em 10\/02 às 12:00\./);
  assert.equal(ctx.vigiaPrecos_(t + 4 * D).length, 0, 'subiu um pouco: não repete');
  assert.equal(ctx.vigiaPrecos_(t + 6 * D).length, 0, 'calendário velho: a busca de verdade deu mais caro');
  const x = ctx.lerAlvos_()[0];
  assert.equal(x.menor.preco, 3380); assert.equal(x.menor.quando, '2030-02-12T15:00:00.000Z', 'preço que não se confirmou não vira o menor');
  assert.deepEqual([...x.reg].map((y) => y[1]), [3450, 3380, 3390, 5200]);
  assert.equal(ctx.vigiaPrecos_(t + 8 * D).length, 0); assert.equal(JSON.parse(props.SYNC_precos).ok, false);
  props[ctx.chaveUsoPassagens_()] = '210';
  assert.equal(ctx.vigiaPrecos_(t + 11 * D).length, 0); assert.equal(props[ctx.chaveUsoPassagens_()], '210', 'guarda buscas para vocês');
});

test('monitorar destino sem valor: aprende o preço comum e avisa 20% abaixo; sem data não vence', () => {
  const { ctx, props } = ambiente([]);
  props.SERPAPI_KEY = 'x';
  let preco = 4000; const pedidos = [];
  ctx.serpapiTodas_ = (l) => l.map((x) => um(x));
  const um = (q) => { pedidos.push(q); if (q.engine !== 'google_flights_calendar') return {}; const o = q.date_range_start; return { prices: q.round_trip_days === '7' ? [{ outbound_date: o, return_date: ctx.somarDias_(o, 7), price: preco }] : [] }; };
  const criado = ctx.handlePrecoSalvar_({ flex: 1, de: 'POA', para: 'MIA', dmin: 7, dmax: 7 }, 'a@b.com').precos[0];
  assert.equal(criado.preco, 4000, 'quem cria já vê o preço'); assert.ok(criado.quando);
  ctx.mudarAlvos_((l) => { l[0].quando = ''; return l; }); pedidos.length = 0;
  const D = 864e5, t = Date.parse('2030-02-10T15:00:00Z');
  for (let i = 0; i < 4; i++) { preco = 4000 + i * 10; assert.equal(ctx.vigiaPrecos_(t + i * 2 * D).length, 0, 'ainda aprendendo'); }
  preco = 3500; assert.match(ctx.vigiaPrecos_(t + 10 * D)[0].mensagem, /R\$ 3\.500 por pessoa.*menor preço já visto/, 'não é 20% abaixo, mas é o menor que já apareceu');
  preco = 2900; const a = ctx.vigiaPrecos_(t + 12 * D);
  assert.equal(a.length, 1); assert.match(a[0].mensagem, /R\$ 2\.900 por pessoa \(costuma custar R\$ 4\.0\d0\)/);
  assert.equal(pedidos[0].date_range_start, '2030-02-25'); assert.equal(pedidos[0].arrival_id, 'MIA');
  assert.equal(ctx.lerAlvos_().length, 1);
  assert.throws(() => ctx.handlePrecoSalvar_({ flex: 1, de: 'POA', para: 'MIA', dmin: 5, dmax: 12 }, 'a@b.com'), /4 de diferença/);
  assert.throws(() => ctx.handlePrecoSalvar_({ flex: 1, de: 'POA', para: 'MIA', dmin: 5, dmax: 7, sai1: '2030-05-01' }, 'a@b.com'), /duas datas/);
});

test('perto da decolagem e do pouso: rodada extra marcada para a hora certa, sem acumular gatilhos', () => {
  const { ctx, props } = ambiente([]);
  let gat = [{ f: 'monitorar' }, { f: 'lerEmails' }];
  ctx.ScriptApp = { getProjectTriggers: () => gat.map((g) => ({ g, getHandlerFunction: () => g.f })), deleteTrigger: (t) => { gat = gat.filter((g) => g !== t.g); },
    newTrigger: (f) => ({ timeBased: () => ({ after: (ms) => ({ create: () => { gat.push({ f, ms }); } }) }) }) };
  const M = 60000, dep = Date.parse('2030-03-10T16:00:00Z');
  const v = { ...voo(), partida: '13:00', chegada: '14:50', partida_utc: '2030-03-10T16:00:00.000Z', chegada_utc: '2030-03-10T17:50:00.000Z', real_partida: '', real_chegada: '' };
  const roda = (agora) => { v.api_proxima = new Date(agora + ctx.proximaConsultaMs_(v, agora)).toISOString(); ctx.agendarPerto_([v], agora); return gat.filter((g) => g.f === 'monitorarPerto').map((g) => Math.round(g.ms / M)); };
  assert.deepEqual(roda(dep - 5 * 3600e3), [], 'longe: só o de hora em hora');
  assert.deepEqual(roda(dep - 33 * M), [45], '12 min depois da partida');
  assert.deepEqual(roda(dep + 12 * M), [15], 'ainda no chão: de novo em 15');
  v.api_partida = '13:40'; assert.deepEqual(roda(dep + 12 * M), [40], 'atrasou 40: acompanha'); v.api_partida = '';
  v.real_partida = '2030-03-10T16:10:00.000Z';
  assert.deepEqual(roda(dep + 75 * M), [43], '8 min depois do pouso previsto');
  v.real_chegada = '2030-03-10T17:52:00.000Z'; assert.deepEqual(roda(dep + 120 * M), [15], 'esteira');
  v.status = 'realizado'; assert.deepEqual(roda(dep + 160 * M), []); assert.equal(props.PERTO, undefined);
  assert.deepEqual(gat.map((g) => g.f), ['monitorar', 'lerEmails'], 'os gatilhos fixos ficam');
});

test('API diz "em voo" sem a hora: quem confirma é o sinal do avião; sem sinal, espera 40 min', () => {
  const sem = (o) => { const b = avs(o); b.data[0].aircraft = null; return { code: 200, body: b }; }; // sem matrícula, como veio no voo real
  const ativo = sem({ status: 'active' }), nada = { code: 200, body: { ac: [] } };
  const aviao = (x) => ({ code: 200, body: { ac: [{ flight: 'TAM9001', r: 'PR-AAA', t: 'A321', lat: -28.79, lon: -50.49, alt_baro: 24750, gs: 407, track: 13, seen_pos: 0, ...x }] } });
  const monta = (fila) => { const a = ambiente(fila); soAvs(a.ctx, a.props); a.ctx.coordDe_ = (c) => ({ POA: [-29.99, -51.17], GRU: [-23.43, -46.47] })[c];
    return [a.ctx, { ...voo(), matricula: '', aeronave: '', chegada_utc: '2030-03-10T17:50:00.000Z', duracao: 110 }]; };
  // No chão aos 7 min; no ar aos 27, a 148 km de Porto Alegre: volta uns 20 min.
  let [ctx, v] = monta([ativo, aviao({ alt_baro: 'ground' }), ativo, aviao()]);
  assert.equal(ctx.verificarVoo_(v, Date.parse('2030-03-10T16:07:00Z')).avisos.length, 0); assert.ok(!v.real_partida);
  let r = ctx.verificarVoo_(v, Date.parse('2030-03-10T16:27:00Z'));
  assert.match(r.avisos[0].mensagem, /decolou por volta das 13:0[6-9], chegada prevista às 14:50\./);
  assert.equal(v.matricula, 'PR-AAA'); assert.equal(v.aeronave, 'A321'); assert.equal(v.real_aprox, '1');
  // Avião de outra rota com o mesmo código não conta.
  [ctx, v] = monta([ativo, aviao({ lat: 10, lon: -60 })]);
  assert.equal(ctx.verificarVoo_(v, Date.parse('2030-03-10T16:20:00Z')).avisos.length, 0);
  // Sem antena nenhuma: aceita depois de 40 min; se a hora certa chegar, corrige sem avisar de novo.
  [ctx, v] = monta([ativo, nada, nada, { code: 200, body: avs({ status: 'active', decolou: '2030-03-10T13:17:00+00:00' }) }]);
  r = ctx.verificarVoo_(v, Date.parse('2030-03-10T16:45:00Z'));
  assert.match(r.avisos[0].mensagem, /já está em voo, chegada prevista às 14:50\./);
  r = ctx.verificarVoo_(v, Date.parse('2030-03-10T16:50:00Z'));
  assert.equal(r.avisos.length, 0); assert.equal(v.real_partida, '2030-03-10T16:17:00.000Z'); assert.equal(v.real_aprox, '');
  // "Pousou" sem hora com o avião ainda no ar: espera.
  [ctx, v] = monta([sem({ status: 'landed' }), aviao({ lat: -24, lon: -47 })]); v.real_partida = '2030-03-10T16:20:00.000Z';
  assert.equal(ctx.verificarVoo_(v, Date.parse('2030-03-10T17:52:00Z')).avisos.length, 0); assert.ok(!v.real_chegada);
  // Já no chão, ainda sem a hora: não usa a da consulta; quando a certa chega, corrige calado e fecha a duração.
  const chegou = (o) => { const x = sem({ status: 'landed', ...o }); x.body.data[0].arrival.estimated = null; return x; };
  [ctx, v] = monta([chegou({}), nada, nada, chegou({ decolou: '2030-03-10T13:17:00+00:00', pousou: '2030-03-10T14:44:00+00:00' })]);
  v.real_partida = '2030-03-10T16:20:00.000Z'; v.real_aprox = '1';
  r = ctx.verificarVoo_(v, Date.parse('2030-03-10T18:04:00Z'));
  assert.match(r.avisos[0].mensagem, /já pousou em GRU\.$/); assert.equal(v.real_chegada, '2030-03-10T17:50:00.000Z'); assert.equal(v.real_aprox, '3'); assert.equal(v.duracao, 110);
  r = ctx.verificarVoo_(v, Date.parse('2030-03-10T18:44:00Z'));
  assert.ok(!r.avisos.some((x) => x.tipo === 'pousou')); assert.equal(v.real_chegada, '2030-03-10T17:44:00.000Z'); assert.equal(v.real_aprox, '');
});

test('hora do pouso pela posição do avião: consulta logo depois, e o chão do destino confirma o pouso', () => {
  const M = 60000, memo = {}, t = (s) => Date.parse(`2030-03-10T${s}:00Z`);
  const aviao = (x) => ({ code: 200, body: { ac: [{ flight: 'TAM9001', r: 'PR-AAA', t: 'A321', lat: -23.6, lon: -46.6, alt_baro: 3000, gs: 140, track: 13, seen_pos: 0, ...x }] } });
  const ativo = () => { const b = avs({ status: 'active' }); b.data[0].aircraft = null; return { code: 200, body: b }; };
  const { ctx, props } = ambiente([aviao(), ativo(), aviao({ alt_baro: 'ground', lat: -23.43, lon: -46.47 })]);
  soAvs(ctx, props);
  ctx.CacheService = { getScriptCache: () => ({ get: (k) => memo[k] ?? null, put: (k, x) => { memo[k] = x; } }) };
  ctx.coordDe_ = (c) => ({ POA: [-29.99, -51.17], GRU: [-23.43, -46.47] })[c];
  const v = { ...voo(), chegada_utc: '2030-03-10T17:50:00.000Z', duracao: 110, real_partida: '2030-03-10T16:00:00.000Z', real_aprox: '1' };
  // Adiantado: às 17:30 está a 23 km; pousa em uns 5 min, então confere em 10 (e não às 17:58).
  const eta = ctx.etaPeloSinal_(v, t('17:30'));
  assert.ok(eta > t('17:34') && eta < t('17:37'), new Date(eta).toISOString());
  assert.equal(ctx.proximaConsultaMs_(v, t('17:30'), eta), eta + 5 * M - t('17:30'));
  assert.equal(ctx.proximaConsultaMs_(v, t('17:50'), eta), 10 * M, 'passou da hora: de 10 em 10');
  delete memo['pos:v1'];
  // A API ainda diz "em voo", mas ele já está no chão do destino.
  const r = ctx.verificarVoo_(v, t('17:41'));
  assert.deepEqual(Array.from(r.avisos, (a) => a.tipo), ['pousou']);
  assert.match(r.avisos[0].mensagem, /já pousou em GRU/); assert.equal(v.real_chegada, '2030-03-10T17:41:00.000Z'); assert.equal(v.real_aprox, '3');
  assert.equal(ctx.etaPeloSinal_(v, t('17:42')), 0, 'pousou: não calcula mais');
  // Avião no chão de outro aeroporto não conta.
  assert.equal(ctx.pousoPeloSinal_({ ...v, real_chegada: '', destino: 'POA' }, t('17:42')), '');
});

test('mala na conexão: o aviso de pouso e o lembrete de saída já dizem onde pegar', () => {
  const { ctx } = ambiente([]);
  const v = (id, o, d, p, c, x = {}) => ({ id, voo: 'LA 9001', data: '2030-06-26', origem: o, destino: d, partida_utc: p, chegada_utc: c, partida: '13:05', chegada: '19:55', status: 'programado', reserva: '', ...x });
  const l = [v('a', 'FCO', 'GRU', '2030-06-26T11:05:00Z', '2030-06-26T22:55:00Z'), v('b', 'GRU', 'POA', '2030-06-27T01:50:00Z', '2030-06-27T03:35:00Z')];
  const av = [{ tipo: 'pousou', id: 'a', mensagem: 'pousou em GRU.' }, { tipo: 'pousou', id: 'b', mensagem: 'pousou em POA.' }];
  ctx.malaNoPouso_(av, l);
  assert.match(av[0].mensagem, /^pousou em GRU\. Pegue a mala em GRU, passe pela alfândega.*Duty Free/); assert.equal(av[1].mensagem, 'pousou em POA.');
  assert.equal(ctx.malasDaViagem_(l[0], [l[1]]), ' Mala: pegar e despachar de novo em GRU.');
  assert.equal(ctx.malasDaViagem_(v('c', 'POA', 'GRU', '2030-06-12T16:45:00Z', '2030-06-12T18:35:00Z'), [v('d', 'GRU', 'FCO', '2030-06-12T20:50:00Z', '2030-06-13T08:15:00Z')]), ' Mala: confira se a etiqueta vai até FCO.');
  assert.equal(ctx.malasDaViagem_(l[1], []), '');
});

test('link da família: atraso não derruba, voo trocado entra no mesmo link, e a página diz por que acabou', () => {
  const { ctx } = ambiente([]);
  const v = { id: 'a1', voo: 'LA 9001', data: '2030-06-12', origem: 'POA', destino: 'GRU', partida: '10:00', chegada: '11:40', partida_utc: '2030-06-12T13:00:00.000Z', chegada_utc: '2030-06-12T14:40:00.000Z', status: 'programado' };
  ctx.gravarVoo_({ ...v });
  const tok = ctx.handleAcompLink_({ ids: ['a1'], titulo: 'SP' }, 'a@b.com').token;
  const abre = (quando, t = tok) => JSON.parse(ctx.acompanharGet_(t, Date.parse(quando)).texto);
  assert.equal(abre('2030-01-02T00:00:00Z').ok, true, 'funciona meses antes'); assert.equal(abre('2030-06-14T10:00:00Z').ok, true);
  // Remarcado para 5 dias depois: o monitor empurra o prazo.
  ctx.renovarAcomp_([{ ...v, partida_utc: '2030-06-17T13:00:00.000Z', chegada_utc: '2030-06-17T14:40:00.000Z' }], Date.parse('2030-06-13T00:00:00Z'));
  assert.equal(abre('2030-06-18T10:00:00Z').ok, true); const fim = abre('2030-06-20T00:00:00Z');
  assert.equal(fim.titulo, 'Viagem encerrada'); assert.match(fim.message, /venceu em 19\/06/);
  // Voo novo na mesma viagem: mesmo endereço.
  ctx.gravarVoo_({ ...v, id: 'a2', voo: 'LA 9002' });
  assert.equal(ctx.handleAcompLink_({ ids: ['a1', 'a2'], titulo: 'SP' }, 'a@b.com').token, tok); assert.equal(abre('2030-06-12T00:00:00Z').result.trechos.length, 2);
  ctx.handleAcompDesligar_({ token: tok }, 'a@b.com'); assert.equal(abre('2026-12-29T00:00:00Z').titulo, 'Link desativado');
  assert.match(abre('2030-06-12T00:00:00Z', 'f'.repeat(32)).message, /não existe/);
});

test('link da família rápido: não relê a planilha a cada abertura, vale na hora quando muda, e a posição vem à parte', () => {
  const { ctx } = ambiente([aviaoSerp({})]); const mem = comCache(ctx);
  const t0 = Date.parse('2030-05-01T12:40:00Z');
  ctx.gravarVoo_({ id: 'a1', voo: 'LA 9001', data: '2030-05-01', origem: 'POA', destino: 'GRU', partida: '09:00', chegada: '10:40', partida_utc: '2030-05-01T12:00:00.000Z', chegada_utc: '2030-05-01T13:40:00.000Z', status: 'programado', api_portao: '1' });
  const tok = ctx.handleAcompLink_({ ids: ['a1'], titulo: 'SP' }, 'a@b.com').token;
  let leituras = 0; const ler = ctx.lerVoos_; ctx.lerVoos_ = () => { leituras += 1; return ler(); };
  const abre = (pos) => JSON.parse(ctx.acompanharGet_(tok, t0, pos).texto);
  assert.equal(abre().result.trechos[0].api_portao, '1'); assert.equal(abre().result.trechos[0].api_posicao, ''); assert.equal(leituras, 1, 'a segunda vem da memória, sem esperar o avião');
  assert.equal(abre(true).pos.a1.fonte, 'adsb'); const n = leituras;
  assert.equal(JSON.parse(abre().result.trechos[0].api_posicao).alt, 9144, 'já achada, vai junto'); assert.equal(leituras, n);
  const v = ler()[0]; v.api_portao = '2'; ctx.gravarVoo_(v); assert.equal(abre().result.trechos[0].api_portao, '2', 'mudou o portão: vale na hora');
  ctx.handleAcompDesligar_({ token: tok }, 'a@b.com'); assert.equal(abre().ok, false); assert.ok(mem.size);
});

test('preço monitorado: registra só quando muda, e "Já comprei" para tudo sem apagar', () => {
  const { ctx, props } = ambiente([]); props.SERPAPI_KEY = 'x';
  let preco = 4000, buscas = 0;
  ctx.serpapiTodas_ = (l) => l.map((q) => { buscas += 1; const o = q.date_range_start; return q.engine === 'google_flights_calendar' && q.round_trip_days === '10' ? { prices: [{ outbound_date: o, return_date: ctx.somarDias_(o, 10), price: preco }] } : {}; });
  const linhas = []; const aba = ctx.aba_; ctx.aba_ = (n, c) => (n === 'Precos' ? { appendRow: (l) => linhas.push(l) } : aba(n, c));
  const D = 864e5, t = Date.parse('2030-02-10T15:00:00Z');
  const id = ctx.handlePrecoSalvar_({ flex: 1, de: 'POA', para: 'BKK', dmin: 10, dmax: 10 }, 'a@b.com').precos[0].id;
  // Monitoramento de antes desta versão: tem preço, mas não o "menor". Começa pelo que tem.
  ctx.mudarAlvos_((l) => { delete l[0].menor; delete l[0].reg; l[0].quando = '2030-02-08T12:00:00.000Z'; return l; }); linhas.length = 0;
  assert.equal(ctx.vigiaPrecos_(t + 2 * D).length, 0); assert.equal(linhas.length, 0, 'igual: não registra');
  preco = 4300; assert.equal(ctx.vigiaPrecos_(t + 4 * D).length, 0); assert.equal(linhas.length, 1);
  preco = 3990; const a = ctx.vigiaPrecos_(t + 6 * D);
  assert.match(a[0].mensagem, /R\$ 3\.990 por pessoa\. É o menor preço já visto\. Antes: R\$ 4\.000, em 08\/02 às 09:00\./);
  assert.deepEqual([linhas[1][2], linhas[1][3], linhas[1][6], linhas[1][7]].map(String), ['POA-BKK', '3990', '4300', '3990']);
  ctx.handlePrecoComprado_({ id }, 'a@b.com'); const n = buscas; preco = 1000;
  assert.equal(ctx.vigiaPrecos_(t + 20 * D).length, 0); assert.equal(buscas, n, 'comprado não gasta busca'); assert.equal(ctx.lerAlvos_()[0].menor.preco, 3990);
  ctx.handlePrecoComprado_({ id, comprado: false }, 'a@b.com'); assert.equal(ctx.vigiaPrecos_(t + 20 * D).length, 1, 'voltou a conferir');
  // Pausar: não busca nem avisa, guarda tudo; retomar volta a conferir.
  const p = ctx.handlePrecoPausar_({ id }, 'a@b.com').precos[0], g = buscas; preco = 900;
  assert.ok(p.pausado); assert.equal(p.menor.preco, 1000); assert.ok(p.reg.length > 2);
  assert.equal(ctx.vigiaPrecos_(t + 40 * D).length, 0); assert.equal(buscas, g, 'pausado não gasta busca');
  assert.equal(ctx.handlePrecoPausar_({ id, pausado: false }, 'a@b.com').precos[0].pausado, undefined);
  assert.match(ctx.vigiaPrecos_(t + 40 * D)[0].mensagem, /900.*menor preço já visto/); assert.ok(buscas > g);
});
