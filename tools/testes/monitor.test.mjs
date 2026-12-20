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
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, getProperties: () => props, setProperties: (o) => Object.assign(props, o) }) },
    SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => abas[n] || null, insertSheet: (n) => { abas[n] = n === 'Voos' ? sheet : { ...mini(), }; return abas[n]; } }) },
    Utilities: {
      formatDate: (d, tz, f) => (f === 'Z' ? zona(d, tz) : f === 'yyyy-MM' ? d.toISOString().slice(0, 7) : f === 'MM/yyyy' ? d.toISOString().slice(5, 7) + '/' + d.toISOString().slice(0, 4) : d.toISOString().slice(0, 10)),
      getUuid: () => 'abcdef123456789',
    },
    UrlFetchApp: { fetch: (url) => { const r = respostas.shift(); return { getResponseCode: () => r.code, getContentText: () => JSON.stringify(r.body ?? '') }; } },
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
