// Telas: Próximos, Histórico, Passaporte, detalhe do voo, cadastro e Mais.
// Cada tela devolve { html, depois(raiz) }: o HTML é montado de uma vez e "depois" liga o que
// precisa de JavaScript (globo, larguras das barras, campos com sugestão).

import { CONFIG } from './config.js?v=0.5.0';
import { api } from './api.js?v=0.5.0';
import { esc, icon, dataCurta, diaSemana, duracao, num, toast } from './ui.js?v=0.5.0';
import {
  aero, buscarAeroportos, enriquecer, ordenarPorData, viagens, diasAte, estatisticas, paraGlobo, partesVoo,
  nomeAeronave, nomePais, STATUS, utcDe, dicaVoo,
} from './dados.js?v=0.5.0';
import { criarGlobo } from './globo.js?v=0.5.0';

let globoAtivo = null;
export function limparTela() { if (globoAtivo) { globoAtivo.destruir(); globoAtivo = null; } }

// Voos enriquecidos: calculados uma vez por versão dos dados e refeitos a cada minuto
// (o que "já passou" muda com o relógio).
let memo = { base: null, t: 0, voos: [] };
function enriquecidos(d) {
  const agora = Date.now();
  if (memo.base !== d.voos || agora - memo.t > 60e3) memo = { base: d.voos, t: agora, voos: d.voos.map((v) => enriquecer(v, agora)) };
  return memo.voos;
}

// ---------- Peças ----------

const pill = (status) => {
  const s = STATUS[status] || STATUS.programado;
  return `<span class="pill pill-${s.cls}">${esc(s.txt)}</span>`;
};

const badge = (v) => `<span class="cia" aria-hidden="true">${esc(v.cia || '✈')}</span>`;

function chips(v) {
  return [v.dur ? duracao(v.dur, v.durAprox) : '', v.aeronave ? String(v.aeronave).toUpperCase() : '', v.matricula || '']
    .filter(Boolean).map((c) => `<span class="chip">${esc(c)}</span>`).join('');
}

function linhaVoo(v) {
  const cidadeO = v.o ? v.o.cidade : v.origem, cidadeD = v.d ? v.d.cidade : v.destino;
  return `<a class="linha ${v.status === 'cancelado' ? 'is-cancelado' : ''}" href="#/voo/${encodeURIComponent(v.id)}">
    ${badge(v)}
    <span class="linha-meio">
      <span class="linha-topo"><b>${esc(v.vooTxt)}</b> ${esc(v.origem)} → ${esc(v.destino)}</span>
      <span class="linha-cidades">${esc(cidadeO)} → ${esc(cidadeD)}</span>
      <span class="chips">${chips(v)}${v.status !== 'realizado' && v.status !== 'programado' ? pill(v.status) : ''}</span>
    </span>
    <span class="linha-data">${esc(dataCurta(v.data))}</span>
  </a>`;
}

