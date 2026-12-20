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
      getUuid: () => cripto.randomUUID(),
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (alg, txt) => [...cripto.createHash('sha256').update(String(txt)).digest()].map((b) => (b > 127 ? b - 256 : b)),
      base64EncodeWebSafe: (b) => Buffer.from((typeof b === 'string' ? Buffer.from(b) : b.map((x) => x & 255))).toString('base64url') + '=',
    },
    UrlFetchApp: { fetch: (url) => {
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
