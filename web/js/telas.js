// Telas: Próximos, Histórico, Passaporte, detalhe do voo, cadastro e Mais.
// Cada tela devolve { html, depois(raiz) }: o HTML é montado de uma vez e "depois" liga o que
// precisa de JavaScript (globo, larguras das barras, campos com sugestão).

import { direitos } from './direitos.js?v=1.23.0';
import { CONFIG } from './config.js?v=1.23.0';
import { api, conferidoEm, versaoPublicada } from './api.js?v=1.23.0';
import { esc, icon, dataCurta, mesesAte, diaSemana, duracao, num, toast } from './ui.js?v=1.23.0';
import { talvezNoAr,
  aero, buscarAeroportos, enriquecer, ordenarPorData, viagens, diasAte, estatisticas, paraGlobo, partesVoo,
  nomeAeronave, nomePais, STATUS, utcDe, dicaVoo, conexao, cidadeCasa, agruparViagens, marcarConexoes, ordenarTrechos,
  fusoTxt, difFuso, continente, offsetMin, pessoasDe, quemTxt, viajantes, CIAS,
} from './dados.js?v=1.23.0';
import { criarGlobo, juntarCeu } from './globo.js?v=1.23.0';
import { logoCia } from './logos.js?v=1.23.0';
import { abrirMapa, MODOS_MAPA } from './mapa.js?v=1.23.0';
import { pill, badge, horaEm, difTxt, cartaoTrecho, relogioAoVivo, aviaoDe } from './cartao.js?v=1.23.0';
import { estadias, ligarClima } from './clima.js?v=1.23.0';
import { moedaViagem, ligarCambio } from './cambio.js?v=1.23.0';
import { silhueta, statsAeronaves, paisMatricula } from './aeronaves.js?v=1.23.0';

/** As estatísticas agrupam pela companhia (nome); o logo precisa do código IATA. */
const logoNome = (nome, tam = 'peq') => logoCia(Object.keys(CIAS).find((c) => CIAS[c] === nome) || nome, tam);
/** Bandeira (emoji) a partir do código do país: BR → 🇧🇷. */
const bandeira = (cc) => (/^[A-Z]{2}$/.test(cc || '') ? String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '');

const blocosClima = (lista) => lista.map((_, i) => `<section class="clima" data-i="${i}" hidden></section>`).join('');

const BLOCO_CAMBIO = '<section class="clima" id="cambio" hidden></section>';
const buscarPosicao = (id) => api.posicao(id);

/** Aviões reais: pede um grupo de cada vez e mostra conforme chegam. Sem resposta, a tela fica como está. */
async function mostrarCeu(mostrar, aberta) {
  let tudo = null;
  for (let g = 0; g < 4 && aberta(); g++) {
    let r = null;
    try { r = await api.ceu(g); } catch { continue; }
    if (!r.avioes.length || !aberta()) continue;
    tudo = juntarCeu(tudo, r);
    mostrar(tudo);
  }
}

let globoAtivo = null;
let mapaAtivo = null;
let relogioTela = null;
export function limparTela() {
  if (relogioTela) { clearInterval(relogioTela); relogioTela = null; }
  if (globoAtivo) { globoAtivo.destruir(); globoAtivo = null; }
  if (mapaAtivo) { mapaAtivo.destruir(); mapaAtivo = null; }
}

// ---------- Mapa grande ----------
// O globo pequeno guarda aqui o que mostrava; a tela do mapa abre com as mesmas rotas e a mesma vista.
let contextoMapa = null;
const BOTAO_AMPLIAR = `<button class="globo-ampliar" type="button" aria-label="Abrir o mapa grande, com zoom nas cidades">${icon('expand', 'ico ico-sm')}<span>Mapa</span></button>`;

/** Liga o globo de uma tela: um toque (ou o botão Mapa) abre o mapa grande com o mesmo conteúdo. */
function ligarGlobo(raiz, g, { titulo = '', volta = location.hash || '#/passaporte', umVoo = false, foco = null } = {}) {
  const c = raiz.querySelector('#globo');
  if (!c || !g) return;
  const abrir = (visao) => {
    const alvo = foco || (umVoo ? g.pontos : null);
    contextoMapa = { ...g, titulo, volta, visao, enquadrar: Boolean(alvo) || !visao, foco: alvo ? alvo.map((p) => [p.lon, p.lat]) : null };
    location.hash = '#/mapa';
  };
  globoAtivo = criarGlobo(c, { ...g, foco, aoTocar: (visao) => abrir(umVoo || foco ? null : visao) });
  const b = raiz.querySelector('.globo-ampliar');
  if (b) b.addEventListener('click', () => abrir(null));
}

/** Botão "minha localização" do mapa. O aparelho pergunta antes; o ponto fica só na tela, não é guardado. */
function ligarLocalizacao(b, m, mostrar) {
  let buscando = false;
  b.addEventListener('click', () => {
    if (buscando) return;
    if (!navigator.geolocation) { mostrar('Este aparelho não informa a localização.'); return; }
    buscando = true; b.classList.add('is-buscando');
    const fim = () => { buscando = false; b.classList.remove('is-buscando'); };
    navigator.geolocation.getCurrentPosition((p) => {
      fim();
      m.localizar({ lat: p.coords.latitude, lon: p.coords.longitude }, (txt) => mostrar(txt, 10000));
    }, (e) => {
      fim();
      const ios = /iPhone|iPad/.test(navigator.userAgent);
      mostrar(e.code !== 1 ? 'Não deu para achar sua localização agora. Tente de novo.' : ios ? 'Localização bloqueada. Libere em Ajustes › Privacidade e Segurança › Serviços de Localização › Sites do Safari.' : 'Localização bloqueada. Libere nas permissões do navegador para este site.', 9000);
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 });
  });
}