function quando(v) {
  const n = diasAte(v.data);
  if (v.depUtc) {
    const h = (v.depUtc - Date.now()) / 3600e3;
    if (h > 0 && h < 20) return `em ${h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${Math.round(h)} h`}`;
  }
  if (n === 0) return 'hoje';
  if (n === 1) return 'amanhã';
  return n > 0 ? `em ${num(n)} dias` : '';
}

const hora = (t) => esc(t || '--:--');

function cartaoTrecho(v, grande = false) {
  const cancelado = v.status === 'cancelado';
  const portao = [v.api_terminal && `Terminal ${v.api_terminal}`, v.api_portao && `Portão ${v.api_portao}`].filter(Boolean).join(' · ');
  return `<a class="trecho ${grande ? 'trecho-grande' : ''} ${cancelado ? 'is-cancelado' : ''}" href="#/voo/${encodeURIComponent(v.id)}">
    <div class="trecho-cab">${badge(v)}<span><b>${esc(v.vooTxt)}</b> · ${esc(v.ciaNome)}</span><span class="trecho-data">${esc(diaSemana(v.data))}, ${esc(dataCurta(v.data))}</span></div>
    <div class="trecho-rota">
      <div><span class="iata">${esc(v.origem)}</span><span class="cidade">${esc(v.o ? v.o.cidade : '')}</span><span class="horario ${cancelado ? 'riscado' : ''}">${hora(v.partida)}</span></div>
      <div class="trecho-linha"><span>${esc(v.dur ? duracao(v.dur, v.durAprox) : '')}</span>${icon('plane', 'ico aviao')}</div>
      <div class="dir"><span class="iata">${esc(v.destino)}</span><span class="cidade">${esc(v.d ? v.d.cidade : '')}</span><span class="horario ${cancelado ? 'riscado' : ''}">${hora(v.chegada)}${Number(v.dias) ? `<sup>+${esc(v.dias)}</sup>` : ''}</span></div>
    </div>
    <div class="trecho-pe">${pill(v.status)}${portao ? `<span class="muted">${esc(portao)}</span>` : ''}${v.api_partida && v.status === 'atrasado' ? `<span class="muted">Nova partida ${esc(v.api_partida)}</span>` : ''}</div>
  </a>`;
}

function anos(voos) {
  return [...new Set(voos.map((v) => v.ano).filter(Boolean))].sort().reverse();
}

function seletorAno(lista, atual, rota) {
  return `<nav class="anos scroll" aria-label="Filtrar por ano">${['todos', ...lista].map((a) => `<a class="ano ${a === atual ? 'is-on' : ''}" ${a === atual ? 'aria-current="page"' : ''} href="#/${rota}/${encodeURIComponent(a)}">${a === 'todos' ? 'Todos' : esc(a)}</a>`).join('')}</nav>`;
}

function avisosHtml(avisos) {
  if (!avisos || !avisos.length) return '';
  const fmt = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  return `<section class="bloco"><h2>Avisos recentes</h2><ul class="avisos">${avisos.slice(0, 6).map((a) => `
    <li class="aviso aviso-${esc(a.tipo)}">${icon(a.fonte === 'email' ? 'mail' : 'alert')}<div><b>${esc(a.voo || 'Voo')}</b> ${esc(a.mensagem)}<span class="muted">${esc(fmt(a.quando))} · ${a.fonte === 'email' ? 'e-mail da companhia' : 'API de voos'}</span></div></li>`).join('')}</ul></section>`;
}

// ---------- Próximos ----------

export async function telaProximos() {
  const d = await api.listar();
  const voos = enriquecidos(d);
  const grupos = viagens(voos);
  if (!grupos.length) {
    return { html: `<div class="vazio">${icon('plane', 'ico ico-xl')}<h1>Nenhum voo pela frente</h1><p class="muted">Cadastre o próximo voo e o app passa a acompanhar status, horário e portão.</p><a class="btn btn-pri" href="#/novo">${icon('plus')} Adicionar voo</a></div>${avisosHtml(d.avisos)}` };
  }
  const [prox, ...resto] = grupos;
  const temCancelado = grupos.some((g) => g.trechos.some((t) => t.status === 'cancelado'));
  const viagemHtml = (g, destaque) => {
    const ult = g.trechos[g.trechos.length - 1];
    const titulo = g.trechos.length > 1 ? `${g.trechos[0].o ? g.trechos[0].o.cidade : g.trechos[0].origem} → ${ult.d ? ult.d.cidade : ult.destino}` : '';
    return `<section class="viagem ${destaque ? 'viagem-prox' : ''}">
      ${destaque ? `<p class="contagem"><b>${esc(quando(g.trechos[0]))}</b>${esc(titulo)}</p>` : `<h3>${esc(dataCurta(g.trechos[0].data))}${titulo ? ` · ${esc(titulo)}` : ''} <span class="muted">${esc(quando(g.trechos[0]))}</span></h3>`}
      ${g.trechos.map((t, i) => {
        const c = g.conexoes[i - 1];
        const conexao = c ? `<div class="conexao ${c.min < 60 ? 'is-curta' : ''}">${esc(duracao(c.min))} em ${esc(c.em)}${c.troca ? ' (troca de aeroporto)' : ''}</div>` : '';
        return conexao + cartaoTrecho(t, destaque && i === 0);
      }).join('')}
    </section>`;
  };
  return {
    html: `
      ${temCancelado ? `<div class="alerta">${icon('alert')}<div><b>Há trecho cancelado pela companhia.</b> Confira a reacomodação no app ou site da companhia e atualize o voo aqui.</div></div>` : ''}
      ${viagemHtml(prox, true)}
      ${resto.length ? `<section class="bloco"><h2>Depois</h2>${resto.map((g) => viagemHtml(g, false)).join('')}</section>` : ''}
      ${avisosHtml(d.avisos)}`,
  };
}

// ---------- Histórico ----------

export async function telaHistorico(ano = 'todos', busca = '') {
  const d = await api.listar();
  // Histórico é só o que já aconteceu; o que vem pela frente fica em Próximos.
  const voos = enriquecidos(d).filter((v) => v.passou);
  if (!voos.length) {
    return { html: `<div class="vazio">${icon('list', 'ico ico-xl')}<h1>Nenhum voo no histórico</h1><p class="muted">Os voos aparecem aqui depois que acontecem. Para registrar um voo antigo, toque em +.</p></div>` };
  }
  const q = busca.trim().toLowerCase();
  const filtrados = ordenarPorData(voos.filter((v) => (ano === 'todos' || v.ano === ano)
    && (!q || [v.vooTxt, v.origem, v.destino, v.o && v.o.cidade, v.d && v.d.cidade, v.ciaNome, v.matricula, v.aeronave].join(' ').toLowerCase().includes(q))), true);
  const porAno = new Map();
  filtrados.forEach((v) => { if (!porAno.has(v.ano)) porAno.set(v.ano, []); porAno.get(v.ano).push(v); });
  return {
    html: `
      ${seletorAno(anos(voos), ano, 'historico')}
      <label class="busca">${icon('search')}<input id="busca" type="search" placeholder="Voo, cidade, companhia, matrícula" value="${esc(busca)}" data-action="buscar" autocomplete="off"></label>
      ${filtrados.length ? [...porAno.entries()].map(([a, vs]) => `
        <section class="grupo-ano"><h2><span>${esc(a)}</span><span class="muted">${((n) => `${n} voo${n === 1 ? '' : 's'}`)(vs.filter((v) => v.conta).length)}</span></h2>
        ${vs.map(linhaVoo).join('')}</section>`).join('') : `<p class="vazio-curto muted">Nenhum voo encontrado.</p>`}`,
    depois(raiz) {
      const i = raiz.querySelector('#busca');
      if (busca && i) { i.focus(); i.setSelectionRange(busca.length, busca.length); }
    },
  };
}

// ---------- Passaporte ----------

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const SEMANA_CURTA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

function diasHoras(min) {
  const d = Math.floor(min / 1440), h = Math.round((min % 1440) / 60);
  return d ? `${d}d ${h}h` : `${h}h`;
}

export async function telaPassaporte(ano = 'todos') {
  const d = await api.listar();
  const todos = enriquecidos(d).filter((v) => v.passou);
  const voos = todos.filter((v) => ano === 'todos' || v.ano === ano);
  const e = estatisticas(voos);
  const g = paraGlobo(voos);
  const plural = (n, s, p = `${s}s`) => `${num(n)} ${n === 1 ? s : p}`;
  const barras = (titulo, lista, fmt = (k) => k, valor = (n) => num(n), nota = '', max = 6) => (lista.length ? `<section class="bloco"><h2>${esc(titulo)}</h2><div class="barras">${lista.slice(0, max).map(([k, n]) => `
    <div class="barra"><span class="barra-nome">${esc(fmt(k))}</span><span class="barra-trilho"><span class="barra-cheia" data-w="${(n / lista[0][1]) * 100}"></span></span><span class="barra-n">${esc(valor(n, k))}</span></div>`).join('')}</div>${nota ? `<p class="nota muted">${esc(nota)}</p>` : ''}</section>` : '');
  const colunas = (rotulos, valores) => {
    const max = Math.max(1, ...valores);
    return `<div class="colunas">${valores.map((n, i) => `<div class="coluna" title="${esc(rotulos[i])}: ${n}"><span class="coluna-n">${n || ''}</span><span class="coluna-barra" data-h="${(n / max) * 100}"></span><span class="coluna-rot">${esc(rotulos[i])}</span></div>`).join('')}</div>`;
  };
  const recorde = (rot, v, extra) => (v ? `<a class="recorde" href="#/voo/${encodeURIComponent(v.id)}"><span class="muted">${esc(rot)}</span><b>${esc(v.origem)} → ${esc(v.destino)}</b><span>${esc(extra(v))}</span></a>` : '');
  const kmDe = (v) => `${num(v.km)} km · ${v.vooTxt} · ${dataCurta(v.data)}`;
  const tempoDe = (v) => `${duracao(v.dur)} · ${v.vooTxt} · ${dataCurta(v.data)}`;
  const temPeriodo = Object.values(e.periodo).some(Boolean);
  const temAssento = Object.values(e.assentos).reduce((a, b) => a + b, 0) >= 5;
  const mini = (rot, val, sub = '') => `<div class="mini"><span class="muted">${esc(rot)}</span><b>${esc(val)}</b>${sub ? `<span class="muted">${esc(sub)}</span>` : ''}</div>`;

  return {
    html: `
      ${seletorAno(anos(todos), ano, 'passaporte')}
      <div class="globo-caixa"><canvas id="globo" class="globo" aria-label="Globo com ${g.rotas.length} rotas voadas"></canvas><p class="globo-dica muted">Arraste para girar · pinça para aproximar</p></div>
      <div class="numeros">
        <div class="numero numero-destaque"><b>${num(e.voos)}</b><span>voos · ${num(e.domesticos)} nacionais, ${num(e.internacionais)} internacionais, ${num(e.longos)} longos</span></div>
        <div class="numero"><b>${num(e.km)}</b><span>km · ${num(e.voltas, 1)} volta${e.voltas >= 1.95 ? 's' : ''} na Terra</span></div>
        <div class="numero"><b>${e.aprox ? '~' : ''}${esc(diasHoras(e.horas * 60))}</b><span>no ar · ${e.aprox ? '~' : ''}${num(e.horas)} h</span></div>
        <div class="numero"><b>${num(e.aeroportos.length)}</b><span>aeroportos · ${plural(e.cidades, 'cidade')}</span></div>
        <div class="numero"><b>${num(e.paises.length)}</b><span>${esc(e.paises.map(nomePais).join(', ') || 'países')}</span></div>
        <div class="numero"><b>${num(e.cias.length)}</b><span>companhias</span></div>
      </div>
      ${!e.voos ? '<p class="vazio-curto muted">Nenhum voo realizado neste período.</p>' : `

      <section class="bloco"><h2>Distância</h2>
        <div class="minis">${mini('Média por voo', `${num(e.mediaKm)} km`)}${mini('Até a Lua', `${num(e.lua, 2)}×`, '384 mil km')}${mini('Por ano', `${num(e.kmAno)} km`, `média de ${plural(e.anosAtivos, 'ano')} voando`)}</div>
        <div class="recordes">${recorde('Mais longo', e.maisLongo, kmDe)}${e.maisCurto !== e.maisLongo ? recorde('Mais curto', e.maisCurto, kmDe) : ''}</div>
      </section>

      <section class="bloco"><h2>Tempo no ar</h2>
        <div class="minis">${mini('Total', `${e.aprox ? '~' : ''}${diasHoras(e.horas * 60)}`, `${num(e.dias, 1)} dias`)}${mini('Média por voo', duracao(e.mediaMin, e.aprox))}${mini('Semanas', num(e.dias / 7, 1))}</div>
        <div class="recordes">${recorde('Mais demorado', e.maisLongoTempo, tempoDe)}${e.maisCurtoTempo !== e.maisLongoTempo ? recorde('Mais rápido', e.maisCurtoTempo, tempoDe) : ''}</div>
      </section>

      <section class="bloco"><h2>Quando você voa</h2>
        <div class="painel"><h3>Por mês</h3>${colunas(MESES_CURTOS, e.porMes)}</div>
        <div class="painel"><h3>Por dia da semana</h3>${colunas(SEMANA_CURTA, e.porSemana)}</div>
        ${temPeriodo ? `<div class="painel"><h3>Horário de partida (voos com horário)</h3>${colunas(['madrugada', 'manhã', 'tarde', 'noite'], [e.periodo.madrugada, e.periodo.manha, e.periodo.tarde, e.periodo.noite])}</div>` : ''}
      </section>

      ${barras('Aeroportos mais visitados', e.aeroportos, (k) => { const a = aero(k); return a ? `${k} · ${a.cidade}` : k; }, (n) => num(n), 'Conexão de menos de 8 h conta como uma visita só.')}
      ${barras('Companhias', e.cias, (k) => k, (n, k) => { const km = (e.ciasKm.find(([c]) => c === k) || [0, 0])[1]; return `${num(n)} · ${num(km / 1000, 0)} mil km`; })}
      ${barras('Rotas', e.rotas)}
      ${barras('Países (voos de chegada)', e.paisesVoos, nomePais)}
      <section class="bloco"><h2>Continentes</h2><div class="etiquetas">${e.continentes.map(([c, q]) => `<span class="etiqueta">${esc(c)} · ${plural(q, 'país', 'países')}</span>`).join('')}</div></section>
      ${barras('Aeronaves', e.aeronaves)}

      <section class="bloco"><h2>Só no Meus Voos</h2>
        <div class="minis">
          ${e.primeiro ? mini('Voando desde', dataCurta(e.primeiro.data), `${e.primeiro.origem} → ${e.primeiro.destino}`) : ''}
          ${mini('Viagens', num(e.viagens), `saindo de ${e.casa}`)}
          ${e.recordeMes ? mini('Mês com mais voos', `${MESES_CURTOS[Number(e.recordeMes[0].slice(5, 7)) - 1]} ${e.recordeMes[0].slice(0, 4)}`, plural(e.recordeMes[1], 'voo')) : ''}
          ${mini('CO₂ estimado', `${num(e.co2, 1)} t`, '0,115 kg por km')}
        </div>
        ${e.ufs.length ? `<div class="painel"><h3>Estados do Brasil (${e.ufs.length} de 27)</h3><div class="etiquetas">${e.ufs.map((u) => `<span class="etiqueta">${esc(u)}</span>`).join('')}</div></div>` : ''}
        ${e.mesmaAeronave.length ? `<div class="painel"><h3>Mesmo avião mais de uma vez</h3><div class="etiquetas">${e.mesmaAeronave.slice(0, 12).map(([m, q]) => `<span class="etiqueta">${esc(m)} · ${q}×</span>`).join('')}</div></div>` : ''}
        ${temAssento ? `<div class="painel"><h3>Assento</h3>${colunas(['janela', 'meio', 'corredor'], [e.assentos.janela, e.assentos.meio, e.assentos.corredor])}</div>` : ''}
      </section>

      ${ano === 'todos' ? barras('Voos por ano', [...e.porAno].reverse(), (k) => k, (n) => num(n), '', 30) : ''}
      ${e.aprox ? '<p class="nota muted">~ Alguns voos sem horário ou duração: tempo estimado pela distância.</p>' : ''}`}`,
    depois(raiz) {
      raiz.querySelectorAll('[data-w]').forEach((el) => { el.style.width = `${Math.max(2, Number(el.dataset.w))}%`; });
      raiz.querySelectorAll('[data-h]').forEach((el) => { el.style.height = `${Math.max(Number(el.dataset.h) ? 4 : 0, Number(el.dataset.h))}%`; });
      const c = raiz.querySelector('#globo');
      if (c) globoAtivo = criarGlobo(c, g);
    },
  };
}

// ---------- Detalhe ----------

/** "em 188 dias" / "amanhã" / "hoje" / "em voo" para o topo do detalhe. */
function quandoDetalhe(v) {
  const dias = diasAte(v.data);
  const agora = Date.now();
  if (v.depUtc && v.depUtc <= agora) return '<b>em voo</b>chegada prevista ' + esc(v.chegada || '');
  if (dias <= 0) return `<b>hoje</b>${esc(v.partida ? `partida às ${v.partida}` : '')}`;
  if (dias === 1) return `<b>amanhã</b>${esc(v.partida ? `partida às ${v.partida}` : '')}`;
  return `<b>em ${num(dias)} dias</b>${esc(`${diaSemana(v.data)}, ${dataCurta(v.data)}`)}`;
}

/** O que a API disse, em português e sem susto quando o voo ainda está longe. */
function situacaoApi(v) {
  const s = v.api_status || '';
  if (!s) return v.api_checado ? '' : 'Ainda não consultado';
  if (/não encontrado/i.test(s) && diasAte(v.data) > 3) return 'Ainda não aparece na API (normal com essa antecedência; o app tenta de novo)';
  const mapa = { Expected: 'Previsto', Scheduled: 'Programado', Unknown: 'Sem informação ainda', Canceled: 'Cancelado', Cancelled: 'Cancelado', Delayed: 'Atrasado', Departed: 'Decolou', EnRoute: 'Em voo', Arrived: 'Chegou', Diverted: 'Desviado', Boarding: 'Embarque', CheckIn: 'Check-in aberto', GateClosed: 'Portão fechado', Approaching: 'Aproximando' };
  return mapa[s] || s;
}

export async function telaVoo(id) {
  const d = await api.listar();
  const cru = d.voos.find((v) => String(v.id) === String(id));
  if (!cru) return { html: `<p class="vazio-curto">Voo não encontrado. <a class="voltar" href="#/historico">Ir para o histórico</a></p>` };
  const v = enriquecidos(d).find((x) => x.id === cru.id) || enriquecer(cru);
  const aba = v.passou ? '#/historico' : '#/proximos';
  const fmtData = (iso) => { if (!iso) return ''; const x = new Date(iso); return Number.isNaN(+x) ? esc(iso) : x.toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  const campo = (rot, val) => (val ? `<div class="campo"><span class="muted">${esc(rot)}</span><span>${esc(val)}</span></div>` : '');
  const g = v.o && v.d ? { rotas: [{ a: v.o, b: v.d, n: 1, futura: !v.passou }], pontos: [v.o, v.d] } : null;
  const monitorado = !v.passou && v.status !== 'cancelado';
  return {
    volta: aba,
    html: `
      ${!v.passou ? `<p class="contagem">${quandoDetalhe(v)}</p>` : ''}
      ${cartaoTrecho(v, true)}
      ${g ? '<div class="globo-caixa globo-mini"><canvas id="globo" class="globo" aria-label="Mapa da rota"></canvas></div>' : ''}
      <section class="bloco campos">
        ${campo('Companhia', v.ciaNome)}
        ${campo('Origem', v.o ? `${v.o.nome !== v.o.cidade ? `${v.o.nome} · ` : ''}${v.o.cidade}, ${nomePais(v.o.pais)}` : v.origem)}
        ${campo('Destino', v.d ? `${v.d.nome !== v.d.cidade ? `${v.d.nome} · ` : ''}${v.d.cidade}, ${nomePais(v.d.pais)}` : v.destino)}
        ${campo('Distância', v.km ? `${num(v.km)} km` : '')}
        ${campo('Duração', v.dur ? duracao(v.dur, v.durAprox) : '')}
        ${campo('Aeronave', v.aeronave ? `${nomeAeronave(v.aeronave)}${nomeAeronave(v.aeronave) !== v.aeronave ? ` (${v.aeronave})` : ''}` : '')}
        ${campo('Matrícula', v.matricula)}
        ${campo('Assento', v.assento)}
        ${campo('Classe', v.classe)}
        ${campo('Reserva', v.reserva)}
        ${campo('Notas', v.notas)}
      </section>
      ${monitorado || v.api_checado ? `<section class="bloco">
        <h2>Acompanhamento</h2>
        <div class="campos">
          ${campo('Situação na API', situacaoApi(v))}
          ${campo('Partida prevista', v.api_partida)}
          ${campo('Chegada prevista', v.api_chegada)}
          ${campo('Terminal', v.api_terminal)}
          ${campo('Portão', v.api_portao)}
          ${campo('Última consulta', fmtData(v.api_checado))}
          ${monitorado ? campo('Próxima consulta automática', fmtData(v.api_proxima) || 'na próxima rodada') : ''}
        </div>
        ${monitorado && api.mode === 'live' ? `<button class="btn" data-action="verificar" data-id="${esc(v.id)}">${icon('refresh')} Consultar agora</button>` : ''}
      </section>` : ''}
      <div class="acoes">
        <a class="btn" href="#/editar/${encodeURIComponent(v.id)}">${icon('edit')} Editar</a>
        <button class="btn btn-perigo" data-action="excluir" data-id="${esc(v.id)}">${icon('trash')} Excluir</button>
      </div>
      <div id="confirmar" class="confirmar" hidden><p>Excluir ${esc(v.vooTxt)} de ${esc(dataCurta(v.data))}? Não dá para desfazer.</p><div class="acoes"><button class="btn" data-action="excluir-nao">Cancelar</button><button class="btn btn-perigo" data-action="excluir-sim" data-id="${esc(v.id)}" data-volta="${aba}">Excluir</button></div></div>`,
    depois(raiz) {
      const c = raiz.querySelector('#globo');
      if (c && g) globoAtivo = criarGlobo(c, g);
    },
  };
}

// ---------- Cadastro ----------

const CLASSES = ['', 'Econômica', 'Premium Economy', 'Executiva', 'Primeira'];
const STATUS_FORM = ['programado', 'realizado', 'alterado', 'atrasado', 'cancelado', 'desviado', 'verificar'];

export async function telaForm(id) {
  const d = await api.listar();
  const v = id ? d.voos.find((x) => String(x.id) === String(id)) : null;
  if (id && !v) return { html: '<p class="vazio-curto">Voo não encontrado.</p>' };
  const x = v || { status: 'programado' };
  const durTxt = x.duracao ? `${Math.floor(x.duracao / 60)}:${String(x.duracao % 60).padStart(2, '0')}` : '';
  const inp = (nome, rot, attrs = '', val = x[nome]) => `<label class="f"><span>${rot}</span><input id="f-${nome}" name="${nome}" value="${esc(val ?? '')}" ${attrs}></label>`;
  return {
    volta: v ? `#/voo/${encodeURIComponent(v.id)}` : '#/proximos',
    html: `
      <form id="form-voo" class="form" data-voo="${esc(x.voo || '')}" data-data="${esc(x.data || '')}" novalidate>
        <div class="f-linha">
          <label class="f"><span>Voo</span><input id="f-voo" name="voo" value="${esc(x.voo || '')}" placeholder="G3 1234" autocapitalize="characters" autocomplete="off" spellcheck="false" data-action="voo-num" required><span class="f-dica" id="d-voo">${esc(dicaVoo(x.voo))}</span></label>
          <label class="f"><span>Data</span><input id="f-data" name="data" type="date" value="${esc(x.data || '')}" required><span class="f-dica" id="d-data"></span></label>
        </div>
        ${api.mode === 'live' ? `<button type="button" class="btn btn-sec" data-action="buscar-voo">${icon('search')} Preencher pelo número do voo</button><p class="fine muted">Digite o voo e a data: o app busca origem, destino, horários e aeronave sozinho.</p>` : ''}
        <div class="f-linha">
          <label class="f f-aero"><span>De</span><input id="f-origem" name="origem" value="${esc(x.origem || '')}" placeholder="POA" autocapitalize="characters" autocomplete="off" maxlength="40" data-action="aero" required><span class="f-dica" id="d-origem"></span><span class="sugestoes" id="s-origem"></span></label>
          <label class="f f-aero"><span>Para</span><input id="f-destino" name="destino" value="${esc(x.destino || '')}" placeholder="GRU" autocapitalize="characters" autocomplete="off" maxlength="40" data-action="aero" required><span class="f-dica" id="d-destino"></span><span class="sugestoes" id="s-destino"></span></label>
        </div>
        <div class="f-linha f-3">
          ${inp('partida', 'Partida', 'type="time"')}
          ${inp('chegada', 'Chegada', 'type="time"')}
          <label class="f"><span>Dia chegada</span><select id="f-dias" name="dias">${[0, 1, 2].map((n) => `<option value="${n}" ${Number(x.dias || 0) === n ? 'selected' : ''}>${n ? `+${n}` : 'Mesmo'}</option>`).join('')}</select></label>
        </div>
        <div class="f-linha">
          ${inp('duracao', 'Duração (h:mm)', 'placeholder="1:35" inputmode="numeric"', durTxt)}
          <label class="f"><span>Situação</span><select id="f-status" name="status">${STATUS_FORM.map((s) => `<option value="${s}" ${String(x.status || 'programado') === s ? 'selected' : ''}>${esc(STATUS[s].txt)}</option>`).join('')}</select><span class="f-dica" id="d-status"></span></label>
        </div>
        <div class="f-linha">
          ${inp('aeronave', 'Aeronave (código)', 'placeholder="A320" autocapitalize="characters" maxlength="30"')}
          ${inp('matricula', 'Matrícula', 'placeholder="PR-XXX" autocapitalize="characters" maxlength="12"')}
        </div>
        <div class="f-linha f-3">
          ${inp('assento', 'Assento', 'placeholder="12A" maxlength="6"')}
          <label class="f"><span>Classe</span><select id="f-classe" name="classe">${CLASSES.map((c) => `<option value="${esc(c)}" ${String(x.classe || '') === c ? 'selected' : ''}>${esc(c || '—')}</option>`).join('')}</select></label>
          ${inp('reserva', 'Reserva', 'maxlength="10" autocapitalize="characters"')}
        </div>
        <label class="f"><span>Notas</span><textarea id="f-notas" name="notas" rows="2" maxlength="500">${esc(x.notas || '')}</textarea></label>
        <input type="hidden" name="id" value="${esc(x.id || '')}">
        <p id="form-erro" class="erro" role="alert" hidden></p>
        <button class="btn btn-pri" type="submit">${v ? 'Salvar alterações' : 'Adicionar voo'}</button>
      </form>`,
    depois(raiz) {
      ['origem', 'destino'].forEach((k) => dicaAero(raiz, k));
      raiz.querySelector('#form-voo').addEventListener('submit', (e) => { e.preventDefault(); salvarForm(raiz, x); });
    },
  };
}

