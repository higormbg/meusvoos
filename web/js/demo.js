// Voos FICTÍCIOS do modo demonstração. Nenhum dado real fica no repositório.

function dataDaqui(dias) {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function vooDemo() {
  const v = (id, dias, voo, origem, destino, extra = {}) => ({ id, data: dataDaqui(dias), voo, origem, destino, status: dias < 0 ? 'realizado' : 'programado', fonte: 'demo', ...extra });
  return [
    v('d1', -420, 'G3 1500', 'POA', 'GRU', { duracao: 95, aeronave: 'B738' }),
    v('d2', -416, 'G3 1503', 'GRU', 'POA', { duracao: 98, aeronave: 'B38M' }),
    v('d3', -300, 'CM 724', 'POA', 'PTY', { duracao: 445, aeronave: 'B38M' }),
    v('d4', -300, 'CM 216', 'PTY', 'CUN', { duracao: 125, aeronave: 'B738' }),
    v('d5', -292, 'CM 217', 'CUN', 'PTY', { duracao: 130, aeronave: 'B738' }),
    v('d6', -292, 'CM 725', 'PTY', 'POA', { duracao: 430, aeronave: 'B38M' }),
    v('d7', -200, 'LA 3000', 'POA', 'CGH', { duracao: 92, aeronave: 'A320' }),
    v('d8', -198, 'LA 3001', 'CGH', 'POA', { duracao: 99, aeronave: 'A20N' }),
    v('d9', -120, 'AD 4000', 'POA', 'VCP', { duracao: 96, aeronave: 'A20N' }),
    v('d10', -117, 'AD 4001', 'VCP', 'POA', { duracao: 97, aeronave: 'E295' }),
    v('d11', -60, 'LA 700', 'GRU', 'SCL', { duracao: 255, aeronave: 'A321' }),
    v('d12', -55, 'LA 701', 'SCL', 'GRU', { duracao: 230, aeronave: 'A20N' }),
    v('d13', 9, 'LA 3100', 'POA', 'GRU', { partida: '07:10', chegada: '08:50', duracao: 100 }),
    v('d14', 9, 'LA 8000', 'GRU', 'LIS', { partida: '11:40', chegada: '01:55', dias: 1, aeronave: 'B789', api_portao: '' }),
    v('d15', 23, 'LA 8001', 'LIS', 'GRU', { partida: '10:20', chegada: '18:05', status: 'alterado' }),
    v('d16', 23, 'LA 3101', 'GRU', 'POA', { partida: '20:40', chegada: '22:25', status: 'cancelado' }),
  ];
}

export function precosDemo() {
  return [{ id: 'p1', de: 'POA', para: 'GIG', ida: dataDaqui(60), volta: dataDaqui(64), direto: true, max: 500, preco: 640, quando: new Date(Date.now() - 2 * 864e5).toISOString(), avisado: 0 },
    { id: 'p2', flex: 1, de: 'POA', para: 'JFK', sai1: '', ida: '', volta: '', dmin: 5, dmax: 7, direto: false, pessoas: 2, max: 0, costuma: 4100, preco: 3890, quando: new Date(Date.now() - 864e5).toISOString(), melhor: { ida: dataDaqui(75), volta: dataDaqui(81), preco: 3890, dias: 6 }, mais: { ida: dataDaqui(74), volta: dataDaqui(82), preco: 3390, dias: 8 }, avisado: 0,
      menor: { preco: 3640, quando: new Date(Date.now() - 5 * 864e5).toISOString(), ida: dataDaqui(70), volta: dataDaqui(76) }, reg: [[9, 4210], [5, 3640], [1, 3890]].map(([n, v]) => [new Date(Date.now() - n * 864e5).toISOString(), v]) }];
}

export function avisosDemo() {
  return [
    { quando: new Date(Date.now() - 3 * 3600e3).toISOString(), voo: 'LA 3101', tipo: 'cancelado', mensagem: 'A companhia cancelou o voo LA 3101 (GRU → POA). Confira a reacomodação.', fonte: 'api' },
    { quando: new Date(Date.now() - 26 * 3600e3).toISOString(), voo: 'LA 8001', tipo: 'horario', mensagem: 'Partida mudou de 09:50 para 10:20.', fonte: 'email' },
  ];
}

const somar = (r, n) => { if (n > 1) r.itens.forEach((x) => { x.total = x.preco * n; }); return r; };

export const cambioDemo = (moeda) => ({ moeda, hoje: moeda === 'EUR' ? 6 : 5.2, data: dataDaqui(-1), min: 5.1, max: 6.4 });

export function promosDemo(tipo, pessoas, datas = {}) {
  const r = promos1(tipo);
  if (datas.ida) r.itens.forEach((x) => { x.ida = datas.ida; x.volta = datas.volta; });
  return somar(r, pessoas);
}

function promos1(tipo) {
  const dias = { fds: 2, semana: 7, quinzena: 14 }[tipo] || 7;
  const o = (cidade, para, em, preco, normal, desconto, cia, cod, paradas) => ({ cidade, pais: para === 'GIG' || para === 'CGB' ? 'Brasil' : 'Exterior', para, preco, normal, desconto, ida: dataDaqui(em), volta: dataDaqui(em + dias), paradas, cia, cod, link: 'https://www.google.com/travel/flights' });
  return { itens: [o('Cuiabá', 'CGB', 85, 675, 1381, 51, 'LATAM', 'LA', 1), o('Rio de Janeiro', 'GIG', 60, 412, 780, 47, 'GOL', 'G3', 0), o('Santiago', 'SCL', 90, 1190, 1900, 37, 'LATAM', 'LA', 1), o('Buenos Aires', 'EZE', 75, 890, 1210, 26, 'Aerolíneas Argentinas', 'AR', 0)], quando: new Date().toISOString(), restam: 238 };
}

export function passagensDemo(f) {
  const r = somar(passagens1(f), f.pessoas);
  if (f.pessoas > 1) { r.comparado = true; r.itens[1].separado = { um: r.itens[1].preco - 80, economia: 80 }; }
  return r;
}

function passagens1(f) {
  const x = (sai, chega, preco, cia, cod, min, conexoes = []) => ({ preco, cias: [cia], cod, voos: [], de: f.de, para: f.para, sai: `${f.ida} ${sai}`, chega: `${f.ida} ${chega}`, duracao: min, conexoes, tok: `i:demo${preco}` });
  return { itens: [x('06:10', '07:50', 398, 'GOL', 'G3', 100), x('09:00', '10:35', 455, 'LATAM', 'LA', 95), x('12:20', '17:05', 520, 'Azul', 'AD', 285, ['VCP'])], nivel: 'baixo', faixa: [450, 820], link: 'https://www.google.com/travel/flights', quando: new Date().toISOString(), restam: 237 };
}

export function vendedoresDemo(f) {
  return somar(vendedores1(f), f.pessoas);
}

function vendedores1(f) {
  const p = Number(f.tok.replace(/\D/g, '')) || 400;
  return {
    itens: [{ nome: 'Agência Exemplo', preco: p, cia: false }, { nome: 'Companhia Exemplo', preco: p + 38, cia: true }, { nome: 'Outra Agência', preco: p + 61, cia: false }],
    volta: f.volta ? { de: f.para, para: f.de, sai: `${f.volta} 18:20`, chega: `${f.volta} 20:05`, cias: ['GOL'], conexoes: [] } : null,
    link: 'https://www.google.com/travel/flights', restam: 235,
  };
}

const CEU_DEMO = [[-19.5, -49.8, 328, 899, 'LA 9400', 'A320', 10900, 'TAM9400', 'PR-XXX', 0], [-15, -48.1, 357, 886], [-13, -45.5, 215, 885, 'LA 9410', 'A320', 10900], [-27.5, -50, 200, 850, 'G3 9500', 'B738', 10300], [-9, -36, 30, 900], [-5, -33, 35, 930], [-32, -57, 220, 860], [6, -73, 340, 840], [26, -78, 150, 880], [37, -12, 210, 910], [41, -5, 80, 850], [43, 10, 160, 840], [39, 14, 300, 830]];
export const ceuDemo = (g) => ({ quando: new Date().toISOString(), avioes: CEU_DEMO.filter((_, i) => i % 4 === g) });