export async function telaMapa() {
  let ctx = contextoMapa;
  if (!ctx) {
    // Aberto direto (link ou recarga): todas as rotas voadas.
    const d = await api.listar();
    const g = paraGlobo(enriquecidos(d).filter((v) => v.passou));
    ctx = { ...g, titulo: 'Todas as rotas', volta: '#/passaporte', enquadrar: true };
  }
  const modoSalvo = (() => { try { return localStorage.getItem('mv_mapa_modo') || 'satelite'; } catch { return 'satelite'; } })();
  return {
    volta: ctx.volta,
    html: `
      <div class="mapa-tela">
        <div id="mapa" class="mapa" role="region" aria-label="Mapa: ${esc(ctx.titulo || 'rotas')}"></div>
        <div class="mapa-topo">
          <a class="mapa-btn" href="${esc(ctx.volta || '#/passaporte')}" data-action="mapa-fechar" aria-label="Fechar o mapa">${icon('close')}</a>
          <div class="mapa-modos" role="radiogroup" aria-label="Tipo de mapa">${MODOS_MAPA.map(([m, rot]) => `<button type="button" class="mapa-modo ${m === modoSalvo ? 'is-on' : ''}" role="radio" aria-checked="${m === modoSalvo}" data-modo="${m}">${esc(rot)}</button>`).join('')}</div>
          <button class="mapa-btn" type="button" data-mapa="enquadrar" aria-label="Mostrar todas as rotas">${icon('focus')}</button>
        </div>
        <button class="mapa-btn mapa-local" type="button" data-mapa="local" aria-label="Ir para a minha localização">${icon('local')}</button>
        ${ctx.titulo ? `<p class="mapa-titulo">${esc(ctx.titulo)}</p>` : ''}
        <div class="mapa-carregando" role="status"><span class="spinner"></span><span>Carregando o mapa…</span></div>
        <p class="mapa-aviso" hidden></p>
      </div>`,
    async depois(raiz) {
      if (ctx.vivos) relogioTela = relogioAoVivo(raiz, ctx.vivos, { buscar: buscarPosicao });
      const caixa = raiz.querySelector('#mapa');
      const aviso = raiz.querySelector('.mapa-aviso');
      const carregandoEl = raiz.querySelector('.mapa-carregando');
      const mostrar = (msg, ms = 6000) => { aviso.textContent = msg; aviso.hidden = false; clearTimeout(mostrar.t); mostrar.t = setTimeout(() => { aviso.hidden = true; }, ms); };
      const marcar = (modo) => raiz.querySelectorAll('.mapa-modo').forEach((b) => { const on = b.dataset.modo === modo; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', String(on)); });
      try {
        const m = await abrirMapa(caixa, ctx, { aoErro: mostrar, aoMudarModo: marcar, buscarRegiao: (q) => api.ceuRegiao(q), buscarRota: (s) => api.rota(s) });
        if (!caixa.isConnected) { m.destruir(); return; }
        mapaAtivo = m;
        marcar(m.modo);
        if (ctx.ceu) mostrarCeu((r) => m.ceu(r), () => mapaAtivo === m);
        m.mapa.once('idle', () => carregandoEl.remove());
        setTimeout(() => carregandoEl.remove(), 8000);
        raiz.querySelectorAll('.mapa-modo').forEach((b) => b.addEventListener('click', () => m.trocarModo(b.dataset.modo)));
        raiz.querySelector('[data-mapa="enquadrar"]').addEventListener('click', () => m.enquadrar(true));
        ligarLocalizacao(raiz.querySelector('[data-mapa="local"]'), m, mostrar);
      } catch {
        carregandoEl.remove();
        aviso.textContent = navigator.onLine === false ? 'Sem internet: o mapa grande precisa de conexão na primeira vez.' : 'Não deu para abrir o mapa neste aparelho.';
        aviso.hidden = false;
      }
    },
  };
}

// Voos enriquecidos: calculados uma vez por versão dos dados e refeitos a cada minuto
// (o que "já passou" muda com o relógio).
let memo = { base: null, t: 0, voos: [] };
function enriquecidos(d) {
  const agora = Date.now();
  if (memo.base !== d.voos || agora - memo.t > 60e3) memo = { base: d.voos, t: agora, voos: d.voos.map((v) => enriquecer(v, agora)) };
  return memo.voos;
}

// ---------- Peças ----------

function chips(v) {
  return [v.dur ? duracao(v.dur, v.durAprox) : '', v.aeronave ? String(v.aeronave).toUpperCase() : '', v.matricula || '']
    .filter(Boolean).map((c) => `<span class="chip">${esc(c)}</span>`).join('');
}

/** Quem voou: ícone de uma ou duas pessoas e os nomes. */
const quemChip = (lista) => (lista && lista.length ? `<span class="quem">${icon(lista.length > 1 ? 'users' : 'user', 'ico ico-sm')}${esc(quemTxt(lista))}</span>` : '');
/** Pessoas de uma viagem inteira (todos os trechos válidos). */
const pessoasViagem = (vg) => { const s = []; vg.trechos.filter((t) => t.conta).forEach((t) => t.pessoas.forEach((p) => { if (!s.includes(p)) s.push(p); })); return s; };

const tagParte = (p) => (p ? `<span class="tag tag-${p === 'Ida' ? 'ida' : p === 'Volta' ? 'volta' : 'entre'}">${esc(p)}</span>` : '');

/** "12 a 26 jun 2027", "26 jun a 3 jul 2027", "28 dez 2026 a 3 jan 2027" */
function periodoTxt(ini, fim) {
  const [y1, m1, d1] = ini.split('-').map(Number), [y2, m2, d2] = fim.split('-').map(Number);
  const mes = (m) => MESES_CURTOS[m - 1];
  if (ini === fim) return `${d1} ${mes(m1)} ${y1}`;
  if (y1 === y2 && m1 === m2) return `${d1} a ${d2} ${mes(m2)} ${y2}`;
  if (y1 === y2) return `${d1} ${mes(m1)} a ${d2} ${mes(m2)} ${y2}`;
  return `${d1} ${mes(m1)} ${y1} a ${d2} ${mes(m2)} ${y2}`;
}

/** Linha da conexão: tempo, troca de aeroporto, internacional e risco com atraso. */
const stopoverTxt = (vg) => (vg.stopovers && vg.stopovers.length ? ` · stopover: ${vg.stopovers.join(', ')}` : '');

/** O que fazer com a mala nesta conexão (regra em malas.js). */
function malaHtml(m) {
  if (!m) return '';
  return `<span class="mala mala-${m.nivel}">${icon('bag', 'ico ico-sm')}<span>${esc(m.txt)}${m.onde ? ` ${esc(m.onde)}` : ''}</span></span>`;
}

function conexaoHtml(c, mala = null) {
  if (!c) return '';
  const avisos = [];
  if (c.perdida) avisos.push('com o atraso previsto, a conexão não fecha');
  else if (c.risco) avisos.push(`em risco: ${duracao(c.minPrev)} com o atraso`);
  else if (c.min < 0) avisos.push('horários se sobrepõem: confira');
  else if (c.curta) avisos.push(`curta (recomendado ${duracao(c.minimo)}${c.troca ? ' com troca de aeroporto' : c.intl ? ' em voo internacional' : ''})`);
  const cls = c.perdida || c.risco || c.min < 0 ? 'is-risco' : c.curta ? 'is-curta' : '';
  return `<div class="conexao ${cls}">${esc(duracao(Math.max(0, c.min)))} de conexão em ${esc(c.em)}${c.troca ? ` · troca de aeroporto ${esc(c.de)} → ${esc(c.em)}` : ''}${c.intl && !c.troca ? ' · internacional' : ''}${avisos.length ? `<b>${esc(avisos.join('; '))}</b>` : ''}${malaHtml(mala)}</div>`;
}

function linhaVoo(v, parte = '', semQuem = false) {
  const cidadeO = v.o ? v.o.cidade : v.origem, cidadeD = v.d ? v.d.cidade : v.destino;
  return `<a class="linha ${v.status === 'cancelado' ? 'is-cancelado' : ''}" href="#/voo/${encodeURIComponent(v.id)}">
    ${badge(v)}
    <span class="linha-meio">
      <span class="linha-topo"><b>${esc(v.vooTxt)}</b> ${esc(v.origem)} → ${esc(v.destino)}</span>
      <span class="linha-cidades">${esc(cidadeO)} → ${esc(cidadeD)}</span>
      <span class="chips">${tagParte(parte)}${semQuem ? '' : quemChip(v.pessoas)}${chips(v)}${v.status !== 'realizado' && v.status !== 'programado' ? pill(v.status) : ''}</span>
    </span>
    <span class="linha-data">${esc(dataCurta(v.data))}</span>
  </a>`;
}

function quando(v) {
  const n = diasAte(v.data);
  if (v.emVoo || v.voandoPrevisto) return 'no ar';
  if (v.desembarque) return 'pousou';
  if (v.depUtc) {
    const h = (v.depUtc - Date.now()) / 3600e3;
    if (h > 0 && h < 20) return `em ${h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${Math.round(h)} h`}`;
  }
  if (n === 0) return 'hoje';
  if (n === 1) return 'amanhã';
  return n > 0 ? `em ${num(n)} dias` : '';
}

/** Os meses, pequenos, ao lado do número grande de dias. */
function mesesHtml(data) {
  const t = mesesAte(data);
  return t ? ` <small>${esc(t).replace(' e ', '<br>e ')}</small>` : '';
}

function anos(voos) {
  return [...new Set(voos.map((v) => v.ano).filter(Boolean))].sort().reverse();
}

function seletorAno(lista, atual, rota, sufixo = '') {
  return `<nav class="anos scroll" aria-label="Filtrar por ano">${['todos', ...lista].map((a) => `<a class="ano ${a === atual ? 'is-on' : ''}" ${a === atual ? 'aria-current="page"' : ''} href="#/${rota}/${encodeURIComponent(a)}${sufixo}">${a === 'todos' ? 'Todos' : esc(a)}</a>`).join('')}</nav>`;
}

const ICONE_AVISO = { checkin: 'ticket', saida: 'clock', resumo: 'list', importado: 'mail', completado: 'mail', email: 'mail', conexao: 'alert', decolou: 'plane', pousou: 'plane', esteira: 'bag', preco: 'ticket', cambio: 'bell' };
const ORIGEM_AVISO = { email: 'e-mail', lembrete: 'lembrete', api: 'API de voos', vigia: 'vigia de horário', 'google flights': 'Google Flights', cambio: 'cotação' };

function avisosHtml(avisos) {
  if (!avisos || !avisos.length) return '';
  const fmt = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  return `<section class="bloco"><h2>Avisos recentes</h2><ul class="avisos">${avisos.slice(0, 6).map((a) => `
    <li class="aviso aviso-${esc(a.tipo)}">${icon(ICONE_AVISO[a.tipo] || (a.fonte === 'email' ? 'mail' : 'alert'))}<div><b>${esc(a.voo || ({ preco: 'Passagem', cambio: 'Câmbio' }[a.tipo] || 'Voo'))}</b> ${esc(a.mensagem)}<span class="muted">${esc(fmt(a.quando))} · ${esc(ORIGEM_AVISO[a.fonte] || 'API de voos')}</span></div></li>`).join('')}</ul></section>`;
}

// ---------- Próximos ----------

/** Fica em Próximos: o que ainda não passou e quem acabou de pousar (bagagem). */
const aberto = (t) => !t.passou || t.desembarque;

export async function telaProximos() {
  const d = await api.listar();
  const voos = enriquecidos(d);
  const casa = cidadeCasa(voos);
  const futuras = marcarConexoes(agruparViagens(voos, casa)).filter((vg) => vg.trechos.some(aberto));
  if (!futuras.length) {
    return { html: `<div class="vazio">${icon('plane', 'ico ico-xl')}<h1>Nenhum voo pela frente</h1><p class="muted">Cadastre o próximo voo e o app passa a acompanhar status, horário e portão.</p><a class="btn btn-pri" href="#/novo">${icon('plus')} Adicionar voo</a></div>${avisosHtml(d.avisos)}` };
  }
  const temCancelado = futuras.some((vg) => vg.trechos.some((t) => !t.passou && t.status === 'cancelado'));
  const viagemHtml = (vg, destaque) => {
    const trechos = vg.trechos.filter(aberto);
    const prim = trechos[0];
    const partes = [];
    trechos.forEach((t) => {
      const p = vg.parte[t.id];
      if (!partes.length || partes[partes.length - 1].nome !== p) partes.push({ nome: p, trechos: [] });
      partes[partes.length - 1].trechos.push(t);
    });
    const sub = `${periodoTxt(vg.inicio, vg.fim)}${vg.dias > 1 ? ` · ${vg.dias} dias` : ''}${stopoverTxt(vg)}`;
    const link = `#/lista/viagem/${encodeURIComponent(vg.id)}`;
    return `<section class="viagem ${destaque ? 'viagem-prox' : ''}">
      ${destaque
    ? `<p class="contagem"><b>${esc(quando(prim))}${mesesHtml(prim.data)}</b><a href="${link}">${esc(vg.titulo)} · ${esc(sub)} ›</a>${quemChip(pessoasViagem(vg))}</p>`
    : `<h3><a href="${link}">${esc(vg.titulo)}</a> <span class="muted">${esc(sub)} · ${esc(quando(prim))}</span>${quemChip(pessoasViagem(vg))}</h3>`}
      ${partes.map((pt) => {
        const ult = pt.trechos[pt.trechos.length - 1];
        const rota = `${pt.trechos[0].o ? pt.trechos[0].o.cidade : pt.trechos[0].origem} → ${ult.d ? ult.d.cidade : ult.destino}`;
        return `<h4 class="parte">${tagParte(pt.nome)}<span>${esc(diaSemana(pt.trechos[0].data))}, ${esc(dataCurta(pt.trechos[0].data))} · ${esc(rota)}</span></h4>
        ${pt.trechos.map((t, i) => {
          const ant = i ? pt.trechos.slice(0, i).reverse().find((x) => x.status !== 'cancelado') : null;
          return (ant && t.status !== 'cancelado' ? conexaoHtml(conexao(ant, t), ant.mala) : '') + cartaoTrecho(t, destaque && t === prim);
        }).join('')}`;
      }).join('')}
    </section>`;
  };
  const [prox, ...resto] = futuras;
  // Globo da tela inicial (como no Flighty): a próxima viagem em destaque, as outras tracejadas.
  const valido = (t) => aberto(t) && t.status !== 'cancelado' && t.o && t.d;
  const proxT = prox.trechos.filter(valido);
  const chave = (t) => [t.origem, t.destino].sort().join('-');
  const jaTem = new Set(proxT.map(chave));
  const outrosT = resto.flatMap((vg) => vg.trechos.filter(valido)).filter((t) => !jaTem.has(chave(t)) && jaTem.add(chave(t)));
  const pontosG = new Map();
  [...proxT, ...outrosT].forEach((t) => [t.o, t.d].forEach((a) => pontosG.set(a.iata, a)));
  const gHome = proxT.length ? {
    rotas: [...outrosT.map((t) => ({ a: t.o, b: t.d, n: 1, futura: true })), ...proxT.map((t) => ({ a: t.o, b: t.d, n: 1, futura: true, destaque: true }))],
    pontos: [...pontosG.values()],
    aviao: aviaoDe(proxT.find((t) => t.emVoo || t.voandoPrevisto) || proxT.find((t) => talvezNoAr(t))), vivos: proxT, ceu: true,
  } : null;
  const focoHome = gHome ? [...new Map(proxT.flatMap((t) => [t.o, t.d]).map((a) => [a.iata, a])).values()] : null;
  const estProx = estadias(prox), moedaProx = moedaViagem(prox);
  return {
    depois(raiz) {
      acertarLink(d, futuras);
      if (gHome) {
        ligarGlobo(raiz, gHome, { titulo: prox.titulo, foco: focoHome });
        const meu = globoAtivo;
        mostrarCeu((r) => meu.ceu(r), () => meu === globoAtivo);
      }
      ligarClima(raiz, estProx);
      ligarCambio(raiz, moedaProx, prox.fim);
      relogioTela = relogioAoVivo(raiz, futuras.flatMap((vg) => vg.trechos), { buscar: buscarPosicao });
    },
    html: `
      ${gHome ? `<div class="globo-caixa globo-home"><canvas id="globo" class="globo" aria-label="Globo com a próxima viagem: ${esc(prox.titulo)}. Toque para abrir o mapa grande"></canvas>${BOTAO_AMPLIAR}</div>` : ''}
      ${temCancelado ? `<div class="alerta">${icon('alert')}<div><b>Há trecho cancelado pela companhia.</b> Confira a reacomodação no app ou site da companhia e atualize o voo aqui.</div></div>` : ''}
      ${viagemHtml(prox, true)}
      ${blocosClima(estProx)}
      ${moedaProx ? BLOCO_CAMBIO : ''}
      ${resto.length ? `<section class="bloco"><h2>Depois</h2>${resto.map((vg) => viagemHtml(vg, false)).join('')}</section>` : ''}
      ${avisosHtml(d.avisos)}`,
  };
}

// ---------- Histórico ----------

export async function telaHistorico(ano = 'todos', busca = '') {
  const d = await api.listar();
  const todos = enriquecidos(d);
  // Histórico é só o que já aconteceu; o que vem pela frente fica em Próximos.
  const voos = todos.filter((v) => v.passou);
  if (!voos.length) {
    return { html: `<div class="vazio">${icon('list', 'ico ico-xl')}<h1>Nenhum voo no histórico</h1><p class="muted">Os voos aparecem aqui depois que acontecem. Para registrar um voo antigo, toque em +.</p></div>` };
  }
  const q = busca.trim().toLowerCase();
  const casa = cidadeCasa(todos);
  const viagensTodas = agruparViagens(todos, casa);
  const ok = (v) => v.passou && (ano === 'todos' || v.ano === ano)
    && (!q || [v.vooTxt, v.origem, v.destino, v.o && v.o.cidade, v.d && v.d.cidade, v.ciaNome, v.matricula, v.aeronave, v.notas, v.quem].join(' ').toLowerCase().includes(q));
  // Viagens mais recentes primeiro; dentro da viagem, na ordem em que voou.
  const grupos = viagensTodas.map((vg) => ({ vg, trechos: vg.trechos.filter(ok) })).filter((g) => g.trechos.length).reverse();
  const porAno = new Map();
  grupos.forEach((g) => { const a = g.trechos[0].ano; if (!porAno.has(a)) porAno.set(a, []); porAno.get(a).push(g); });
  const n = (gs) => gs.reduce((s, g) => s + g.trechos.filter((v) => v.conta).length, 0);
  return {
    html: `
      ${seletorAno(anos(voos), ano, 'historico')}
      <label class="busca">${icon('search')}<input id="busca" type="search" placeholder="Voo, cidade, companhia, pessoa" value="${esc(busca)}" data-action="buscar" autocomplete="off"></label>
      ${grupos.length ? [...porAno.entries()].map(([a, gs]) => `
        <section class="grupo-ano"><h2><span>${esc(a)}</span><span class="muted">${((k) => `${k} voo${k === 1 ? '' : 's'}`)(n(gs))}</span></h2>
        ${gs.map(({ vg, trechos }) => `<div class="viagem-hist">
          <a class="viagem-cab" href="#/lista/viagem/${encodeURIComponent(vg.id)}"><b>${esc(vg.titulo)}</b><span class="muted">${esc(periodoTxt(vg.inicio, vg.fim))}${esc(stopoverTxt(vg))}</span>${quemChip(pessoasViagem(vg))}${icon('chevron', 'ico ico-sm')}</a>
          ${trechos.map((v) => linhaVoo(v, vg.parte[v.id], true)).join('')}
        </div>`).join('')}</section>`).join('') : `<p class="vazio-curto muted">Nenhum voo encontrado.</p>`}`,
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

export async function telaPassaporte(ano = 'todos', pessoa = '') {
  const d = await api.listar();
  const nomes = viajantes(d.voos);
  const todos = enriquecidos(d).filter((v) => v.passou && (!pessoa || v.pessoas.includes(pessoa)));
  const voos = todos.filter((v) => ano === 'todos' || v.ano === ano);
  const sufixo = pessoa ? `/${encodeURIComponent(pessoa)}` : '';
  const e = estatisticas(voos);
  const g = paraGlobo(voos);
  const plural = (n, s, p = `${s}s`) => `${num(n)} ${n === 1 ? s : p}`;
  // Tudo leva à lista dos voos daquele item (respeitando o ano escolhido).
  const href = (tipo, k) => `#/lista/${tipo}/${encodeURIComponent(k)}/${encodeURIComponent(ano)}${sufixo}`;
  const barras = (titulo, lista, fmt = (k) => k, valor = (n) => num(n), nota = '', max = 6, tipo = '', id = '', link = null) => (lista.length ? `<section class="bloco" ${id ? `id="${id}"` : ''}><h2>${esc(titulo)}</h2><div class="barras">${lista.slice(0, max).map(([k, n]) => `
    <a class="barra" href="${link ? link(k) : href(tipo, k)}"><span class="barra-nome">${tipo === 'cia' ? logoNome(k) : tipo === 'pais' ? `<span class="bandeira" aria-hidden="true">${bandeira(k)}</span>` : ''}${esc(fmt(k))}</span><span class="barra-trilho"><span class="barra-cheia" data-w="${(n / lista[0][1]) * 100}"></span></span><span class="barra-n">${esc(valor(n, k))}</span></a>`).join('')}</div>${lista.length > max ? `<a class="mais-itens" href="#/lista/todos/-/${encodeURIComponent(ano)}${sufixo}">${esc(`e mais ${lista.length - max}`)}</a>` : ''}${nota ? `<p class="nota muted">${esc(nota)}</p>` : ''}</section>` : '');
  const colunas = (rotulos, valores, tipo, chaves) => {
    const max = Math.max(1, ...valores);
    return `<div class="colunas">${valores.map((n, i) => `<a class="coluna" href="${href(tipo, chaves ? chaves[i] : i)}" aria-label="${esc(rotulos[i])}: ${n} voo${n === 1 ? '' : 's'}"><span class="coluna-n">${n || ''}</span><span class="coluna-barra" data-h="${(n / max) * 100}"></span><span class="coluna-rot">${esc(rotulos[i])}</span></a>`).join('')}</div>`;
  };
  const recorde = (rot, v, extra) => (v ? `<a class="recorde" href="#/voo/${encodeURIComponent(v.id)}"><span class="muted">${esc(rot)}</span><b>${esc(v.origem)} → ${esc(v.destino)}</b><span>${esc(extra(v))}</span></a>` : '');
  const kmDe = (v) => `${num(v.km)} km · ${v.vooTxt} · ${dataCurta(v.data)}`;
  const tempoDe = (v) => `${duracao(v.dur)} · ${v.vooTxt} · ${dataCurta(v.data)}`;
  const temPeriodo = Object.values(e.periodo).some(Boolean);
  const temAssento = Object.values(e.assentos).reduce((a, b) => a + b, 0) >= 5;
  const mini = (rot, val, sub = '', link = '') => `<${link ? `a href="${link}"` : 'div'} class="mini"><span class="muted">${esc(rot)}</span><b>${esc(val)}</b>${sub ? `<span class="muted">${esc(sub)}</span>` : ''}</${link ? 'a' : 'div'}>`;
  const rolar = (alvo) => `data-action="rolar" data-alvo="${alvo}" role="button" tabindex="0"`;

  return {
    html: `
      ${seletorAno(anos(todos), ano, 'passaporte', sufixo)}
      ${anos(todos).length ? `<a class="retro-atalho" href="#/retro/${encodeURIComponent(ano === 'todos' ? anos(todos)[0] : ano)}${sufixo}">${icon('spark')}<span><b>Retrospectiva ${esc(ano === 'todos' ? anos(todos)[0] : ano)}</b><span class="muted">O seu ano em voos, para guardar e compartilhar</span></span>${icon('chevron', 'ico ico-sm')}</a>` : ''}
      ${nomes.length > 1 ? `<nav class="pessoas" aria-label="De quem">${['', ...nomes].map((n) => `<a class="pessoa ${n === pessoa ? 'is-on' : ''}" ${n === pessoa ? 'aria-current="page"' : ''} href="#/passaporte/${encodeURIComponent(ano)}${n ? `/${encodeURIComponent(n)}` : ''}">${n ? `${icon('user', 'ico ico-sm')}${esc(n)}` : `${icon('users', 'ico ico-sm')}Todos`}</a>`).join('')}</nav>` : ''}
      <div class="globo-caixa"><canvas id="globo" class="globo" aria-label="Globo com ${g.rotas.length} rotas voadas. Toque para abrir o mapa grande"></canvas>${BOTAO_AMPLIAR}<p class="globo-dica muted">Arraste para o lado para girar · toque ou pinça abre o mapa</p></div>
      <div class="numeros">
        <a class="numero numero-destaque" href="#/lista/todos/-/${encodeURIComponent(ano)}${sufixo}"><b>${num(e.voos)}</b><span>voos · ${num(e.domesticos)} nacionais, ${num(e.internacionais)} internacionais, ${num(e.longos)} longos</span></a>
        <a class="numero" ${rolar('sec-distancia')}><b>${num(e.km)}</b><span>km · ${num(e.voltas, 1)} volta${e.voltas >= 1.95 ? 's' : ''} na Terra</span></a>
        <a class="numero" ${rolar('sec-tempo')}><b>${e.aprox ? '~' : ''}${esc(diasHoras(e.horas * 60))}</b><span>no ar · ${e.aprox ? '~' : ''}${num(e.horas)} h</span></a>
        <a class="numero" ${rolar('sec-aeroportos')}><b>${num(e.aeroportos.length)}</b><span>aeroportos · ${plural(e.cidades, 'cidade')}</span></a>
        <a class="numero" ${rolar('sec-paises')}><b>${num(e.paises.length)}</b><span>${esc(e.paises.map(nomePais).join(', ') || 'países')}</span></a>
        <a class="numero" ${rolar('sec-cias')}><b>${num(e.cias.length)}</b><span>companhias</span></a>
      </div>
      ${!e.voos ? '<p class="vazio-curto muted">Nenhum voo realizado neste período.</p>' : `

      <section class="bloco" id="sec-distancia"><h2>Distância</h2>
        <div class="minis">${mini('Média por voo', `${num(e.mediaKm)} km`)}${mini('Até a Lua', `${num(e.lua, 2)}×`, '384 mil km')}${mini('Por ano', `${num(e.kmAno)} km`, `média de ${plural(e.anosAtivos, 'ano')} voando`)}</div>
        <div class="recordes">${recorde('Mais longo', e.maisLongo, kmDe)}${e.maisCurto !== e.maisLongo ? recorde('Mais curto', e.maisCurto, kmDe) : ''}</div>
      </section>

      <section class="bloco" id="sec-tempo"><h2>Tempo no ar</h2>
        <div class="minis">${mini('Total', `${e.aprox ? '~' : ''}${diasHoras(e.horas * 60)}`, `${num(e.dias, 1)} dias`)}${mini('Média por voo', duracao(e.mediaMin, e.aprox))}${mini('Semanas', num(e.dias / 7, 1))}</div>
        <div class="recordes">${recorde('Mais demorado', e.maisLongoTempo, tempoDe)}${e.maisCurtoTempo !== e.maisLongoTempo ? recorde('Mais rápido', e.maisCurtoTempo, tempoDe) : ''}</div>
      </section>

      <section class="bloco"><h2>Quando você voa</h2>
        <div class="painel"><h3>Por mês</h3>${colunas(MESES_CURTOS, e.porMes, 'mes', MESES_CURTOS.map((_, i) => i + 1))}</div>
        <div class="painel"><h3>Por dia da semana</h3>${colunas(SEMANA_CURTA, e.porSemana, 'semana')}</div>
        ${temPeriodo ? `<div class="painel"><h3>Horário de partida (voos com horário)</h3>${colunas(['madrugada', 'manhã', 'tarde', 'noite'], [e.periodo.madrugada, e.periodo.manha, e.periodo.tarde, e.periodo.noite], 'periodo', ['madrugada', 'manha', 'tarde', 'noite'])}</div>` : ''}
      </section>

      ${barras('Aeroportos mais visitados', e.aeroportos, (k) => { const a = aero(k); return a ? `${k} · ${a.cidade}` : k; }, (n) => num(n), 'Conexão de menos de 8 h conta como uma visita só.', 6, 'aeroporto', 'sec-aeroportos')}
      ${barras('Companhias', e.cias, (k) => k, (n, k) => { const km = (e.ciasKm.find(([c]) => c === k) || [0, 0])[1]; return `${num(n)} · ${num(km / 1000, 0)} mil km`; }, '', 6, 'cia', 'sec-cias')}
      ${barras('Rotas', e.rotas, (k) => k, (n) => num(n), '', 6, 'rota')}
      ${barras('Países (voos de chegada)', e.paisesVoos, nomePais, (n) => num(n), '', 6, 'pais', 'sec-paises')}
      <section class="bloco"><h2>Continentes</h2>${e.paises.length ? `<p class="bandeiras grande" aria-label="Países: ${esc(e.paises.map(nomePais).join(', '))}">${e.paises.map(bandeira).join(' ')}</p>` : ''}<div class="etiquetas">${e.continentes.map(([c, q]) => `<a class="etiqueta" href="${href('continente', c)}">${esc(c)} · ${plural(q, 'país', 'países')}</a>`).join('')}</div></section>
      ${e.aeronaves.length ? `<a class="avioes-atalho" href="#/aeronaves/${encodeURIComponent(ano)}${sufixo}"><span><b>Seus aviões</b><span class="muted">${plural(e.aeronaves.length, 'modelo')} · mais voado: ${esc(e.aeronaves[0][0])}</span></span>${silhueta(maisVoadoCod(voos), { classe: 'mini', cheio: true })}${icon('chevron', 'ico ico-sm')}</a>` : ''}
      ${barras('Aeronaves', e.aeronaves, (k) => k, (n) => num(n), '', 6, 'aeronave')}

      ${e.pontual.n ? `<section class="bloco" id="sec-pontualidade"><h2>Pontualidade</h2>
        <div class="minis"><div class="mini"><span class="muted">No horário</span><b>${Math.round((e.pontual.noHorario / e.pontual.n) * 100)}%</b><span class="muted">${num(e.pontual.noHorario)} de ${plural(e.pontual.n, 'voo')}</span></div>
          <div class="mini"><span class="muted">Atraso médio</span><b>${esc(e.pontual.media ? duracao(e.pontual.media) : '0 min')}</b><span class="muted">na chegada</span></div>
          ${e.pontual.pior && e.pontual.pior.atrasoChegada > 15 ? `<a class="mini" href="#/voo/${encodeURIComponent(e.pontual.pior.id)}"><span class="muted">Maior atraso</span><b>${esc(duracao(e.pontual.pior.atrasoChegada))}</b><span class="muted">${esc(e.pontual.pior.vooTxt)}</span></a>` : ''}</div>
        ${e.pontual.porCia.length > 1 ? `<div class="barras">${e.pontual.porCia.map(([c, x]) => `<a class="barra" href="${href('cia', c)}"><span class="barra-nome">${logoNome(c)}${esc(c)}</span><span class="barra-trilho"><span class="barra-cheia" data-w="${(x.noHorario / x.n) * 100}"></span></span><span class="barra-valor">${Math.round((x.noHorario / x.n) * 100)}%</span></a>`).join('')}</div>` : ''}
        <p class="fine muted">Chegada até 15 min depois do horário conta como no horário. Só voos com pouso real registrado pela API (a partir da versão 0.9).</p>
      </section>` : ''}
      <section class="bloco"><h2>Só no Meus Voos</h2>
        <div class="minis">
          ${e.primeiro ? mini('Voando desde', dataCurta(e.primeiro.data), `${e.primeiro.origem} → ${e.primeiro.destino}`, `#/voo/${encodeURIComponent(e.primeiro.id)}`) : ''}
          ${mini('Viagens', num(e.viagens), `saindo de ${e.casa}`, '#/historico')}
          ${e.recordeMes ? mini('Mês com mais voos', `${MESES_CURTOS[Number(e.recordeMes[0].slice(5, 7)) - 1]} ${e.recordeMes[0].slice(0, 4)}`, plural(e.recordeMes[1], 'voo'), href('mesano', e.recordeMes[0])) : ''}
          ${mini('CO₂ estimado', `${num(e.co2, 1)} t`, '0,115 kg por km')}
        </div>
        ${e.ufs.length ? `<div class="painel"><h3>Estados do Brasil (${e.ufs.length} de 27)</h3><div class="etiquetas">${e.ufs.map((u) => `<a class="etiqueta" href="${href('uf', u)}">${esc(u)}</a>`).join('')}</div></div>` : ''}
        ${e.mesmaAeronave.length ? `<div class="painel"><h3>Mesmo avião mais de uma vez</h3><div class="etiquetas">${e.mesmaAeronave.slice(0, 12).map(([m, q]) => `<a class="etiqueta" href="${href('matricula', m)}">${esc(m)} · ${q}×</a>`).join('')}</div></div>` : ''}
        ${temAssento ? `<div class="painel"><h3>Assento</h3>${colunas(['janela', 'meio', 'corredor'], [e.assentos.janela, e.assentos.meio, e.assentos.corredor], 'assento', ['janela', 'meio', 'corredor'])}</div>` : ''}
      </section>

      ${ano === 'todos' ? barras('Voos por ano', [...e.porAno].reverse(), (k) => k, (n) => num(n), '', 30, '', '', (k) => `#/passaporte/${encodeURIComponent(k)}${sufixo}`) : ''}
      ${e.aprox ? '<p class="nota muted">~ Alguns voos sem horário ou duração: tempo estimado pela distância.</p>' : ''}`}`,
    depois(raiz) {
      raiz.querySelectorAll('[data-w]').forEach((el) => { el.style.width = `${Math.max(2, Number(el.dataset.w))}%`; });
      raiz.querySelectorAll('[data-h]').forEach((el) => { el.style.height = `${Math.max(Number(el.dataset.h) ? 4 : 0, Number(el.dataset.h))}%`; });
      ligarGlobo(raiz, g, { titulo: `Rotas${ano === 'todos' ? '' : ` de ${ano}`}${pessoa ? ` · ${pessoa}` : ''}` });
    },
  };
}

// ---------- Detalhe ----------

/** "em 188 dias" / "amanhã" / "hoje" / "em voo" para o topo do detalhe. */
function quandoDetalhe(v) {
  const dias = diasAte(v.data);
  const agora = Date.now();
  if (v.status === 'cancelado' && dias <= 0) return `<b>hoje</b>${esc(v.partida ? `sairia às ${v.partida}` : '')}`;
  if (v.espera >= 15 && !v.realDep && dias <= 0 && v.depUtc + v.espera * 60000 > agora) return `<b>atrasado</b>nova partida às ${esc(v.api_partida)}`;
  if (v.depUtc && v.depUtc <= agora) return '<b>em voo</b>chegada prevista ' + esc(v.api_chegada || v.chegada || '');
  if (dias <= 0) return `<b>hoje</b>${esc(v.partida ? `partida às ${v.partida}` : '')}`;
  if (dias === 1) return `<b>amanhã</b>${esc(v.partida ? `partida às ${v.partida}` : '')}`;
  return `<b>em ${num(dias)} dias${mesesHtml(v.data)}</b>${esc(`${diaSemana(v.data)}, ${dataCurta(v.data)}`)}`;
}

/** O que a API disse, em português e sem susto quando o voo ainda está longe. */
function situacaoApi(v) {
  const s = v.api_status || '';
  if (!s) return v.api_checado ? '' : 'Ainda não consultado';
  if (/não encontrado/i.test(s) && diasAte(v.data) > 3) return 'Ainda não aparece na API (normal com essa antecedência; o app tenta de novo)';
  const mapa = { Expected: 'Previsto', Scheduled: 'Programado', Unknown: 'Sem informação ainda', Canceled: 'Cancelado', Cancelled: 'Cancelado', Delayed: 'Atrasado', Departed: 'Decolou', EnRoute: 'Em voo', Arrived: 'Chegou', Diverted: 'Desviado', Boarding: 'Embarque', CheckIn: 'Check-in aberto', GateClosed: 'Portão fechado', Approaching: 'Aproximando' };
  return mapa[s] || s;
}

/** O que pedir à companhia: só aparece com o voo cancelado ou bem atrasado (regras em direitos.js). */
function direitosHtml(v) {
  const r = direitos(v);
  if (!r) return '';
  return `<section class="bloco"><h2>${v.status === 'cancelado' ? 'Se a companhia cancelou, peça' : 'Voo atrasado: o que pedir'}</h2>
    <div class="painel"><ul class="direitos">${r.itens.map((i) => `<li class="${i.vale ? 'vale' : ''}">${icon(i.vale ? 'check' : 'clock', 'ico ico-sm')}<span>${esc(i.txt)}${i.vale ? ' <b>Já vale.</b>' : ''}</span></li>`).join('')}</ul>
    <p class="fine muted">${esc(r.dica)} Fonte: <a href="${esc(r.fonte[1])}" target="_blank" rel="noopener noreferrer">${esc(r.fonte[0])}</a>. Resumo informativo.${r.reclamar ? ' Não resolveu no balcão? <a href="https://www.consumidor.gov.br" target="_blank" rel="noopener noreferrer">consumidor.gov.br</a>.' : ''}</p></div></section>`;
}

/** Posição, velocidade e altitude do avião (só no ar). */
function posicaoHtml(v) {
  const pos = v.pos;
  if (!pos) return '';
  const h = pos.quandoReal ? new Date(pos.quandoReal).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  const viva = pos.fonte === 'adsb' && Date.now() - Date.parse(pos.quandoReal) < 5 * 60000;
  return `<div class="minis">
        <div class="mini"><span class="muted">Posição</span><b>${viva ? 'Ao vivo' : pos.estimada ? 'Estimada' : 'Da API'}</b><span class="muted">${esc(h ? `${pos.fonte === 'adsb' ? 'sinal' : 'API'} às ${h}` : pos.base === 'horario' ? 'pelo horário (API sem resposta)' : 'desde a decolagem')}</span></div>
        <div class="mini"><span class="muted">Velocidade</span><b>${num(pos.vel)} km/h</b>${pos.media ? '<span class="muted">média do voo</span>' : ''}</div>
        ${pos.alt ? `<div class="mini"><span class="muted">Altitude</span><b>${num(pos.alt)} m</b>${viva ? '' : '<span class="muted">última recebida</span>'}</div>` : ''}
      </div>
      <p class="fine muted">${viva ? 'Sinal do próprio avião, captado por antenas de voluntários (<a class="fonte" href="https://adsb.fi/" target="_blank" rel="noopener">adsb.fi</a>). Atualiza a cada minuto.' : 'Sem sinal do avião agora (normal sobre o oceano), ele anda pela rota no ritmo do pouso previsto. Quando o sinal volta, o cálculo recomeça dali.'}</p>`;
}

/** Voo entrou ou saiu da viagem (reacomodação): o link que a família já tem passa a mostrar os voos certos. Uma tentativa por mudança. */
const linksAcertados = new Set();
function acertarLink(d, viagens) {
  if (api.mode !== 'live') return;
  for (const l of d.acomp || []) {
    const vg = viagens.find((x) => x.trechos.some((t) => l.ids.includes(t.id)));
    if (!vg) continue;
    const ids = vg.trechos.filter((t) => t.conta).map((t) => t.id), chave = `${l.token}:${ids.join()}`;
    if (!ids.length || (ids.length === l.ids.length && ids.every((x) => l.ids.includes(x))) || linksAcertados.has(chave)) continue;
    linksAcertados.add(chave);
    api.acompLink(ids, vg.titulo).catch(() => { /* tenta de novo na próxima abertura */ });
  }
}

/** Link para a família acompanhar: na viagem e no voo, enquanto a viagem não terminou. */
function familiaHtml(d, voos, titulo) {
  if (api.mode !== 'live' || !voos.some((v) => v.conta && (!v.passou || (v.arrUtc && Date.now() - v.arrUtc < 2 * 864e5)))) return '';
  const ids = voos.filter((v) => v.conta).map((v) => v.id);
  const ativo = (d.acomp || []).find((l) => l.ids.some((x) => ids.includes(x)));
  const ate = ativo ? new Date(ativo.ate).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) : '';
  return ativo
    ? `<section class="acomp is-on">${icon('users')}<div><b>A família pode acompanhar</b><span class="muted">Link ativo até ${esc(ate)}: mostra voos, horários, portão e o avião no mapa, sem nomes nem localizador.</span>
        <div class="acoes"><button class="btn btn-peq" data-action="acomp-copiar" data-token="${esc(ativo.token)}">${icon('share')} Enviar link</button><button class="btn btn-peq" data-action="acomp-desligar" data-token="${esc(ativo.token)}">Desativar</button></div></div></section>`
    : `<section class="acomp">${icon('users')}<div><b>Família acompanhando</b><span class="muted">Um link para alguém ver os voos desta viagem ao vivo, sem login: horários, atrasos, portão, pouso e o avião no mapa. Sem nomes nem localizador. Atraso ou mudança de data não derruba o link; ele vence sozinho 2 dias depois do último pouso.</span>
        <div class="acoes"><button class="btn btn-peq btn-pri" data-action="acomp-criar" data-ids="${esc(ids.join(','))}" data-titulo="${esc(titulo)}">${icon('share')} Criar link</button></div></div></section>`;
}

export async function telaVoo(id) {
  const d = await api.listar();
  const cru = d.voos.find((v) => String(v.id) === String(id));
  if (!cru) return { html: `<p class="vazio-curto">Voo não encontrado. <a class="voltar" href="#/historico">Ir para o histórico</a></p>` };
  const v = enriquecidos(d).find((x) => x.id === cru.id) || enriquecer(cru);
  const aba = !aberto(v) ? '#/historico' : '#/proximos';
  const fmtData = (iso) => { if (!iso) return ''; const x = new Date(iso); return Number.isNaN(+x) ? esc(iso) : x.toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  const campo = (rot, val, link = '') => (val ? (link
    ? `<a class="campo campo-link" href="${link}"><span class="muted">${esc(rot)}</span><span>${esc(val)}</span>${icon('chevron', 'ico ico-sm')}</a>`
    : `<div class="campo"><span class="muted">${esc(rot)}</span><span>${esc(val)}</span></div>`) : '');
  const lista = (tipo, k) => `#/lista/${tipo}/${encodeURIComponent(k)}/todos`;
  const vg = marcarConexoes(agruparViagens(enriquecidos(d))).find((x) => x.trechos.some((t) => t.id === cru.id));
  const parte = vg ? vg.parte[cru.id] : '';
  const fuso = (a, min) => (a && min !== null ? `${a.cidade}: ${fusoTxt(min)}` : '');
  const g = v.o && v.d ? { rotas: [{ a: v.o, b: v.d, n: 1, futura: !v.passou, destaque: !v.passou }], pontos: [v.o, v.d], aviao: aviaoDe(v), vivos: [v] } : null;
  const monitorado = !v.passou && v.status !== 'cancelado';
  const pos = v.pos;
  return {
    volta: aba,
    html: `
      ${!v.passou ? `<p class="contagem">${quandoDetalhe(v)}</p>` : ''}
      ${vg ? `<a class="tag-viagem" href="#/lista/viagem/${encodeURIComponent(vg.id)}">${tagParte(parte)}<span>${esc(vg.titulo)} · ${esc(periodoTxt(vg.inicio, vg.fim))}</span>${icon('chevron', 'ico ico-sm')}</a>` : ''}
      ${cartaoTrecho(v, true)}
      ${direitosHtml(v)}
      ${g ? `<div class="globo-caixa globo-mini"><canvas id="globo" class="globo" aria-label="${pos ? 'Mapa com o avião agora' : 'Mapa da rota'}. Toque para abrir o mapa grande"></canvas>${BOTAO_AMPLIAR}</div>` : ''}
      <div id="posicao">${posicaoHtml(v)}</div>
      ${aberto(v) && v.mala ? `<section class="bloco"><h2>Mala na conexão</h2><div class="painel">${malaHtml(v.mala)}<p class="fine muted">Regra do país conferida em dez/2026 (guia da LATAM e órgãos oficiais). A etiqueta da mala e o balcão do check-in mandam.</p></div></section>` : ''}
      ${vg ? familiaHtml(d, vg.trechos, vg.titulo) : ''}
      <section class="bloco campos">
        ${campo('Quem', quemTxt(v.pessoas), v.pessoas.length === 1 ? lista('quem', v.pessoas[0]) : '')}
        ${campo('Companhia', v.ciaNome, v.ciaNome ? lista('cia', v.ciaNome) : '')}
        ${campo('Origem', v.o ? `${v.o.nome !== v.o.cidade ? `${v.o.nome} · ` : ''}${v.o.cidade}, ${nomePais(v.o.pais)}` : v.origem, lista('aeroporto', v.origem))}
        ${campo('Destino', v.d ? `${v.d.nome !== v.d.cidade ? `${v.d.nome} · ` : ''}${v.d.cidade}, ${nomePais(v.d.pais)}` : v.destino, lista('aeroporto', v.destino))}
        ${campo('Fuso horário', v.o && v.d ? (v.fusoDif ? `${fuso(v.o, v.fusoO)} · ${fuso(v.d, v.fusoD)} (${difFuso(v.fusoDif)})` : `${fusoTxt(v.fusoO)} nas duas pontas`) : '')}
        ${campo('Distância', v.km ? `${num(v.km)} km` : '')}
        ${campo('Duração', v.dur ? duracao(v.dur, v.durAprox) : '')}
        ${campo('Aeronave', v.aeronave ? `${nomeAeronave(v.aeronave)}${nomeAeronave(v.aeronave) !== v.aeronave ? ` (${v.aeronave})` : ''}` : '', v.aeronave ? lista('aeronave', nomeAeronave(v.aeronave)) : '')}
        ${campo('Matrícula', v.matricula, v.matricula ? lista('matricula', v.matricula) : '')}
        ${campo('Assento', v.assento)}
        ${campo('Classe', v.classe)}
        ${campo('Reserva', v.reserva)}
        ${campo('Notas', v.notas)}
      </section>
      <p class="nota muted">Horários sempre na hora local de cada aeroporto.</p>
      ${monitorado || v.api_checado || v.realDep ? `<section class="bloco">
        <h2>Acompanhamento</h2>
        <div class="campos">
          ${campo(v.aproxDep ? 'Saída (aproximada)' : 'Decolagem real', v.realDep ? `${horaEm(v.realDep, v.o)}${v.aproxDep ? '' : ` (${difTxt(v.atrasoPartida)})`}` : '')}
          ${campo(v.aproxArr ? 'Pouso (aproximado)' : 'Pouso real', v.realArr ? `${horaEm(v.realArr, v.d)}${v.aproxArr ? '' : ` (${difTxt(v.atrasoChegada)})`}` : '')}
          ${campo('Portão de chegada', [v.api_terminal_chegada && `Terminal ${v.api_terminal_chegada}`, v.api_portao_chegada].filter(Boolean).join(' · '))}
          ${campo('Esteira da bagagem', v.api_esteira)}
          ${campo('Horário de costume', vigiaTxt(v))}
          ${campo('Situação na API', situacaoApi(v))}
          ${campo('Partida prevista', v.api_partida)}
          ${campo('Chegada prevista', v.api_chegada)}
          ${campo('Terminal', v.api_terminal)}
          ${campo('Portão', v.api_portao)}
          ${campo('Última consulta', fmtData(v.api_checado))}
          ${monitorado ? campo('Próxima consulta automática', fmtData(v.api_proxima) || 'na próxima rodada') : ''}
        </div>
        ${monitorado && api.mode === 'live' ? `<button class="btn" data-action="verificar" data-id="${esc(v.id)}">${icon('refresh')} Consultar agora</button><p id="consulta-res" class="fine" role="status" hidden></p>` : ''}
      </section>` : ''}
      <div class="acoes">
        <a class="btn" href="#/editar/${encodeURIComponent(v.id)}">${icon('edit')} Editar</a>
        <button class="btn btn-perigo" data-action="excluir" data-id="${esc(v.id)}">${icon('trash')} Excluir</button>
      </div>
      <div id="confirmar" class="confirmar" hidden><p>Excluir ${esc(v.vooTxt)} de ${esc(dataCurta(v.data))}? Não dá para desfazer.</p><div class="acoes"><button class="btn" data-action="excluir-nao">Cancelar</button><button class="btn btn-perigo" data-action="excluir-sim" data-id="${esc(v.id)}" data-volta="${aba}">Excluir</button></div></div>`,
    depois(raiz) {
      ligarGlobo(raiz, g, { titulo: `${v.vooTxt} · ${v.origem} → ${v.destino}`, umVoo: true });
      relogioTela = relogioAoVivo(raiz, [v], { buscar: buscarPosicao, aoMudar: () => { raiz.querySelector('#posicao').innerHTML = posicaoHtml(v); } });
      raiz.querySelectorAll('[data-w]').forEach((el) => { el.style.width = `${Math.max(2, Number(el.dataset.w))}%`; });
    },
  };
}

/** Vigia de horário (cota que sobra): "visto saindo às 14:10 em 18/05". */
function vigiaTxt(v) {
  let x = null;
  try { x = v.api_vigia ? JSON.parse(v.api_vigia) : null; } catch { x = null; }
  if (!x || !x.q) return '';
  if (!x.p) return `não visto operando (consulta de ${dataCurta(x.q.slice(0, 10))})`;
  return `saindo às ${x.p}${x.v ? `, visto em ${dataCurta(x.v)}` : ''}`;
}

// ---------- Lista: os voos de um item do Passaporte, de uma viagem ou de um campo do voo ----------

const SEMANA_LONGA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MESES_LONGOS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const periodoDe = (v) => { if (!v.partida) return ''; const h = Number(v.partida.slice(0, 2)); return h < 6 ? 'madrugada' : h < 12 ? 'manha' : h < 18 ? 'tarde' : 'noite'; };
const assentoDe = (v) => { const l = String(v.assento || '').replace(/\d/g, '').toUpperCase(); return !l ? '' : 'AFK'.includes(l) ? 'janela' : 'BEJ'.includes(l) ? 'meio' : 'CDGH'.includes(l) ? 'corredor' : ''; };
const FILTROS = {
  todos: { titulo: () => 'Todos os voos', ok: () => true },
  aeroporto: { titulo: (k) => { const a = aero(k); return a ? `${k} · ${a.cidade}` : k; }, ok: (v, k) => v.origem === k || v.destino === k },
  cia: { titulo: (k) => k, ok: (v, k) => v.ciaNome === k },
  rota: { titulo: (k) => k, ok: (v, k) => [v.origem, v.destino].sort().join(' ⇄ ') === k },
  pais: { titulo: (k) => `Chegadas: ${nomePais(k)}`, ok: (v, k) => v.d && v.d.pais === k },
  continente: { titulo: (k) => k, ok: (v, k) => v.d && continente(v.d.pais) === k },
  aeronave: { titulo: (k) => k, ok: (v, k) => v.aeronave && nomeAeronave(v.aeronave) === k },
  matricula: { titulo: (k) => `Avião ${k}`, ok: (v, k) => v.matricula === k },
  uf: { titulo: (k) => `Estado: ${k}`, ok: (v, k) => [v.o, v.d].some((a) => a && a.pais === 'BR' && a.uf === k) },
  mes: { titulo: (k) => `Voos em ${MESES_LONGOS[Number(k) - 1]}`, ok: (v, k) => Number(v.data.slice(5, 7)) === Number(k) },
  mesano: { titulo: (k) => `${MESES_LONGOS[Number(k.slice(5, 7)) - 1]} de ${k.slice(0, 4)}`, ok: (v, k) => v.data.slice(0, 7) === k },
  semana: { titulo: (k) => `Voos de ${SEMANA_LONGA[Number(k)]}`, ok: (v, k) => { const [y, m, d] = v.data.split('-').map(Number); return new Date(y, m - 1, d).getDay() === Number(k); } },
  periodo: { titulo: (k) => `Partidas de ${{ madrugada: 'madrugada', manha: 'manhã', tarde: 'tarde', noite: 'noite' }[k] || k}`, ok: (v, k) => periodoDe(v) === k },
  assento: { titulo: (k) => `Assento no ${k}`, ok: (v, k) => assentoDe(v) === k },
  quem: { titulo: (k) => `Voos de ${k}`, ok: (v, k) => v.pessoas.includes(k) },
};

export async function telaLista(tipo, valor, ano = 'todos', pessoa = '') {
  const d = await api.listar();
  const todos = enriquecidos(d);
  const casa = cidadeCasa(todos);
  let titulo, sub = '', voos, partes = null, volta = '#/passaporte', ests = [], moeda = '', fim = '';
  if (tipo === 'viagem') {
    const vg = agruparViagens(todos, casa).find((x) => x.id === valor);
    if (!vg) return { html: '<p class="vazio-curto muted">Viagem não encontrada.</p>', volta: '#/historico' };
    titulo = vg.titulo; sub = `${periodoTxt(vg.inicio, vg.fim)}${vg.dias > 1 ? ` · ${vg.dias} dias` : ''}${stopoverTxt(vg)}`;
    voos = vg.trechos; partes = vg.parte;
    ests = estadias(vg);
    if (vg.trechos.some((t) => t.conta && !t.passou)) { moeda = moedaViagem(vg); fim = vg.fim; }
    volta = vg.trechos.every((t) => t.passou) ? '#/historico' : '#/proximos';
  } else {
    const f = FILTROS[tipo];
    if (!f) return { html: '<p class="vazio-curto muted">Lista não encontrada.</p>' };
    titulo = f.titulo(valor);
    voos = ordenarTrechos(todos.filter((v) => v.passou && v.conta && (!ano || ano === 'todos' || v.ano === ano) && (!pessoa || v.pessoas.includes(pessoa)) && f.ok(v, valor))).reverse();
    sub = [ano && ano !== 'todos' ? `em ${ano}` : '', pessoa ? `voos de ${pessoa}` : ''].filter(Boolean).join(' · ');
    volta = `#/passaporte/${encodeURIComponent(ano || 'todos')}${pessoa ? `/${encodeURIComponent(pessoa)}` : ''}`;
  }
  const feitos = voos.filter((v) => v.conta);
  const km = feitos.reduce((s, v) => s + (v.km || 0), 0);
  const min = feitos.reduce((s, v) => s + (v.dur || 0), 0);
  const paises = new Set(feitos.flatMap((v) => [v.o && v.o.pais, v.d && v.d.pais]).filter(Boolean));
  const g = paraGlobo(feitos);
  const acompHtml = tipo === 'viagem' ? familiaHtml(d, voos, titulo) : '';
  const plural = (n, s1, p = `${s1}s`) => `${num(n)} ${n === 1 ? s1 : p}`;
  return {
    volta,
    html: `
      <header class="lista-cab"><h1>${esc(titulo)}</h1>${sub ? `<p class="muted">${esc(sub)}</p>` : ''}${tipo === 'viagem' && voos.some((v) => v.conta && !v.passou) ? `<button class="btn btn-sec btn-peq" data-action="viagem-ics" data-id="${esc(valor)}">${icon('calendar')} Adicionar à agenda</button>` : ''}</header>
      ${acompHtml}
      ${g.rotas.length ? `<div class="globo-caixa globo-mini"><canvas id="globo" class="globo" aria-label="Mapa das rotas. Toque para abrir o mapa grande"></canvas>${BOTAO_AMPLIAR}</div>` : ''}
      <div class="minis">
        <div class="mini"><span class="muted">Voos</span><b>${num(feitos.length)}</b></div>
        <div class="mini"><span class="muted">Distância</span><b>${num(km)} km</b></div>
        <div class="mini"><span class="muted">No ar</span><b>${esc(duracao(min, feitos.some((v) => v.durAprox)))}</b>${paises.size > 1 ? `<span class="muted">${plural(paises.size, 'país', 'países')}</span>` : ''}</div>
      </div>
      ${blocosClima(ests)}
      ${moeda ? BLOCO_CAMBIO : ''}
      ${voos.length ? `<section class="bloco">${voos.map((v) => linhaVoo(v, partes ? partes[v.id] : '')).join('')}</section>` : '<p class="vazio-curto muted">Nenhum voo.</p>'}`,
    depois(raiz) {
      if (g.rotas.length) ligarGlobo(raiz, g, { titulo, umVoo: g.rotas.length === 1 });
      ligarClima(raiz, ests);
      ligarCambio(raiz, moeda, fim);
    },
  };
}

// ---------- Retrospectiva ----------

const maisVoadoCod = (voos) => { const m = statsAeronaves(voos).modelos[0]; return m ? m.codigo : 'A320'; };

/** Aviões em que você voou (como o "Aircraft Stats" do Flighty, com silhuetas desenhadas aqui). */
export async function telaAeronaves(ano = 'todos', pessoa = '') {
  const d = await api.listar();
  const todos = enriquecidos(d).filter((v) => v.passou && (!pessoa || v.pessoas.includes(pessoa)));
  const voos = todos.filter((v) => ano === 'todos' || v.ano === ano);
  const sufixo = pessoa ? `/${encodeURIComponent(pessoa)}` : '';
  const s = statsAeronaves(voos);
  const plural = (n, s1, p = `${s1}s`) => `${num(n)} ${n === 1 ? s1 : p}`;
  const volta = `#/passaporte/${encodeURIComponent(ano)}${sufixo}`;
  const nav = seletorAno(anos(todos), ano, 'aeronaves', sufixo);
  if (!s.modelos.length) return { volta, html: `${nav}<p class="vazio-curto muted">Nenhum voo com o modelo do avião registrado${ano === 'todos' ? '' : ` em ${esc(ano)}`}.</p>` };
  const [top, ...resto] = s.modelos;
  const horas = (m) => `${m.aprox ? '~' : ''}${num(m.min / 60)} h`;
  const fab = s.fabricantes[0];
  const pct = (n) => Math.round((n / s.total) * 100);
  const lst = (tipo, k) => `#/lista/${tipo}/${encodeURIComponent(k)}/${encodeURIComponent(ano)}${sufixo}`;
  const rep = s.repetidos[0];
  const ciaDe = (x) => x.voos[0].cia;
  return {
    volta,
    html: `
      ${nav}
      <div class="minis">
        <div class="mini"><span class="muted">Modelos</span><b>${num(s.modelos.length)}</b><span class="muted">${plural(s.total, 'voo')} com modelo</span></div>
        <div class="mini"><span class="muted">Fabricante</span><b>${pct(fab[1])}%</b><span class="muted">${esc(fab[0])}</span></div>
        <div class="mini"><span class="muted">Aviões diferentes</span><b>${num(s.matriculas)}</b><span class="muted">pela matrícula</span></div>
      </div>
      <a class="aviao-destaque" href="${lst('aeronave', nomeAeronave(top.codigo))}">
        <span class="muted">Mais voado</span>
        <b class="aviao-nome">${esc(nomeAeronave(top.codigo))}</b>
        <span>${plural(top.n, 'voo')} · ${esc(horas(top))} · ${num(top.km)} km</span>
        ${silhueta(top.codigo, { classe: 'grande', cheio: true })}
      </a>
      ${resto.length ? `<section class="bloco"><h2>Os outros</h2><div class="avioes">${resto.map((m) => `
        <a class="aviao-linha" href="${lst('aeronave', nomeAeronave(m.codigo))}"><span><b>${esc(nomeAeronave(m.codigo))}</b><span class="muted">${plural(m.n, 'voo')} · ${esc(horas(m))}</span></span>${silhueta(m.codigo)}</a>`).join('')}</div>
        <p class="fine muted">Silhuetas em escala aproximada entre os modelos. Ilustrações genéricas.</p></section>` : ''}
      <section class="bloco"><h2>Fabricantes</h2><div class="barras">${s.fabricantes.map(([f, n]) => `<div class="barra"><span class="barra-nome">${esc(f)}</span><span class="barra-trilho"><span class="barra-cheia" data-w="${(n / s.fabricantes[0][1]) * 100}"></span></span><span class="barra-valor">${pct(n)}%</span></div>`).join('')}</div>
        <div class="etiquetas">${[['largo', 'Corpo largo (2 corredores)'], ['estreito', 'Corpo estreito'], ['regional', 'Regional'], ['turboelice', 'Turboélice']].filter(([k]) => s.familias[k]).map(([k, rot]) => `<span class="etiqueta">${esc(rot)} · ${plural(s.familias[k], 'voo')}</span>`).join('')}</div>
      </section>
      ${rep ? `<section class="bloco"><h2>Mesmo avião de novo</h2>
        <a class="aviao-repetido" href="${lst('matricula', rep.matricula)}">
          <span class="aviao-rep-topo">${paisMatricula(rep.matricula) ? `<span class="bandeira grande" aria-hidden="true">${bandeira(paisMatricula(rep.matricula))}</span>` : ''}${logoCia(ciaDe(rep))}</span>
          <b class="aviao-matricula">${esc(rep.matricula)}</b>
          <span class="muted">${esc(nomeAeronave(rep.voos[0].aeronave) || '')}${rep.voos[0].aeronave ? ' · ' : ''}${plural(rep.n, 'voo')}: ${esc(rep.voos.map((v) => `${v.origem}→${v.destino} ${dataCurta(v.data, false)}`).join(', '))}</span>
        </a>
        ${s.repetidos.length > 1 ? `<div class="etiquetas">${s.repetidos.slice(1, 12).map((x) => `<a class="etiqueta" href="${lst('matricula', x.matricula)}">${bandeira(paisMatricula(x.matricula))} ${esc(x.matricula)} · ${x.n}×</a>`).join('')}</div>` : ''}
      </section>` : ''}
      ${s.semModelo ? `<p class="nota muted">${plural(s.semModelo, 'voo')} sem o modelo do avião registrado (a API preenche nos voos novos).</p>` : ''}`,
    depois(raiz) {
      raiz.querySelectorAll('[data-w]').forEach((el) => { el.style.width = `${Math.max(2, Number(el.dataset.w))}%`; });
    },
  };
}

export async function telaRetro(ano = '', pessoa = '') {
  const d = await api.listar();
  const todos = enriquecidos(d);
  const nomes = viajantes(d.voos);
  const feitos = todos.filter((v) => v.passou && v.conta);
  const lista = anos(feitos);
  const atual = String(new Date().getFullYear());
  if (!ano) ano = lista.includes(atual) ? atual : lista[0] || atual;
  const sufixo = pessoa ? `/${encodeURIComponent(pessoa)}` : '';
  const doAno = (a) => feitos.filter((v) => v.ano === a && (!pessoa || v.pessoas.includes(pessoa)));
  const voos = doAno(ano);
  const navAnos = `<nav class="anos scroll" aria-label="Ano">${lista.map((a) => `<a class="ano ${a === ano ? 'is-on' : ''}" ${a === ano ? 'aria-current="page"' : ''} href="#/retro/${encodeURIComponent(a)}${sufixo}">${esc(a)}</a>`).join('')}</nav>`;
  if (!voos.length) return { volta: '#/passaporte', html: `${navAnos}<div class="vazio">${icon('spark', 'ico ico-xl')}<h1>Nenhum voo em ${esc(ano)}</h1><p class="muted">Quando um voo deste ano acontecer, a retrospectiva aparece aqui.</p></div>` };

  const e = estatisticas(voos);
  const ant = estatisticas(doAno(String(Number(ano) - 1)));
  const casa = cidadeCasa(todos);
  const vgs = agruparViagens(todos, casa).filter((vg) => vg.inicio.slice(0, 4) === ano && vg.trechos.some((t) => t.passou && t.conta && (!pessoa || t.pessoas.includes(pessoa))));
  const diasFora = vgs.reduce((s, vg) => s + (vg.dias > 1 ? vg.dias : 0), 0);
  const antes = new Set(feitos.filter((v) => v.ano < ano).flatMap((v) => [v.o, v.d]).filter(Boolean).map((a) => `${a.cidade}|${a.pais}`));
  const novas = [...new Set(voos.flatMap((v) => [v.o, v.d]).filter((a) => a && !antes.has(`${a.cidade}|${a.pais}`) && a.cidade !== casa).map((a) => a.cidade))];
  const plural = (n, s1, p = `${s1}s`) => `${num(n)} ${n === 1 ? s1 : p}`;
  const [cia, ciaN] = e.cias[0] || ['', 0];
  const [aeroTop, aeroN] = e.aeroportos.find(([c]) => !(aero(c) && aero(c).cidade === casa)) || e.aeroportos[0] || ['', 0];
  const mesTop = e.porMes.indexOf(Math.max(...e.porMes));
  const dono = nomes[0];
  const companhia = pessoa ? [] : nomes.slice(1).map((n) => [n, voos.filter((v) => v.pessoas.includes(n)).length]).filter(([, q]) => q);
  const sozinho = !pessoa && dono ? voos.filter((v) => v.pessoas.length === 1 && v.pessoas[0] === dono).length : 0;
  const comp = (a, b) => {
    if (!b) return '';
    const dif = a - b;
    if (!dif) return `o mesmo número de voos de ${Number(ano) - 1}`;
    return `${plural(Math.abs(dif), 'voo')} a ${dif > 0 ? 'mais' : 'menos'} que em ${Number(ano) - 1}`;
  };
  const g = paraGlobo(voos);
  const resumo = `Meus voos em ${ano}${pessoa ? ` (${pessoa})` : ''}: ${plural(e.voos, 'voo')}, ${num(e.km)} km, ${diasHoras(e.horas * 60)} no ar, ${plural(e.paises.length, 'país', 'países')} e ${plural(vgs.length, 'viagem', 'viagens')}.${cia ? ` Companhia favorita: ${cia}.` : ''}`;
  const card = (rotulo, valor, nota = '', href = '') => `<${href ? `a href="${href}"` : 'div'} class="retro-card"><span class="muted">${esc(rotulo)}</span><b>${valor}</b>${nota ? `<span class="muted">${esc(nota)}</span>` : ''}</${href ? 'a' : 'div'}>`;
  const lst = (tipo, k) => `#/lista/${tipo}/${encodeURIComponent(k)}/${encodeURIComponent(ano)}${sufixo}`;
  return {
    volta: `#/passaporte/${encodeURIComponent(ano)}${sufixo}`,
    html: `
      ${navAnos}
      ${nomes.length > 1 ? `<nav class="pessoas" aria-label="De quem">${['', ...nomes].map((n) => `<a class="pessoa ${n === pessoa ? 'is-on' : ''}" href="#/retro/${encodeURIComponent(ano)}${n ? `/${encodeURIComponent(n)}` : ''}">${n ? `${icon('user', 'ico ico-sm')}${esc(n)}` : `${icon('users', 'ico ico-sm')}Todos`}</a>`).join('')}</nav>` : ''}
      <section class="retro-hero">
        <span class="retro-ano">${esc(ano)}${pessoa ? ` · ${esc(pessoa)}` : ''}</span>
        <b class="retro-grande">${num(e.voos)}</b><span>${e.voos === 1 ? 'voo' : 'voos'} · ${num(e.km)} km · ${esc(diasHoras(e.horas * 60))} no ar</span>
        <span class="retro-sub">${e.voltas >= 0.05 ? `${num(e.voltas, 1)} ${e.voltas >= 2 ? 'voltas' : 'volta'} ao redor da Terra` : ''}${ant.voos ? `${e.voltas >= 0.05 ? ' · ' : ''}${esc(comp(e.voos, ant.voos))}` : ''}</span>
      </section>
      ${g.rotas.length ? `<div class="globo-caixa globo-mini"><canvas id="globo" class="globo" aria-label="Rotas do ano. Toque para abrir o mapa grande"></canvas>${BOTAO_AMPLIAR}</div>` : ''}
      <div class="retro-grid">
        ${card('Viagens', num(vgs.length), diasFora ? `${plural(diasFora, 'dia')} fora de casa` : '')}
        ${card('Países', `${num(e.paises.length)} <span class="bandeiras" aria-hidden="true">${e.paises.slice(0, 8).map(bandeira).join('')}</span>`, e.paises.map(nomePais).slice(0, 4).join(', '))}
        ${card('Cidades novas', num(novas.length), novas.slice(0, 4).join(', ') || 'só lugares conhecidos')}
        ${card('Aeroportos', num(e.aeroportos.length), aeroTop ? `mais visitado: ${aeroTop} (${plural(aeroN, 'vez', 'vezes')})` : '', aeroTop ? lst('aeroporto', aeroTop) : '')}
        ${cia ? card('Companhia favorita', `${logoNome(cia)}${esc(cia)}`, `${plural(ciaN, 'voo')} · ${Math.round((ciaN / e.voos) * 100)}%`, lst('cia', cia)) : ''}
        ${e.maisLongo ? card('Voo mais longo', esc(`${e.maisLongo.origem} → ${e.maisLongo.destino}`), `${num(e.maisLongo.km)} km · ${e.maisLongo.vooTxt}`, `#/voo/${encodeURIComponent(e.maisLongo.id)}`) : ''}
        ${e.voos > 1 && Math.max(...e.porMes) > 1 ? card('Mês mais voado', esc(MESES_LONGOS[mesTop]), plural(e.porMes[mesTop], 'voo'), lst('mesano', `${ano}-${String(mesTop + 1).padStart(2, '0')}`)) : ''}
        ${e.internacionais ? card('Internacionais', num(e.internacionais), `${plural(e.domesticos, 'nacional', 'nacionais')}`) : ''}
      </div>
      ${companhia.length || sozinho ? `<section class="bloco"><h2>Com quem</h2><div class="barras">${companhia.map(([n, q]) => `<a class="barra" href="${lst('quem', n)}"><span class="barra-nome">${icon('users', 'ico ico-sm')} Com ${esc(n)}</span><span class="barra-trilho"><span class="barra-cheia" data-w="${(q / e.voos) * 100}"></span></span><span class="barra-valor">${num(q)}</span></a>`).join('')}${sozinho ? `<div class="barra"><span class="barra-nome">${icon('user', 'ico ico-sm')} Só ${esc(dono)}</span><span class="barra-trilho"><span class="barra-cheia" data-w="${(sozinho / e.voos) * 100}"></span></span><span class="barra-valor">${num(sozinho)}</span></div>` : ''}</div></section>` : ''}
      ${vgs.length ? `<section class="bloco"><h2>As viagens</h2><div class="etiquetas">${vgs.map((vg) => `<a class="etiqueta" href="#/lista/viagem/${encodeURIComponent(vg.id)}">${esc(vg.titulo)} · ${esc(MESES_CURTOS[Number(vg.inicio.slice(5, 7)) - 1])}</a>`).join('')}</div></section>` : ''}
      <button class="btn btn-pri" data-action="retro-compartilhar" data-texto="${esc(resumo)}">${icon('share')} Compartilhar</button>`,
    depois(raiz) {
      raiz.querySelectorAll('[data-w]').forEach((el) => { el.style.width = `${Math.max(2, Number(el.dataset.w))}%`; });
      if (g.rotas.length) ligarGlobo(raiz, g, { titulo: `Rotas de ${ano}${pessoa ? ` · ${pessoa}` : ''}` });
    },
  };
}

/** Arquivo de agenda (.ics) com os voos de uma viagem: abre no Calendário do aparelho. */
export async function icsDaViagem(id) {
  const d = await api.listar();
  const todos = enriquecidos(d);
  const vg = agruparViagens(todos, cidadeCasa(todos)).find((x) => x.id === id);
  if (!vg) throw new Error('Viagem não encontrada.');
  const z = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const txt = (x) => String(x).replace(/\\/g, '\\\\').replace(/[;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const linhas = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Meus Voos//PT-BR', 'METHOD:PUBLISH'];
  vg.trechos.filter((v) => v.conta).forEach((v) => {
    linhas.push('BEGIN:VEVENT', `UID:${v.id}@meusvoos`, `DTSTAMP:${z(Date.now())}`);
    if (v.depUtc) linhas.push(`DTSTART:${z(v.depUtc)}`, `DTEND:${z(v.arrUtc && v.arrUtc > v.depUtc ? v.arrUtc : v.depUtc + 2 * 3600e3)}`);
    else linhas.push(`DTSTART;VALUE=DATE:${v.data.replace(/-/g, '')}`);
    linhas.push(`SUMMARY:${txt(`✈ ${v.vooTxt} ${v.origem} → ${v.destino}`)}`,
      `DESCRIPTION:${txt([`${v.vooTxt} · ${v.origem} ${v.partida || ''} → ${v.destino} ${v.chegada || ''} (hora local)`, v.reserva ? `Localizador: ${v.reserva}` : '', `${location.origin}${location.pathname}#/voo/${v.id}`].filter(Boolean).join('\n'))}`,
      `LOCATION:${txt(v.o ? `${v.o.cidade} (${v.origem})` : v.origem)}`, 'END:VEVENT');
  });
  linhas.push('END:VCALENDAR');
  const blob = new Blob([`${linhas.join('\r\n')}\r\n`], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${vg.titulo.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'viagem'}.ics`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30e3);
}

// ---------- Cadastro ----------

const CLASSES = ['', 'Econômica', 'Premium Economy', 'Executiva', 'Primeira'];
const STATUS_FORM = ['programado', 'realizado', 'alterado', 'atrasado', 'cancelado', 'desviado', 'verificar'];

export async function telaForm(id) {
  const d = await api.listar();
  const v = id ? d.voos.find((x) => String(x.id) === String(id)) : null;
  if (id && !v) return { html: '<p class="vazio-curto">Voo não encontrado.</p>' };
  const x = v || { status: 'programado' };
  // Quem voa: nomes já usados; num voo novo, as mesmas pessoas do próximo voo (ou do último).
  const nomes = viajantes(d.voos);
  const refQuem = (() => {
    if (v) return pessoasDe(v.quem);
    const ev = enriquecidos(d);
    const fut = ordenarPorData(ev.filter((t) => !t.passou && t.pessoas.length))[0];
    const ult = ordenarPorData(ev.filter((t) => t.passou && t.pessoas.length), true)[0];
    return (fut || ult || { pessoas: [] }).pessoas;
  })();
  const quemSel = refQuem;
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
        <p class="fine muted" id="d-fuso">Horários na hora local de cada aeroporto.</p>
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
        <fieldset class="f quem-campo"><legend>Quem voa</legend><div class="quem-opcoes">
          ${nomes.map((n) => `<label class="quem-op"><input type="checkbox" name="quem_p" value="${esc(n)}" ${quemSel.includes(n) ? 'checked' : ''}><span>${esc(n)}</span></label>`).join('')}
          <input id="f-quem-outro" class="quem-outro" placeholder="${nomes.length ? 'Outra pessoa' : 'Seu nome'}" maxlength="30" autocomplete="off">
        </div></fieldset>
        <label class="f"><span>Notas</span><textarea id="f-notas" name="notas" rows="2" maxlength="500">${esc(x.notas || '')}</textarea></label>
        <input type="hidden" name="id" value="${esc(x.id || '')}">
        <p id="form-erro" class="erro" role="alert" hidden></p>
        <button class="btn btn-pri" type="submit">${v ? 'Salvar alterações' : 'Adicionar voo'}</button>
      </form>`,
    depois(raiz) {
      ['origem', 'destino'].forEach((k) => dicaAero(raiz, k));
      ajustarHorarios(raiz);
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

/**
 * Partida e chegada são locais de cada aeroporto. Com os dois fusos, o app descobre se a chegada é
 * no mesmo dia ou no seguinte e calcula a duração real (ex.: GRU 17:50 → FCO 10:15 = 11h25, +1 dia).
 */
export function ajustarHorarios(raiz) {
  if (!raiz.querySelector('#form-voo')) return; // a tela Passagens usa os mesmos campos de aeroporto
  const f = lerForm(raiz);
  const o = aero(f.origem), dd = aero(f.destino), dica = raiz.querySelector('#d-fuso');
  if (!o || !dd || !dica) return;
  const dep = /^\d{4}-\d{2}-\d{2}$/.test(f.data) && f.partida ? utcDe(f.data, f.partida, o.tz) : null;
  const fusoO = offsetMin(o.tz, dep || Date.now()), fusoD = offsetMin(dd.tz, dep || Date.now());
  const dif = fusoD - fusoO;
  let txt = dif ? `${dd.cidade} está ${difFuso(dif).replace('+', '').replace('−', '')} ${dif > 0 ? 'à frente' : 'atrás'} de ${o.cidade} (${fusoTxt(fusoO)} → ${fusoTxt(fusoD)}).` : `Mesmo fuso nas duas pontas (${fusoTxt(fusoO)}).`;
  if (dep && f.chegada) {
    let dias = 0, arr = utcDe(f.data, f.chegada, dd.tz, 0);
    while (arr <= dep && dias < 2) { dias += 1; arr = utcDe(f.data, f.chegada, dd.tz, dias); }
    const min = Math.round((arr - dep) / 60000);
    if (min > 0 && min < 24 * 60) {
      const sel = raiz.querySelector('#f-dias'); if (sel) sel.value = String(dias);
      const du = raiz.querySelector('#f-duracao');
      if (du && (!du.value || du.dataset.auto === '1')) { du.value = `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`; du.dataset.auto = '1'; }
      txt += ` Duração ${duracao(min)}${dias ? `, chega ${dias === 1 ? 'no dia seguinte' : `${dias} dias depois`} (hora local)` : ''}.`;
    }
  }
  dica.textContent = txt;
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
    ajustarHorarios(raiz);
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
  const outro = (raiz.querySelector('#f-quem-outro') || {}).value || '';
  voo.quem = [...raiz.querySelectorAll('input[name="quem_p"]:checked').values()].map((i) => i.value)
    .concat(outro.split(',').map((x) => x.trim()).filter(Boolean)).join(', ');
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
    ajustarHorarios(raiz);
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

/** Aparência: automático, claro ou escuro (js/tema.js). */
function temaHtml() {
  const atual = window.mvTema ? window.mvTema.atual() : 'auto';
  return `<section class="bloco"><h2>Aparência</h2>
    <div class="segmento" role="radiogroup" aria-label="Aparência">${[['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']].map(([t, rot]) => `<button type="button" class="segmento-op" role="radio" aria-checked="${t === atual}" data-action="tema" data-tema="${t}">${rot}</button>`).join('')}</div>
    <p class="fine muted">Automático segue o ajuste do aparelho. A escolha vale só neste aparelho.</p>
  </section>`;
}

/** "23/12, 19:28" no horário do aparelho. */
export const conferidoTxt = () => { const q = conferidoEm(); return q ? new Date(q).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'ainda não'; };

function sobreHtml() {
  const linha = (rot, val) => `<div class="sobre-linha"><dt>${rot}</dt><dd>${val}</dd></div>`;
  return `<section class="bloco"><h2>Sobre</h2>
    <div class="painel">
      <p class="muted sobre-txt">${api.mode === 'demo' ? 'Demonstração com voos fictícios.' : 'Dados protegidos: ficam na planilha privada do Google e só usuários autorizados recebem informações da API.'}</p>
      <dl class="sobre">
        ${CONFIG.AJUSTE ? linha('Ajuste nº', `${esc(CONFIG.AJUSTE)} <span class="muted">(cada mudança soma 1)</span>`) : ''}
        ${linha('Versão', `${esc(CONFIG.VERSION)}${CONFIG.BUILD ? ` · ${esc(CONFIG.BUILD)}` : ''}`)}
        ${linha('Última publicada', '<span data-publicada>conferindo…</span>')}
        ${linha('Desenvolvido por', esc(CONFIG.AUTHOR))}
        ${api.mode === 'live' ? linha('Dados conferidos', `<span data-conferido>${esc(conferidoTxt())}</span>`) : ''}
      </dl>
    </div>
    <details class="creditos fine muted"><summary>Créditos das imagens e mapas</summary><p>Posição dos aviões em tempo real: <a class="fonte" href="https://adsb.fi/" target="_blank" rel="noopener">adsb.fi</a> e adsb.lol (ODbL). Rotas desses voos: Virtual Radar Server e adsbdb. Câmbio: Frankfurter.</p><p>Imagens da Terra no globo: NASA (Blue Marble e Black Marble); de perto, servidas por <a class="fonte" href="https://maps.eox.at" target="_blank" rel="noopener">EOX</a>. Mapa grande: MapLibre GL; satélite Sentinel-2 cloudless por EOX IT Services (dados Copernicus modificados); ruas e nomes por OpenFreeMap, OpenMapTiles e OpenStreetMap. Logos das companhias: Google, Kiwi.com e Aviasales (as marcas são das próprias companhias). O mapa e os logos baixam só imagens; nenhum dado dos voos é enviado.</p></details>
  </section>`;
}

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
      ${temaHtml()}
      ${syncHtml(d)}
      <section class="bloco"><h2>Avisos no celular</h2>${pushHtml}<p class="fine muted">Os detalhes também chegam por e-mail.</p></section>
      <section class="bloco"><h2>Lembretes</h2>
        <ul class="lista-info">
          <li>${icon('ticket')}<span><b>Check-in aberto</b><span class="muted">LATAM e GOL abrem 48 h antes, Azul 72 h, outras 24 h. Um aviso por viagem, com as conexões.</span></span></li>
          <li>${icon('clock')}<span><b>Hora de ir para o aeroporto</b><span class="muted">3 h antes em voo nacional, 4 h em internacional.</span></span></li>
          <li>${icon('list')}<span><b>Resumo da viagem</b><span class="muted">Às 7 h do dia: hora de sair, terminal, portão, conexão, mala e tempo no destino. Se for sair de casa antes das 8h30, chega às 19 h da véspera.</span></span></li>
        </ul>
        <p class="fine muted">${d.lembretes === false ? 'Desligados na API (propriedade LEMBRETES).' : 'Chegam como os outros avisos: no celular e por e-mail.'}</p>
      </section>
      <section class="bloco"><h2>Agenda do iPhone</h2>
        <p class="muted">Os voos aparecem no app Calendário, na hora local de cada aeroporto, e se atualizam sozinhos.</p>
        <div class="acoes"><button class="btn btn-pri" data-action="agenda-assinar">${icon('calendar')} Assinar</button><button class="btn" data-action="agenda-copiar">${icon('copy')} Copiar link</button></div>
        <p class="fine muted">No Google Agenda: Outras agendas › Do URL, e cole o link. Quem tiver o link vê os voos; <button class="link" data-action="agenda-trocar">trocar o link</button> desliga o antigo.</p>
      </section>
      ${api.mode === 'live' ? acompMaisHtml(d) : ''}
      ${api.mode === 'live' ? backupHtml(d.backup) : ''}
      ${api.mode === 'live' ? segurancaHtml(d.seguranca) : ''}
      <section class="bloco"><h2>Apple Watch</h2>
        <p class="muted">Pelo app Atalhos, sem instalar nada: no relógio, um menu com Próximo voo, Viagem e Avisos, e um atalho que consulta o voo na hora. Funciona pela Siri ("Meu voo", "Consultar voo") e como complicação no mostrador.</p>
        <div class="acoes"><button class="btn btn-pri" data-action="relogio-copiar" data-qual="menu">${icon('copy')} Copiar menu</button><button class="btn" data-action="relogio-copiar" data-qual="consultar">${icon('copy')} Copiar consulta</button></div>
        <button class="btn btn-sec" data-action="relogio-ver">${icon('clock')} Ver o que aparece no relógio</button>
        <pre class="relogio-previa" id="relogio-previa" hidden></pre>
        <details class="passo-a-passo"><summary>Montar os atalhos (uma vez, 2 minutos)</summary>
          <p><b>Meu voo</b> (menu):</p>
          <ol>
            <li>Toque em <b>Copiar menu</b> acima.</li>
            <li>No iPhone, abra o app <b>Atalhos</b>, toque em <b>+</b> e dê o nome <b>Meu voo</b>.</li>
            <li>Adicione a ação <b>Obter Conteúdo do URL</b> e cole o endereço no campo URL.</li>
            <li>Adicione <b>Escolher da Lista</b>. Ela já usa o conteúdo do passo anterior.</li>
            <li>Adicione <b>Mostrar Resultado</b>.</li>
            <li>Toque no <b>ⓘ</b> do atalho e ligue <b>Mostrar no Apple Watch</b>.</li>
          </ol>
          <p><b>Consultar voo</b>: repita com <b>Copiar consulta</b>, só com <b>Obter Conteúdo do URL</b> e <b>Mostrar Resultado</b>.</p>
          <p class="fine muted">No relógio: app Atalhos, ou "E aí Siri, meu voo". No mostrador: toque e segure › Editar › Complicações › Atalhos › Meu voo.</p>
        </details>
        <p class="fine muted">Quem tiver o endereço vê os voos. <button class="link" data-action="relogio-trocar">Trocar o endereço</button> desliga o antigo; depois cole o novo nos atalhos.</p>
      </section>
      <section class="bloco"><h2>Reservas pelo Gmail</h2>
        <p class="muted">A cada 6 h o app lê no seu Gmail as confirmações de companhias e agências e cadastra os voos novos sozinho. E-mails encaminhados para você também valem, e completam o número de voos antigos.</p>
        <p class="fine muted">${d.gmail && d.gmail.ultimo ? `Última leitura: ${esc(new Date(d.gmail.ultimo).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }))}. ` : ''}Para um e-mail antigo, encaminhe para o seu Gmail ou aplique o marcador "meusvoos".</p>
      </section>
      <a class="retro-atalho" href="#/retro">${icon('spark')}<span><b>Retrospectiva</b><span class="muted">O seu ano em voos</span></span>${icon('chevron', 'ico ico-sm')}</a>
      <section class="bloco"><h2>API de voos este mês</h2>
        ${cotaHtml(d.cota)}
        <div class="painel"><div class="barra"><span class="barra-nome">${num(uso.unidades || 0)} de ${num(uso.limite || 0)} ${esc(uso.rotulo || 'unidades')}</span><span class="barra-trilho"><span class="barra-cheia" data-w="${pct}"></span></span></div></div>
        <p class="fine muted">Plano grátis${uso.fornecedor && uso.fornecedor !== 'demo' ? ` (${esc(uso.fornecedor)})` : ''}, sem cartão. ${uso.fornecedor === 'aerodatabox' ? 'O app espaça as consultas: semanal quando falta muito, de hora em hora no dia do voo.' : 'A API acompanha o voo a partir da véspera, de hora em hora perto da partida. Cancelamentos com antecedência chegam pelos e-mails da companhia.'} O app para sozinho antes do limite.</p>
      </section>
      ${sobreHtml()}
      <div class="pilha">
        <button class="btn" data-action="versao-nova">${icon('refresh')} Procurar versão nova</button>
        ${api.mode === 'live' ? `<button class="btn" data-action="atualizar-dados">${icon('refresh')} Atualizar dados</button>` : ''}
        <button class="btn btn-perigo" data-action="sair">${icon('out')} Sair</button>
      </div>`,
    depois(raiz) {
      versaoPublicada().then((v) => { const el = raiz.querySelector('[data-publicada]'); if (el) el.textContent = v || 'sem conexão'; });
      raiz.querySelectorAll('[data-w]').forEach((el) => { el.style.width = `${Math.max(2, Number(el.dataset.w))}%`; }); },
  };
}