const RUINS = ['cancelado', 'alterado', 'atrasado', 'desviado', 'verificar'];
let ultimaBusca = '';

/** Enquanto digita o voo: mostra a companhia ("GOL · G3 1234"). */
export function dicaNoVoo(raiz) {
  const i = raiz.querySelector('#f-voo'), d = raiz.querySelector('#d-voo');
  if (i && d) d.textContent = dicaVoo(i.value);
}

/**
 * Voo ou data mudaram (ao sair do campo): escreve o número no formato padrão, volta a situação para
 * Programado se era um voo cancelado ou alterado (reacomodação) e consulta a API sozinho.
 */
export async function aoMudarVoo(raiz) {
  const form = raiz.querySelector('#form-voo');
  if (!form) return;
  const iv = raiz.querySelector('#f-voo');
  const p = partesVoo(iv.value);
  if (p && iv.value !== p.texto) iv.value = p.texto;
  dicaNoVoo(raiz);
  const f = lerForm(raiz);
  const mudou = (form.dataset.voo || form.dataset.data) && (f.voo !== form.dataset.voo || f.data !== form.dataset.data);
  const st = raiz.querySelector('#f-status'), dst = raiz.querySelector('#d-status');
  if (mudou && st && RUINS.includes(st.value) && f.data >= new Date().toISOString().slice(0, 10)) {
    st.value = 'programado';
    if (dst) dst.textContent = 'Voltou para Programado: o voo mudou.';
  }
  if (api.mode !== 'live' || !p || !/^\d{4}-\d{2}-\d{2}$/.test(f.data)) return;
  const vazio = !f.origem && !f.destino;
  const chave = `${p.texto}|${f.data}`;
  if ((vazio || mudou) && chave !== ultimaBusca) {
    ultimaBusca = chave;
    await buscarVooNoForm(raiz);
  }
}

