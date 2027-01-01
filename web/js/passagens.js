// Passagens: busca por rota e data, aviso de preço e promoções saindo de Porto Alegre (preços do Google Flights).

import { api } from './api.js?v=1.25.0';
import { esc, icon, dataCurta, diaSemana, duracao, num, hojeIso } from './ui.js?v=1.25.0';
import { aero } from './dados.js?v=1.25.0';
import { feriadoes } from './feriados.js?v=1.25.0';
import { logoCia } from './logos.js?v=1.25.0';

const PERIODOS = [['fds', '2 a 4 dias'], ['semana', '1 semana'], ['quinzena', '2 semanas'], ['feriado', 'Feriadão']];
const PESSOAS_KEY = 'mv_passagens_pessoas';
const lerPessoas = () => { try { return localStorage.getItem(PESSOAS_KEY) === '1' ? 1 : 2; } catch { return 2; } };
// Fica na memória enquanto o app está aberto: trocar de tela não perde a busca nem gasta outra.
const est = { vista: 'buscar', pessoas: lerPessoas(), form: { de: 'POA', para: '', ida: '', volta: '', direto: false, pessoas: 1 }, busca: null, vend: {}, tipo: 'semana', onde: 'br', fer: 0, promos: {} };

const reais = (n) => `R$\u00a0${num(n)}`; // espaço que não quebra a linha
const total = (x) => (x.total > x.preco ? `<span class="fine muted">por pessoa</span><span class="para-2">as 2: ${reais(x.total)}</span>` : '');
const paradasTxt = (n) => (n ? `${n} ${n > 1 ? 'paradas' : 'parada'}` : 'direto');
const periodo = (ida, volta) => `${diaSemana(ida)}, ${dataCurta(ida, false)}${volta ? ` a ${diaSemana(volta)}, ${dataCurta(volta, false)}` : ''}`;
const externo = (url) => (/^https:\/\/www\.google\.com\//.test(url || '') ? `href="${esc(url)}" target="_blank" rel="noopener noreferrer"` : '');

const semChave = () => `<div class="painel"><p><b>Falta ligar a busca (uma vez só, grátis e sem cartão).</b></p>
  <ol class="passos"><li>Crie a conta grátis em <a href="https://serpapi.com/users/sign_up" target="_blank" rel="noopener noreferrer">serpapi.com</a>, no plano Free.</li>
  <li>Copie a chave em <b>Your Private API Key</b>.</li>
  <li>No Apps Script: Configurações do projeto → Propriedades do script → adicione <b>SERPAPI_KEY</b> com a chave.</li></ol></div>`;

export function promoHtml(d) {
  const attrs = externo(d.link);
  return `<${attrs ? `a ${attrs}` : 'div'} class="oferta">${logoCia(d.cod)}
    <span class="oferta-txt"><b>${esc(d.cidade)}</b><span class="fine muted">${esc(periodo(d.ida, d.volta))}</span><span class="fine muted">${esc([d.cia, paradasTxt(d.paradas)].filter(Boolean).join(' · '))}</span></span>
    <span class="oferta-preco"><b>${reais(d.preco)}</b>${total(d)}${d.desconto > 0 ? `<span class="desc">−${d.desconto}%</span>` : ''}${d.normal > d.preco ? `<span class="fine muted">normal ${reais(d.normal)}</span>` : ''}</span></${attrs ? 'a' : 'div'}>`;
}

const noBrasil = (d) => /^bra[sz]il$/i.test(d.pais || '');
/** Só do Brasil ou do exterior, da mais barata para a mais cara (o desconto alto sozinho engana em rota pouco voada). */
export const filtrarPromos = (l, onde) => l.filter((d) => noBrasil(d) === (onde === 'br')).sort((a, b) => a.preco - b.preco);

/** Para 2 pessoas: diz se compensa comprar uma passagem de cada vez no mesmo voo. */
function separadoHtml(r) {
  if (!r.comparado) return '';
  const x = r.itens.filter((i) => i.separado).sort((a, b) => b.separado.economia - a.separado.economia)[0];
  if (!x) return '<p class="fine muted">Comparei com a compra de 1: hoje não compensa comprar as duas separadas.</p>';
  return `<div class="painel separado"><p><b>Comprar separado pode economizar ${reais(x.separado.economia)}</b> no voo das ${esc(x.sai.slice(11))}: uma por ${reais(x.separado.um)} e a outra por cerca de ${reais(x.preco)}, em vez de ${reais(x.total)} juntas.</p>
    <p class="fine muted">Parece haver só 1 lugar no preço menor. O preço da segunda pode mudar entre as compras, e são duas reservas: se o voo mudar, cada um pode ir para um voo diferente.</p></div>`;
}

export function resultadoHtml(r, f) {
  if (r.semChave) return semChave();
  if (!r.itens.length) return `<p class="muted">Nenhuma passagem ${f.direto ? 'direta ' : ''}nessa data. Tente outro dia${f.direto ? ' ou aceite conexão' : ''}.</p>`;
  const [a, b] = r.faixa || [];
  const nivel = { baixo: 'Preço bom', normal: 'Preço normal', alto: 'Preço alto' }[r.nivel];
  const cartao = (x, i) => (x.tok ? [`<button type="button" class="oferta oferta-btn" data-action="quem-vende" data-i="${i}" aria-expanded="false" aria-controls="vend-${i}">`, `<span class="quem-vende">Quem vende</span></span></button><div id="vend-${i}" class="vendedores" hidden></div>`] : ['<div class="oferta">', '</span></div>']);
  const dif = (x) => { const n = Math.round((Date.parse(x.chega.slice(0, 10)) - Date.parse(x.sai.slice(0, 10))) / 864e5); return n > 0 ? ` +${n}` : ''; };
  return `${nivel ? `<p class="nivel nivel-${esc(r.nivel)}"><b>${nivel} para esta rota.</b>${a && b ? ` Costuma custar de ${reais(a)} a ${reais(b)}.` : ''}</p>` : ''}
    ${separadoHtml(r)}
    <div class="ofertas">${r.itens.map((x, i) => `${cartao(x, i)[0]}${logoCia(x.cod)}
      <span class="oferta-txt"><b>${esc(x.sai.slice(11))} → ${esc(x.chega.slice(11))}${dif(x)}</b><span class="fine muted">${esc(x.de)} → ${esc(x.para)} · ${esc(duracao(x.duracao))} · ${x.conexoes.length ? `conexão em ${esc(x.conexoes.join(', '))}` : 'direto'}</span><span class="fine muted">${esc(x.cias.join(', '))}</span></span>
      <span class="oferta-preco"><b>${reais(x.preco)}</b>${total(x)}${x.separado ? `<span class="desc">separado −${reais(x.separado.economia)}</span>` : ''}${cartao(x, i)[1]}`).join('')}</div>
    <p class="fine muted">${f.pessoas > 1 ? 'Com 2 lugares no mesmo voo. ' : ''}${f.volta ? 'Preço por pessoa, ida e volta. O horário mostrado é o da ida.' : 'Preço por pessoa, só ida.'}</p>
    ${externo(r.link) ? `<a class="btn btn-sec" ${externo(r.link)}>${icon('ticket')} Ver e comprar no Google Flights</a>` : ''}`;
}

// ---------- Quem vende ----------

export function vendedoresHtml(r) {
  const v = r.volta;
  if (!r.itens.length) return '<p class="fine muted">O Google Flights não mostrou os vendedores deste voo. Veja direto por lá, no botão abaixo.</p>';
  return `${v ? `<p class="fine">Com a volta mais barata: ${esc(dataCurta(v.sai.slice(0, 10), false))}, ${esc(v.sai.slice(11))} → ${esc(v.chega.slice(11))}, ${v.conexoes.length ? `conexão em ${esc(v.conexoes.join(', '))}` : 'direto'}${v.cias.length ? ` (${esc(v.cias.join(', '))})` : ''}</p>` : ''}
    <ul>${r.itens.map((x) => `<li><span>${esc(x.nome)}${x.cia ? ' <span class="fine muted">· companhia aérea</span>' : ''}${x.separado ? ' <span class="fine muted">· ida e volta em compras separadas</span>' : ''}</span><span class="oferta-preco"><b>${reais(x.preco)}</b>${total(x)}</span></li>`).join('')}</ul>
    ${externo(r.link) ? `<a class="btn btn-sec" ${externo(r.link)}>${icon('ticket')} Escolher e comprar</a>` : ''}
    <p class="fine muted">Só aparece quem é parceiro do Google. Confira bagagem e taxas antes de pagar.${r.restam >= 0 ? ` Restam ${num(r.restam)} buscas.` : ''}</p>`;
}

/** Abre ou fecha os vendedores de um voo. Só busca na primeira vez (1 busca na só ida, 2 na ida e volta). */
export async function quemVende(raiz, el) {
  const i = el.dataset.i, caixa = raiz.querySelector(`#vend-${i}`), abrir = caixa.hidden, busca = est.busca;
  caixa.hidden = !abrir;
  el.setAttribute('aria-expanded', String(abrir));
  if (!abrir || caixa.dataset.buscando) return;
  if (!est.vend[i]) {
    caixa.dataset.buscando = '1';
    caixa.innerHTML = carregando;
    try {
      const r = await api.vendedores({ ...est.form, tok: busca.itens[i].tok });
      if (est.busca !== busca) return;
      est.vend[i] = r;
    } catch (e) { caixa.innerHTML = `<p class="erro">${esc(e.message)}</p>`; delete caixa.dataset.buscando; return; }
    delete caixa.dataset.buscando;
  }
  caixa.innerHTML = vendedoresHtml(est.vend[i]);
}

// ---------- Aviso de preço ----------

/** Sugestão de limite: 10% abaixo do menor preço de agora, em dezena redonda. */
export const limiteSugerido = (preco) => Math.max(50, Math.floor((preco * 0.9) / 10) * 10);

function criarAlvoHtml(r) {
  if (r.semChave || !r.itens.length) return '';
  return `<form id="form-preco" class="form" novalidate><label class="f"><span>Avisar quando chegar a (R$ por pessoa)</span><input name="max" type="number" inputmode="numeric" min="50" max="100000" step="1" value="${limiteSugerido(r.itens[0].preco)}"></label>
    <p class="erro" id="preco-erro" role="alert" hidden></p>
    <button class="btn" type="submit">${icon('bell')} Avisar se baixar</button></form>`;
}

export function alvosHtml(l) {
  if (!l || !l.length) return '';
  const hoje = hojeIso(), validos = l.filter((x) => !x.ida || x.ida >= hoje);
  const flex = validos.filter((x) => x.flex), fixos = validos.filter((x) => !x.flex);
  return `${flex.length ? `<section class="bloco"><h2>Monitorando</h2><div class="ofertas">${flex.map((x) => monitoradoHtml(x, hoje)).join('')}</div>
    ${flex.every(parado) ? '' : `<p class="fine muted">Confere a cada ${diasFlex(l)} dias, de 8h às 21h, e avisa no celular e por e-mail. Entre uma conferência e outra, uma promoção relâmpago pode passar.</p>`}</section>` : ''}
  ${fixos.length ? `<section class="bloco"><h2>Avisos de preço</h2><div class="ofertas">${fixos.map((x) => `<div class="oferta">
      <span class="oferta-txt"><b>${esc(x.de)} → ${esc(x.para)}</b><span class="fine muted">${esc(periodo(x.ida, x.volta))}${x.direto ? ' · direto' : ''}${x.pessoas > 1 ? ' · 2 pessoas' : ''}</span><span class="fine muted">${parado(x) ? `${paradoTxt(x)}${x.preco ? ` Último preço: ${reais(x.preco)}, em ${esc(diaHora(x.quando))}` : ''}` : x.preco ? `Agora: ${reais(x.preco)}, em ${esc(diaHora(x.quando))}` : 'ainda sem preço'}</span>${historicoPreco(x)}${botoesMon(x)}</span>
      <span class="oferta-preco"><span class="fine muted">avisar em</span><b>${reais(x.max)}</b></span>
      <button class="btn-ico" type="button" data-action="preco-excluir" data-id="${esc(x.id)}" aria-label="Apagar aviso ${esc(x.de)} para ${esc(x.para)}">${icon('trash')}</button></div>`).join('')}</div>
    ${fixos.every(parado) ? '' : '<p class="fine muted">Confere uma vez por semana e avisa no celular e por e-mail.</p>'}</section>` : ''}`;
}

// ---------- Monitorar um destino ----------

const EXTRA = 2, HORIZONTE = 330; // iguais a FLEX_ em api/Passagens.gs
/** De quantos em quantos dias o servidor confere (mesma conta de diasFlex_). */
export const diasFlex = (l) => Math.max(2, Math.ceil(l.filter((x) => x.flex && !parado(x)).reduce((s, x) => s + x.dmax - x.dmin + 1 + EXTRA, 0) * 30 / 110));
const maisDias = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const diasTxt = (a, b) => (a === b ? `${a} dias` : `${a} a ${b} dias`);

const horaDe = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
/** "28/12 às 17:32" */
const diaHora = (iso) => `${new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${horaDe(iso)}`;

/** O menor preço já visto, com dia e hora, comparado com o de agora; e as últimas mudanças de preço. */
export function historicoPreco(x) {
  const p = x.melhor || x.mais || { ida: x.ida, volta: x.volta };
  const m = x.menor && x.menor.preco ? x.menor : x.preco && x.quando ? { preco: x.preco, quando: x.quando, ida: p.ida, volta: p.volta } : null;
  if (!m) return '';
  const reg = x.reg || [], dif = x.preco ? x.preco - m.preco : 0;
  const agora = !x.preco ? '' : dif > 0 ? ` ${parado(x) ? 'O último estava' : 'Agora está'} <b>${reais(dif)} mais caro</b>.` : parado(x) ? ' É o último preço visto.' : ' É o preço de agora.';
  const linhas = reg.map(([q, v], i) => {
    const d = i ? v - reg[i - 1][1] : 0;
    return `<li><span class="muted">${esc(diaHora(q))}</span> <b>${reais(v)}</b>${d ? ` <span class="${d < 0 ? 'mon-caiu' : 'muted'}">${d < 0 ? '▼' : '▲'} ${reais(Math.abs(d))}</span>` : ''}</li>`;
  }).reverse();
  return `<span class="fine">Menor já visto: <b>${reais(m.preco)}</b>, em ${esc(diaHora(m.quando))}${dif > 0 && x.flex && m.ida ? ` (${esc(periodo(m.ida, m.volta))})` : ''}.${agora}</span>
    ${linhas.length > 1 ? `<details class="mon-reg"><summary>Mudanças de preço</summary><ul>${linhas.join('')}</ul></details>` : ''}`;
}

/** Fora da conferência: comprado ou pausado (igual a parado_ em api/Passagens.gs). */
const parado = (x) => Boolean(x.comprado || x.pausado);
const paradoTxt = (x) => (x.comprado ? `<b>Comprado</b> em ${esc(diaHora(x.comprado))}. Parei de conferir e de avisar.` : `<b>Pausado</b> em ${esc(diaHora(x.pausado))}. Não confere, não avisa e não gasta buscas.`);
const botaoPausar = (x) => `<button type="button" class="link-btn" data-action="preco-pausar" data-id="${esc(x.id)}" data-pausar="${x.pausado ? '' : '1'}">${x.pausado ? 'Retomar' : 'Pausar'}</button>`;
const botoesMon = (x) => `<span class="mon-botoes">${x.comprado ? '' : botaoPausar(x)}${botaoComprei(x)}</span>`;
const botaoComprei = (x) => `<button type="button" class="link-btn" data-action="preco-comprei" data-id="${esc(x.id)}" data-comprado="${x.comprado ? '' : '1'}">${x.comprado ? 'Voltar a conferir' : 'Já comprei'}</button>`;

/** Um destino monitorado: o menor preço visto, as datas dele e, se compensar, a opção com mais dias. */
export function monitoradoHtml(x, hoje = hojeIso()) {
  const d = aero(x.para), abre = x.sai1 ? maisDias(x.sai1, x.dmin - HORIZONTE) : '';
  const ver = (p, rot) => `<button type="button" class="link-btn" data-action="mon-ver" data-id="${esc(x.id)}" data-ida="${esc(p.ida)}" data-volta="${esc(p.volta)}">${rot}</button>`;
  const menor = x.melhor || x.mais;
  const estado = parado(x) ? paradoTxt(x) : abre > hoje ? `As companhias abrem a venda por volta de ${esc(dataCurta(abre))}. Começo a conferir nesse dia.`
    : !x.quando ? 'Ainda não consegui ver os preços. Tento de novo em até 1 hora (entre 8h e 21h).'
      : x.falha ? 'A última conferência falhou. Tento de novo amanhã.' : !menor ? 'Nenhum preço nessas datas por enquanto.' : '';
  return `<div class="oferta mon"><span class="oferta-txt"><b>${esc((aero(x.de) || {}).cidade || x.de)} → ${esc((d || {}).cidade || x.para)}</b></span>
    <button class="btn-ico" type="button" data-action="preco-excluir" data-id="${esc(x.id)}" aria-label="Parar de monitorar ${esc((d || {}).cidade || x.para)}">${icon('trash')}</button>
    <span class="oferta-txt mon-det">
      <span class="fine muted">${esc(diasTxt(x.dmin, x.dmax))} · ${x.ida ? `saindo de ${esc(dataCurta(x.sai1, false))} a ${esc(dataCurta(x.ida))}` : 'qualquer data nos próximos 6 meses'}${x.direto ? ' · direto' : ''}${x.pessoas > 1 ? ' · 2 pessoas' : ''}</span>
      ${estado ? `<span class="fine">${estado}</span>` : ''}
      ${!parado(x) && menor && x.max && menor.preco <= x.max ? '<span class="fine"><b>Já está no seu limite!</b></span>' : ''}
      ${menor ? `<span class="fine">${parado(x) ? 'Último preço' : 'Agora'}: <b>${reais(menor.preco)}</b>, ${esc(periodo(menor.ida, menor.volta))} (${menor.dias} dias)${x.quando ? `. Conferido em ${esc(diaHora(x.quando))}` : ''}</span>` : ''}
      ${historicoPreco(x)}
      ${menor && !parado(x) ? ver(menor, 'Ver voos') : ''}
      ${x.mais && x.melhor && !parado(x) ? `<span class="fine">Com ${x.mais.dias} dias: <b>${reais(x.mais.preco)}</b>, ${esc(periodo(x.mais.ida, x.mais.volta))}</span>${ver(x.mais, `Ver com ${x.mais.dias} dias`)}` : ''}
      ${parado(x) ? '' : `<span class="fine muted">Aviso toda vez que bater o menor já visto${x.max ? ` e quando chegar a ${reais(x.max)}` : ''}.</span>`}
      ${x.semCal && !parado(x) ? '<span class="fine muted">O Google não tem o calendário de preços desta rota: confiro algumas datas por vez, em rodízio.</span>' : ''}
      ${botoesMon(x)}</span></div>`;
}

/**
 * O calendário do iPhone abre em hoje quando o campo está vazio. Ao tocar na segunda data, ela já vem
 * no dia seguinte à primeira e o calendário abre ali. mousedown: vem antes de abrir e não dispara ao
 * rolar a página. "Redefinir" no calendário limpa o campo.
 */
function abrirDepois(primeira, segunda, marcar) {
  segunda.addEventListener('mousedown', () => {
    if (segunda.value || !primeira.value) return;
    segunda.value = maisDias(primeira.value, 1);
    marcar();
  });
}

function monitorarFormHtml(hoje) {
  const campo = (k, rot, v, dica) => `<label class="f f-aero"><span>${rot}</span><input id="f-m${k}" name="${k}" value="${v}" placeholder="${dica}" autocapitalize="characters" autocomplete="off" maxlength="40" data-action="aero"><span class="f-dica" id="d-m${k}"></span><span class="sugestoes" id="s-m${k}"></span></label>`;
  const n = (k, rot, v) => `<label class="f"><span>${rot}</span><input name="${k}" type="number" inputmode="numeric" min="2" max="30" value="${v}"></label>`;
  return `<section class="bloco"><h2>Monitorar um destino</h2>
    <p class="fine muted">Para quem não tem pressa: escolha o destino e eu aviso se aparecer algo muito barato.</p>
    <form id="form-mon" class="form" novalidate>
      <div class="f-linha">${campo('de', 'De', 'POA', 'POA')}${campo('para', 'Para', '', 'Cidade ou código')}</div>
      <div class="f-linha">${n('dmin', 'De quantos dias', 5)}${n('dmax', 'Até quantos dias', 7)}</div>
      <div class="f-linha">
        <label class="f"><span>Sair a partir de</span><input name="sai1" type="date" min="${hoje}" class="sem-data"><span class="f-vazia">Qualquer dia</span></label>
        <label class="f"><span>Sair até</span><input name="sai2" type="date" min="${hoje}" class="sem-data"><span class="f-vazia">Qualquer dia</span></label>
      </div>
      <label class="f"><span>Avisar quando chegar a (R$ por pessoa, opcional)</span><input name="max" type="number" inputmode="numeric" min="50" max="100000" step="1" placeholder="Vazio: aviso se ficar 20% abaixo do comum"></label>
      <label class="so-direto"><input type="checkbox" name="direto"><span>Só voo direto</span></label>
      <p class="fine muted">Também olho ${EXTRA} dias a mais e mostro se compensar.</p>
      <p class="erro" id="mon-erro" role="alert" hidden></p>
      <button class="btn btn-pri" type="submit">${icon('bell')} Monitorar</button>
    </form></section>`;
}

/** Confere o formulário de Monitorar. Devolve { erro } ou os dados para salvar. */
export function lerMonitor(c, hoje = hojeIso()) {
  const o = aero(c.de), d = aero(c.para), dmin = Number(c.dmin), dmax = Number(c.dmax), max = Number(c.max) || 0;
  if (!o) return { erro: 'Escolha a cidade de origem na lista ou use o código (ex.: POA).' };
  if (!d) return { erro: 'Escolha a cidade de destino na lista ou use o código (ex.: JFK).' };
  if (o.cidade === d.cidade) return { erro: 'Origem e destino iguais.' };
  if (!(dmin >= 2 && dmax >= dmin && dmax <= 30)) return { erro: 'Confira os dias: de 2 a 30, e o segundo não pode ser menor que o primeiro.' };
  if (dmax - dmin > 4) return { erro: 'Use até 4 dias de diferença (ex.: 5 a 9), para as buscas grátis darem conta.' };
  if (!c.sai1 !== !c.sai2) return { erro: 'Preencha as duas datas de saída, ou deixe as duas vazias.' };
  if (c.sai1 && (c.sai2 < c.sai1 || c.sai2 <= hoje)) return { erro: 'Confira as datas de saída.' };
  if (c.sai1 && Date.parse(c.sai2) - Date.parse(c.sai1) > 180 * 864e5) return { erro: 'A janela de saída vai até 6 meses.' };
  if (c.max && !(max >= 50)) return { erro: 'Informe um valor a partir de R$ 50, ou deixe vazio.' };
  return { flex: 1, de: o.iata, para: d.iata, dmin, dmax, sai1: c.sai1 || '', sai2: c.sai2 || '', max, direto: Boolean(c.direto) };
}

async function criarMonitor(raiz, form) {
  const erro = form.querySelector('#mon-erro'), botao = form.querySelector('[type=submit]');
  const campos = Object.fromEntries(['de', 'para', 'dmin', 'dmax', 'sai1', 'sai2', 'max'].map((k) => [k, form.elements[k].value]));
  const f = lerMonitor({ ...campos, direto: form.elements.direto.checked });
  const falha = (m) => { erro.textContent = m; erro.hidden = false; };
  erro.hidden = true;
  if (f.erro) { falha(f.erro); return; }
  const rotulo = botao.innerHTML;
  botao.disabled = true; botao.classList.add('girando'); botao.innerHTML = `${icon('refresh')} Vendo os preços…`;
  try {
    mostrarAlvos(raiz, await api.precos('salvar', { ...f, pessoas: est.pessoas }));
    form.elements.para.value = ''; form.elements.max.value = ''; raiz.querySelector('#d-mpara').textContent = '';
    raiz.querySelector('#p-alvos').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) { falha(e.message); }
  botao.disabled = false; botao.classList.remove('girando'); botao.innerHTML = rotulo;
}

export function trocarVista(raiz, el) { mostrarVista(raiz, el.dataset.vista); }

function mostrarVista(raiz, vista) {
  est.vista = vista;
  raiz.querySelectorAll('[data-vista]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.vista === vista)));
  raiz.querySelector('#v-buscar').hidden = vista !== 'buscar';
  raiz.querySelector('#v-monitorar').hidden = vista !== 'monitorar';
  const promos = raiz.querySelector('#p-promos');
  if (vista === 'buscar' && !promos.dataset.pedido) { promos.dataset.pedido = '1'; mostrarPromos(raiz); } // só gasta busca quando a aba abre
}

/** Do monitoramento para a busca, com as datas do preço encontrado. */
export function verMonitorado(raiz, el) {
  const x = (est.precos || []).find((a) => a.id === el.dataset.id), form = raiz.querySelector('#form-passagens'), erro = raiz.querySelector('#p-erro');
  if (!x) return;
  est.form = { de: x.de, para: x.para, ida: el.dataset.ida, volta: el.dataset.volta, direto: x.direto, pessoas: est.pessoas, cidade: true };
  mostrarVista(raiz, 'buscar');
  ['de', 'para', 'ida', 'volta'].forEach((k) => { form.elements[k].value = est.form[k]; });
  form.direto.checked = x.direto;
  form.ida.dispatchEvent(new Event('change'));
  erro.hidden = true;
  form.scrollIntoView({ block: 'start' });
  pesquisar(raiz, (m) => { erro.textContent = m; erro.hidden = false; });
}

const mostrarAlvos = (raiz, l) => { est.precos = l; raiz.querySelector('#p-alvos').innerHTML = alvosHtml(l); };

async function criarAlvo(raiz, form) {
  const erro = form.querySelector('#preco-erro'), botao = form.querySelector('[type=submit]'), max = Number(form.max.value);
  erro.hidden = true;
  if (!(max >= 50)) { erro.textContent = 'Informe um valor a partir de R$ 50.'; erro.hidden = false; return; }
  botao.disabled = true;
  try {
    const atual = est.busca.itens[0].preco;
    mostrarAlvos(raiz, await api.precos('salvar', { ...est.form, max, atual }));
    form.outerHTML = `<p class="fine" role="status">Aviso criado, está em Monitorar.${atual <= max ? ` Hoje já está em ${reais(atual)}, abaixo do seu limite: o próximo aviso é se cair mais.` : ''}</p>`;
  } catch (e) { erro.textContent = e.message; erro.hidden = false; botao.disabled = false; }
}

export async function excluirAlvo(raiz, el) {
  el.disabled = true;
  try { mostrarAlvos(raiz, await api.precos('excluir', { id: el.dataset.id })); } catch { el.disabled = false; }
}

/** "Já comprei": para de conferir e de avisar, sem apagar o que foi visto. */
export async function comprei(raiz, el) {
  el.disabled = true;
  try { mostrarAlvos(raiz, await api.precos('comprado', { id: el.dataset.id, comprado: Boolean(el.dataset.comprado) })); } catch { el.disabled = false; }
}

/** Pausar ou retomar: pausado não confere nem gasta buscas; o histórico fica. */
export async function pausar(raiz, el) {
  el.disabled = true;
  try { mostrarAlvos(raiz, await api.precos('pausar', { id: el.dataset.id, pausado: Boolean(el.dataset.pausar) })); } catch { el.disabled = false; }
}

const carregando = '<div class="carregando carregando-p" role="status"><span class="spinner"></span></div>';

export async function telaPassagens() {
  const { precos } = await api.listar();
  est.precos = precos;
  const f = est.form, hoje = hojeIso();
  const campo = (k, rot) => `<label class="f f-aero"><span>${rot}</span><input id="f-${k}" name="${k}" value="${esc(f[k])}" placeholder="${k === 'de' ? 'POA' : 'Cidade ou código'}" autocapitalize="characters" autocomplete="off" maxlength="40" data-action="aero"><span class="f-dica" id="d-${k}"></span><span class="sugestoes" id="s-${k}"></span></label>`;
  return {
    html: `<div class="segmento segmento-2 vista" role="radiogroup" aria-label="O que fazer">${[['buscar', 'Buscar'], ['monitorar', 'Monitorar']].map(([v, rot]) => `<button type="button" class="segmento-op" role="radio" aria-checked="${v === est.vista}" data-action="psg-vista" data-vista="${v}">${rot}</button>`).join('')}</div>
    <div class="segmento segmento-2" role="radiogroup" aria-label="Quantas pessoas">${[1, 2].map((n) => `<button type="button" class="segmento-op" role="radio" aria-checked="${n === est.pessoas}" data-action="psg-pessoas" data-pessoas="${n}">${n} ${n > 1 ? 'pessoas' : 'pessoa'}</button>`).join('')}</div>
    <div id="v-buscar">
    <section class="bloco"><h2>Buscar passagem</h2>
      <form id="form-passagens" class="form" novalidate>
        <div class="f-linha">${campo('de', 'De')}${campo('para', 'Para')}</div>
        <div class="f-linha">
          <label class="f"><span>Ida</span><input id="p-ida" name="ida" type="date" min="${hoje}" value="${esc(f.ida)}"><span class="f-vazia">Escolher</span></label>
          <label class="f"><span>Volta (opcional)</span><input id="p-volta" name="volta" type="date" min="${hoje}" value="${esc(f.volta)}"><span class="f-vazia">Só ida</span></label>
        </div>
        <label class="so-direto"><input type="checkbox" name="direto" ${f.direto ? 'checked' : ''}><span>Só voo direto</span></label>
        <p class="erro" id="p-erro" role="alert" hidden></p>
        <button class="btn btn-pri" type="submit">${icon('search')} Buscar</button>
      </form>
      <div id="p-res" aria-live="polite">${est.busca ? resultadoHtml(est.busca, f) + criarAlvoHtml(est.busca) : ''}</div></section>
    <section class="bloco"><h2>Promoções saindo de Porto Alegre</h2>
      <div class="segmento segmento-4" role="radiogroup" aria-label="Duração da viagem">${PERIODOS.map(([t, rot]) => `<button type="button" class="segmento-op" role="radio" aria-checked="${t === est.tipo}" data-action="promo-tipo" data-tipo="${t}">${rot}</button>`).join('')}</div>
      <div class="segmento segmento-2" role="radiogroup" aria-label="Destino">${[['br', 'Brasil'], ['ext', 'Exterior']].map(([o, rot]) => `<button type="button" class="segmento-op" role="radio" aria-checked="${o === est.onde}" data-action="promo-onde" data-onde="${o}">${rot}</button>`).join('')}</div>
      <div id="p-fer">${feriadoHtml()}</div>
      <div id="p-promos" aria-live="polite">${carregando}</div></section></div>
    <div id="v-monitorar" hidden><div id="p-alvos">${alvosHtml(precos)}</div>${monitorarFormHtml(hoje)}</div>`,
    depois(raiz) {
      const form = raiz.querySelector('#form-passagens');
      form.addEventListener('submit', (ev) => { ev.preventDefault(); buscar(raiz, form); });
      raiz.querySelector('#p-res').addEventListener('submit', (ev) => { ev.preventDefault(); criarAlvo(raiz, ev.target); });
      form.ida.addEventListener('change', () => { form.volta.min = form.ida.value || hoje; if (form.volta.value && form.volta.value < form.ida.value) form.volta.value = ''; marcar(); });
      const marcar = () => [form.ida, form.volta].forEach((i) => i.classList.toggle('sem-data', !i.value));
      form.volta.addEventListener('change', marcar);
      abrirDepois(form.ida, form.volta, marcar);
      marcar();
      const mon = raiz.querySelector('#form-mon');
      mon.addEventListener('submit', (ev) => { ev.preventDefault(); criarMonitor(raiz, mon); });
      const { sai1, sai2 } = mon.elements;
      const marcarMon = () => [sai1, sai2].forEach((i) => i.classList.toggle('sem-data', !i.value));
      sai1.addEventListener('change', () => { sai2.min = sai1.value || hoje; if (sai2.value && sai2.value < sai1.value) sai2.value = ''; marcarMon(); });
      sai2.addEventListener('change', marcarMon);
      abrirDepois(sai1, sai2, marcarMon);
      mostrarVista(raiz, est.vista);
    },
  };
}

async function buscar(raiz, form) {
  const erro = raiz.querySelector('#p-erro');
  const falha = (m) => { erro.textContent = m; erro.hidden = false; };
  erro.hidden = true;
  const o = aero(form.de.value), d = aero(form.para.value), ida = form.ida.value, volta = form.volta.value;
  if (!o) return falha('Escolha a cidade de origem na lista ou use o código (ex.: POA).');
  if (!d) return falha('Escolha a cidade de destino na lista ou use o código (ex.: GRU).');
  if (o.iata === d.iata) return falha('Origem e destino iguais.');
  if (!ida || ida < hojeIso()) return falha('Escolha uma data de ida a partir de hoje.');
  if (volta && volta < ida) return falha('A volta precisa ser depois da ida.');
  est.form = { de: o.iata, para: d.iata, ida, volta, direto: form.direto.checked, pessoas: est.pessoas };
  return pesquisar(raiz, falha);
}

/** Faz a busca de est.form e mostra. Se outra começar no meio, a resposta velha é ignorada. */
async function pesquisar(raiz, falha) {
  const res = raiz.querySelector('#p-res'), botao = raiz.querySelector('#form-passagens [type=submit]'), f = est.form;
  est.busca = null;
  est.vend = {};
  botao.disabled = true;
  res.innerHTML = carregando;
  try {
    const r = await api.passagens(f);
    if (est.form !== f) return;
    est.busca = r;
    res.innerHTML = resultadoHtml(r, f) + criarAlvoHtml(r);
  } catch (e) { if (est.form !== f) return; res.innerHTML = ''; falha(e.message); }
  botao.disabled = false;
}

/** Escolha do feriadão (só na aba Feriadão). */
function feriadoHtml() {
  if (est.tipo !== 'feriado') return '';
  const l = feriadoes(hojeIso()), f = l[est.fer] || l[0];
  return `<div class="fer-lista scroll" role="radiogroup" aria-label="Feriadão">${l.map((x, i) => `<button type="button" class="chip-fer" role="radio" aria-checked="${x === f}" data-action="promo-fer" data-i="${i}"><b>${esc(x.nome)}</b><span>${esc(dataCurta(x.ida, false))} a ${esc(dataCurta(x.volta, false))}</span></button>`).join('')}</div>
    <p class="fine muted">${f.emenda ? `Emendando ${esc(diaSemana(f.emenda))}, ${esc(dataCurta(f.emenda, false))}. ` : ''}<button type="button" class="link-btn" data-action="promo-datas">Usar estas datas na busca</button></p>`;
}

const chavePromo = () => `${est.tipo}${est.tipo === 'feriado' ? est.fer : ''}|${est.pessoas}`;

export function trocarFeriado(raiz, el) {
  est.fer = Number(el.dataset.i);
  const x = el.parentElement.scrollLeft;
  raiz.querySelector('#p-fer').innerHTML = feriadoHtml();
  raiz.querySelector('.fer-lista').scrollLeft = x; // não volta para o começo da lista
  raiz.querySelector('#p-promos').innerHTML = carregando;
  mostrarPromos(raiz);
}

export function usarDatas(raiz) {
  const f = feriadoes(hojeIso())[est.fer], form = raiz.querySelector('#form-passagens');
  form.ida.value = f.ida; form.volta.value = f.volta;
  form.ida.dispatchEvent(new Event('change'));
  form.scrollIntoView({ block: 'center' });
  form.para.focus({ preventScroll: true });
}

async function mostrarPromos(raiz) {
  const tipo = chavePromo(), fer = est.tipo === 'feriado' ? feriadoes(hojeIso())[est.fer] : null, caixa = raiz.querySelector('#p-promos');
  let html;
  try {
    const g = est.promos[tipo];
    const r = g && Date.now() - g.em < 6 * 3600e3 ? g.r : await api.promocoes(est.tipo, est.pessoas, fer ? { ida: fer.ida, volta: fer.volta } : {});
    if (!r.semChave) est.promos[tipo] = g && g.r === r ? g : { r, em: Date.now() };
    const lista = r.semChave ? [] : filtrarPromos(r.itens, est.onde);
    html = r.semChave ? semChave()
      : lista.length ? `<div class="ofertas">${lista.map(promoHtml).join('')}</div><p class="fine muted">Preço por pessoa, ida e volta, comparado com o normal da rota no Google Flights. Muda rápido: confira antes de comprar.${r.restam >= 0 ? ` Restam ${r.restam} buscas grátis este mês.` : ''}</p>`
        : '<p class="muted">Nenhuma promoção agora com essa duração e destino.</p>';
  } catch (e) { html = `<p class="muted">${esc(e.message)}</p>`; }
  if (tipo === chavePromo() && caixa.isConnected) caixa.innerHTML = html;
}

/** 1 ou 2 pessoas: vale para a busca (refaz a que está na tela) e para as promoções. Lembra a escolha no aparelho. */
export function trocarPessoas(raiz, el) {
  const n = Number(el.dataset.pessoas);
  if (n === est.pessoas) return;
  est.pessoas = n;
  try { localStorage.setItem(PESSOAS_KEY, String(n)); } catch { /* sem armazenamento: vale só agora */ }
  el.parentElement.querySelectorAll('[data-pessoas]').forEach((b) => b.setAttribute('aria-checked', String(b === el)));
  if (est.busca || raiz.querySelector('#p-res .spinner')) {
    est.form = { ...est.form, pessoas: n };
    const erro = raiz.querySelector('#p-erro');
    erro.hidden = true;
    pesquisar(raiz, (m) => { erro.textContent = m; erro.hidden = false; });
  }
  const promos = raiz.querySelector('#p-promos');
  promos.innerHTML = carregando;
  if (est.vista === 'buscar') mostrarPromos(raiz); else delete promos.dataset.pedido;
}

export function trocarOnde(raiz, el) {
  est.onde = el.dataset.onde;
  el.parentElement.querySelectorAll('[data-onde]').forEach((b) => b.setAttribute('aria-checked', String(b === el)));
  mostrarPromos(raiz);
}

export function trocarPromo(raiz, el) {
  est.tipo = el.dataset.tipo;
  raiz.querySelector('#p-fer').innerHTML = feriadoHtml();
  el.parentElement.querySelectorAll('[data-tipo]').forEach((b) => b.setAttribute('aria-checked', String(b === el)));
  raiz.querySelector('#p-promos').innerHTML = carregando;
  mostrarPromos(raiz);
}