// ---------- Previsão da cota (Mais) ----------

const MESES_NOME = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function cotaHtml(cota) {
  if (!cota || !cota.length) return '';
  const lim = cota[0].limite || 95;
  return `<div class="painel cota"><p class="cota-tit">Previsão por mês <span class="muted">(Aviationstack, ${num(lim)} por mês)</span></p><div class="barras">${cota.map((m) => {
    const [a, mm] = m.mes.split('-');
    const pct = Math.min(100, (m.previsto / lim) * 100);
    return `<div class="barra ${pct > 85 ? 'is-apertado' : ''}"><span class="barra-nome">${esc(MESES_NOME[Number(mm) - 1])}/${esc(a.slice(2))}${m.voos ? ` · ${m.voos} ${m.voos === 1 ? 'voo' : 'voos'}` : ''}</span><span class="barra-trilho"><span class="barra-cheia" data-w="${pct}"></span></span><span class="barra-valor">${num(m.previsto)}</span></div>`;
  }).join('')}</div><p class="fine muted">Cada voo nacional gasta umas 14 consultas; um longo, umas 18. O que sobra no mês vai para a vigia de horário (voos de 2 a 45 dias à frente), sem encostar na reserva dos dias de voo.</p></div>`;
}

// ---------- Sincronização (Mais) ----------