/** Voo que você já fez com o mesmo número: preenche rota e horários sem gastar API. */
export async function preencherDoHistorico(raiz) {
  const i = raiz.querySelector('#f-voo');
  const p = partesVoo(i && i.value);
  if (!p) return;
  const d = await api.listar();
  const igual = ordenarPorData(enriquecidos(d).filter((v) => v.vooTxt === p.texto && v.origem && v.destino), true)[0];
  if (!igual) return;
  let mudou = false;
  ['origem', 'destino', 'partida', 'chegada', 'aeronave'].forEach((k) => {
    const el = raiz.querySelector(`#f-${k}`);
    if (el && !el.value && igual[k]) { el.value = igual[k]; mudou = true; }
  });
  const dias = raiz.querySelector('#f-dias');
  if (mudou && dias && igual.dias) dias.value = String(igual.dias);
  if (mudou) {
    ['origem', 'destino'].forEach((k) => dicaAero(raiz, k));
    toast(`Preenchido com o ${p.texto} de ${dataCurta(igual.data)}. Confira o horário.`);
  }
}

export function dicaAero(raiz, campo) {
  const i = raiz.querySelector(`#f-${campo}`), dica = raiz.querySelector(`#d-${campo}`), sug = raiz.querySelector(`#s-${campo}`);
  if (!i) return;
  const a = aero(i.value);
  dica.textContent = a ? `${a.cidade} · ${a.nome}` : '';
  const lista = a ? [] : buscarAeroportos(i.value);
  sug.innerHTML = lista.map((x) => `<button type="button" class="sug" data-action="escolher-aero" data-campo="${campo}" data-iata="${esc(x.iata)}"><b>${esc(x.iata)}</b> ${esc(x.cidade)} <span class="muted">${esc(x.nome)}</span></button>`).join('');
}

function lerForm(raiz) {
  const f = Object.fromEntries(new FormData(raiz.querySelector('#form-voo')).entries());
  Object.keys(f).forEach((k) => { f[k] = String(f[k]).trim(); });
  return f;
}

async function salvarForm(raiz, original) {
  let f = lerForm(raiz);
  const erroEl = raiz.querySelector('#form-erro');
  const falha = (m) => { erroEl.textContent = m; erroEl.hidden = false; erroEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  const p = partesVoo(f.voo);
  if (!p) return falha('Número do voo inválido. Use o código da companhia e o número, como LA 9001.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.data)) return falha('Informe a data do voo.');
  // Só número e data: busca o resto na API antes de salvar.
  if ((!aero(f.origem) || !aero(f.destino)) && api.mode === 'live' && !f.origem && !f.destino) {
    const achou = await buscarVooNoForm(raiz);
    if (!achou) return falha('A API ainda não tem esse voo nessa data. Preencha origem e destino e salve; o monitor completa o resto perto do dia.');
    f = lerForm(raiz);
  }
  const o = aero(f.origem), dd = aero(f.destino);
  if (!o) return falha('Aeroporto de origem não encontrado. Use o código de 3 letras (ex.: POA).');
  if (!dd) return falha('Aeroporto de destino não encontrado. Use o código de 3 letras (ex.: GRU).');
  if (o.iata === dd.iata) return falha('Origem e destino iguais.');
  let duracaoMin = '';
  if (f.duracao) {
    const m = /^(\d{1,2})[:h ]?(\d{2})?m?$/.exec(f.duracao.replace(/\s/g, ''));
    if (!m) return falha('Duração no formato h:mm (ex.: 1:35).');
    duracaoMin = Number(m[1]) * 60 + Number(m[2] || 0);
  }
  const voo = {
    ...original,
    id: f.id || undefined, voo: p.texto, data: f.data, origem: o.iata, destino: dd.iata,
    partida: f.partida, chegada: f.chegada, dias: Number(f.dias || 0), duracao: duracaoMin,
    aeronave: f.aeronave.toUpperCase(), matricula: f.matricula.toUpperCase(), assento: f.assento.toUpperCase(),
    classe: f.classe, reserva: f.reserva.toUpperCase(), status: f.status, notas: f.notas, fonte: original.fonte || 'app',
  };
  // Horários em UTC (o servidor usa para decidir quando consultar a API).
  const dep = f.partida ? utcDe(f.data, f.partida, o.tz) : null;
  const arr = f.chegada ? utcDe(f.data, f.chegada, dd.tz, voo.dias) : null;
  voo.partida_utc = dep ? new Date(dep).toISOString() : '';
  voo.chegada_utc = arr ? new Date(arr).toISOString() : '';
  const btn = raiz.querySelector('button[type="submit"]');
  btn.disabled = true; btn.textContent = 'Salvando…';
  try {
    const salvo = await api.salvar(voo);
    toast(original.id ? 'Voo atualizado.' : 'Voo adicionado.');
    location.hash = `#/voo/${encodeURIComponent(salvo.id)}`;
  } catch (e) {
    btn.disabled = false; btn.textContent = original.id ? 'Salvar alterações' : 'Adicionar voo';
    falha(e.message || 'Não foi possível salvar.');
  }
}

/** Preenche o formulário com o que a API de voos devolveu. */
export async function buscarVooNoForm(raiz) {
  const f = lerForm(raiz);
  const p = partesVoo(f.voo);
  if (!p || !f.data) { toast('Informe o número do voo e a data.'); return false; }
  toast('Consultando…');
  try {
    const r = await api.consultar(p.texto, f.data);
    if (!r || !r.encontrado) {
      toast('Não achei esse voo na API. Preencha De e Para (e os horários, se souber); o app confere perto do dia.');
      const o = raiz.querySelector('#f-origem');
      if (o && !o.value) o.focus();
      return false;
    }
    const set = (k, val) => { const el = raiz.querySelector(`#f-${k}`); if (el && val !== undefined && val !== null && val !== '') el.value = val; };
    set('origem', r.origem); set('destino', r.destino); set('partida', r.partida); set('chegada', r.chegada);
    set('dias', String(r.dias || 0)); set('aeronave', r.aeronave); set('matricula', r.matricula);
    if (r.duracao) set('duracao', `${Math.floor(r.duracao / 60)}:${String(r.duracao % 60).padStart(2, '0')}`);
    ['origem', 'destino'].forEach((k) => dicaAero(raiz, k));
    const st = raiz.querySelector('#f-status');
    if (st && r.status === 'cancelado') st.value = 'cancelado';
    else if (st && RUINS.includes(st.value)) { st.value = 'programado'; const dst = raiz.querySelector('#d-status'); if (dst) dst.textContent = 'Voltou para Programado: a API mostra o voo confirmado.'; }
    if (r.status === 'cancelado') toast('Atenção: a API marca esse voo como cancelado.');
    else if (r.modelo) toast(`Rota e horário de costume desse voo (visto em ${dataCurta(r.modelo)}). Confira e salve; o app confirma no dia.`);
    else toast('Dados preenchidos. Confira e salve.');
    return true;
  } catch (e) { toast(e.message || 'Consulta falhou.'); return false; }
}

// ---------- Mais ----------

const pushSuportado = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function telaMais() {
  const d = await api.listar();
  const uso = d.uso || {};
  const pct = uso.limite ? Math.min(100, (uso.unidades / uso.limite) * 100) : 0;
  let pushHtml;
  if (api.mode !== 'live') pushHtml = '<p class="muted">Disponível quando o app estiver ligado à API.</p>';
  else if (!pushSuportado()) pushHtml = '<p class="muted">Neste aparelho, instale o app na tela de início (Safari › Compartilhar › Adicionar à Tela de Início) para receber avisos.</p>';
  else {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg && await reg.pushManager.getSubscription();
    pushHtml = sub
      ? `<p>Avisos ligados neste aparelho.</p><div class="acoes"><button class="btn" data-action="push-teste">Mandar um teste</button><button class="btn" data-action="push-desligar">Desligar</button></div>`
      : `<p class="muted">Receba no celular quando um voo for cancelado, mudar de horário, atrasar ou ganhar portão.</p><button class="btn btn-pri" data-action="push-ligar">${icon('bell')} Ligar avisos</button>`;
  }
  return {
    html: `
      <section class="bloco"><h2>Avisos no celular</h2>${pushHtml}<p class="fine muted">Os detalhes também chegam por e-mail.</p></section>
      <section class="bloco"><h2>API de voos este mês</h2>
        <div class="painel"><div class="barra"><span class="barra-nome">${num(uso.unidades || 0)} de ${num(uso.limite || 0)} ${esc(uso.rotulo || 'unidades')}</span><span class="barra-trilho"><span class="barra-cheia" data-w="${pct}"></span></span></div></div>
        <p class="fine muted">Plano grátis${uso.fornecedor && uso.fornecedor !== 'demo' ? ` (${esc(uso.fornecedor)})` : ''}, sem cartão. ${uso.fornecedor === 'aerodatabox' ? 'O app espaça as consultas: semanal quando falta muito, de hora em hora no dia do voo.' : 'A API acompanha o voo a partir da véspera, de hora em hora perto da partida. Cancelamentos com antecedência chegam pelos e-mails da companhia.'} O app para sozinho antes do limite.</p>
      </section>
      <section class="bloco"><h2>Sobre</h2><p class="muted">${esc(CONFIG.APP_NAME)} v${esc(CONFIG.VERSION)}${CONFIG.BUILD ? ` · ${esc(CONFIG.BUILD)}` : ''} · ${api.mode === 'demo' ? 'demonstração com voos fictícios' : 'dados na planilha privada do Google'}</p></section>
      <button class="btn" data-action="sair">${icon('out')} Sair</button>`,
    depois(raiz) { raiz.querySelectorAll('[data-w]').forEach((el) => { el.style.width = `${Math.max(2, Number(el.dataset.w))}%`; }); },
  };
}

export async function ligarPush() {
  const { chave } = await api.push('chave');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Permissão de notificação negada.');
  const reg = await navigator.serviceWorker.ready;
  const raw = atob(chave.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((chave.length + 3) % 4));
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
  await api.push('assinar', { endpoint: sub.endpoint });
}

export async function desligarPush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && await reg.pushManager.getSubscription();
  if (sub) { await api.push('cancelar', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
}