const quandoTxt = (iso) => { const x = new Date(iso); return Number.isNaN(+x) ? '' : x.toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };

function acompMaisHtml(d) {
  const links = d.acomp || [];
  if (!links.length) return `<section class="bloco"><h2>Família acompanhando</h2><p class="muted">Nenhum link ativo. Abra um voo que ainda vai acontecer e toque em <b>Criar link</b>.</p></section>`;
  return `<section class="bloco"><h2>Família acompanhando</h2>
    <p class="muted">Links ativos. Cada um mostra só os voos da viagem e para de funcionar 2 dias depois da volta.</p>
    <ul class="lista-simples">${links.map((l) => `<li><span><b>${esc(l.titulo || 'Viagem')}</b><span class="muted">até ${esc(quandoTxt(l.ate))}</span></span><span class="acoes-linha"><button class="link" data-action="acomp-copiar" data-token="${esc(l.token)}">Enviar</button><button class="link link-perigo" data-action="acomp-desligar" data-token="${esc(l.token)}">Desativar</button></span></li>`).join('')}</ul>
  </section>`;
}

function backupHtml(b) {
  if (!b) return '';
  return `<section class="bloco"><h2>Backup da planilha</h2>
    <p class="muted">${b.ligado === false ? 'Desligado (propriedade BACKUP=0 no Apps Script).' : `Todo mês o app copia as abas Voos e Avisos para a planilha <b>Meus Voos — backup</b>, no seu Drive, e guarda as últimas ${esc(b.copias || 12)} cópias (um ano).`}</p>
    <p>${b.ultimo ? `Último backup: <b>${esc(quandoTxt(b.ultimo))}</b>` : 'Ainda sem backup: o primeiro sai na próxima rodada do monitor (até 1 h).'}</p>
    <div class="acoes">${b.url ? `<a class="btn" href="${esc(b.url)}" target="_blank" rel="noopener">${icon('list')} Abrir o backup</a>` : ''}<button class="btn" data-action="backup-agora">${icon('refresh')} Fazer agora</button></div>
    <p class="fine muted">Para restaurar: abra a aba da data no backup, copie as linhas e cole na aba Voos da planilha principal.</p>
  </section>`;
}

function segurancaHtml(sg) {
  if (!sg) return '';
  const ev = sg.eventos || [];
  return `<section class="bloco"><h2>Segurança</h2>
    <p class="muted">${sg.ligado === false ? 'Alertas por e-mail desligados (propriedade SEGURANCA_ALERTAS=0).' : `Alertas por e-mail para <b>${esc(sg.para || 'o dono')}</b> quando uma conta sem acesso tenta entrar, ou quando alguém insiste com sessão falsa ou endereço secreto errado.`}</p>
    ${ev.length ? `<ul class="lista-simples seg-lista">${ev.slice(0, 8).map((x) => `<li><span><b>${esc(x.nome)}</b>${x.detalhe ? `<span class="fine muted">${esc(x.detalhe)}</span>` : ''}</span><span class="fine muted">${esc(quandoTxt(x.quando))}</span></li>`).join('')}</ul>` : '<p>Nenhuma tentativa suspeita registrada.</p>'}
    <div class="acoes"><button class="btn" data-action="seguranca-teste">${icon('mail')} Mandar e-mail de teste</button></div>
    <p class="fine muted">Senha errada do Google não chega até o app: quem confere a senha é o Google, que manda o próprio alerta no Gmail. Mantenha a verificação em duas etapas ligada.</p>
  </section>`;
}

const ROTINAS = [
  { id: 'monitor', nome: 'API de voos e lembretes', parado: 2.5 },
  { id: 'gmail', nome: 'Gmail: alterações e cancelamentos', parado: 7 },
  { id: 'reservas', nome: 'Gmail: reservas novas', parado: 7 },
  { id: 'email', nome: 'Aviso por e-mail' },
  { id: 'push', nome: 'Aviso no celular' },
  { id: 'agenda', nome: 'Agenda (calendário)' },
  { id: 'relogio', nome: 'Apple Watch (Atalhos)' },
  { id: 'backup', nome: 'Backup mensal da planilha', parado: 32 * 24 },
  { id: 'acompanhar', nome: 'Link da família (aberto)' },
  { id: 'precos', nome: 'Aviso de preço de passagem' },
  { id: 'cambio', nome: 'Aviso de câmbio' },
  { id: 'posicao', nome: 'Avião em tempo real' },
];

function haQuanto(iso) {
  const ms = Date.now() - Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const min = Math.round(ms / 60e3);
  if (min < 2) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 36) return `há ${h} h`;
  const dd = Math.round(h / 24);
  return `há ${dd} ${dd === 1 ? 'dia' : 'dias'}`;
}

function syncHtml(d) {
  if (api.mode !== 'live' || !d.sync) return '<section class="bloco"><h2>Sincronização</h2><p class="muted">Disponível quando o app estiver ligado à API.</p></section>';
  const r = d.sync.rotinas || {};
  const quando = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const linhas = ROTINAS.map((x) => {
    const st = r[x.id];
    const parado = st && x.parado && Date.now() - Date.parse(st.q) > x.parado * 3600e3;
    const cls = !st ? 'nunca' : !st.ok ? 'erro' : parado ? 'parado' : 'ok';
    const rotulo = { nunca: 'ainda não rodou', erro: 'erro', parado: 'parado', ok: 'ok' }[cls];
    const nota = parado ? `Não roda desde ${quando(st.q)}. O gatilho pode ter parado: no Apps Script, rode configurar.` : st ? st.m : ({ agenda: 'O calendário ainda não leu o link.', relogio: 'O relógio ainda não usou o atalho.' }[x.id] || 'Aparece depois da primeira execução.');
    return `<li class="sync sync-${cls}"><span class="sync-ponto" aria-hidden="true"></span><span class="sync-txt"><b>${esc(x.nome)}</b><span class="muted">${esc(nota)}</span></span><span class="sync-quando"><span class="sync-rotulo">${esc(rotulo)}</span>${st ? `<span class="muted">${esc(haQuanto(st.q))}</span>` : ''}</span></li>`;
  }).join('');
  const nomes = Object.fromEntries(ROTINAS.map((x) => [x.id, x.nome]));
  const hist = d.sync.historico || [];
  const erros = hist.filter((h) => !h.ok).length;
  return `<section class="bloco"><div class="bloco-cab"><h2>Sincronização</h2><button class="link" data-action="recarregar">${icon('refresh', 'ico ico-sm')} Atualizar</button></div>
    <ul class="syncs">${linhas}</ul>
    ${hist.length ? `<details class="sync-hist"><summary>Histórico: ${hist.length} ${hist.length === 1 ? 'registro' : 'registros'}${erros ? `, ${erros} com erro` : ''}</summary><ul>${hist.map((h) => `
      <li class="${h.ok ? '' : 'is-erro'}"><span class="muted">${esc(quando(h.q))}</span> <b>${esc(nomes[h.r] || h.r)}</b> ${h.ok ? '' : '<span class="sync-rotulo">erro</span> '}${esc(h.m)}</li>`).join('')}</ul></details>` : ''}
    <p class="fine muted">O monitor roda de hora em hora, e mais vezes perto da decolagem e do pouso; o Gmail, a cada 6 h. O histórico guarda o que aconteceu (consultas, avisos, cadastros) e os erros.</p>
  </section>`;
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
