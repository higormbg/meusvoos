// Passagens: busca por rota e data, aviso de preço e promoções saindo de Porto Alegre (preços do Google Flights).

import { api } from './api.js?v=1.12.1';
import { esc, icon, dataCurta, diaSemana, duracao, num, hojeIso } from './ui.js?v=1.12.1';
import { aero } from './dados.js?v=1.12.1';
import { feriadoes } from './feriados.js?v=1.12.1';
import { logoCia } from './logos.js?v=1.12.1';

const PERIODOS = [['fds', '2 a 4 dias'], ['semana', '1 semana'], ['quinzena', '2 semanas'], ['feriado', 'Feriadão']];
const PESSOAS_KEY = 'mv_passagens_pessoas';
const lerPessoas = () => { try { return localStorage.getItem(PESSOAS_KEY) === '1' ? 1 : 2; } catch { return 2; } };
// Fica na memória enquanto o app está aberto: trocar de tela não perde a busca nem gasta outra.
const est = { pessoas: lerPessoas(), form: { de: 'POA', para: '', ida: '', volta: '', direto: false, pessoas: 1 }, busca: null, vend: {}, tipo: 'semana', onde: 'br', fer: 0, promos: {} };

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
  const hoje = hojeIso();
  return `<section class="bloco"><h2>Avisos de preço</h2><div class="ofertas">${l.filter((x) => x.ida >= hoje).map((x) => `<div class="oferta">
      <span class="oferta-txt"><b>${esc(x.de)} → ${esc(x.para)}</b><span class="fine muted">${esc(periodo(x.ida, x.volta))}${x.direto ? ' · direto' : ''}${x.pessoas > 1 ? ' · 2 pessoas' : ''}</span><span class="fine muted">${x.preco ? `${reais(x.preco)} em ${esc(new Date(x.quando).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }))}` : 'ainda sem preço'}</span></span>
      <span class="oferta-preco"><span class="fine muted">avisar em</span><b>${reais(x.max)}</b></span>
      <button class="btn-ico" type="button" data-action="preco-excluir" data-id="${esc(x.id)}" aria-label="Apagar aviso ${esc(x.de)} para ${esc(x.para)}">${icon('trash')}</button></div>`).join('')}</div>
    <p class="fine muted">Confere uma vez por semana e avisa no celular e por e-mail.</p></section>`;
}

const mostrarAlvos = (raiz, l) => { raiz.querySelector('#p-alvos').innerHTML = alvosHtml(l); };

async function criarAlvo(raiz, form) {
  const erro = form.querySelector('#preco-erro'), botao = form.querySelector('[type=submit]'), max = Number(form.max.value);
  erro.hidden = true;
  if (!(max >= 50)) { erro.textContent = 'Informe um valor a partir de R$ 50.'; erro.hidden = false; return; }
  botao.disabled = true;
  try {
    const atual = est.busca.itens[0].preco;
    mostrarAlvos(raiz, await api.precos('salvar', { ...est.form, max, atual }));
    form.outerHTML = `<p class="fine" role="status">Aviso criado.${atual <= max ? ` Hoje já está em ${reais(atual)}, abaixo do seu limite: o próximo aviso é se cair mais.` : ''}</p>`;
  } catch (e) { erro.textContent = e.message; erro.hidden = false; botao.disabled = false; }
}

export async function excluirAlvo(raiz, el) {
  el.disabled = true;
  try { mostrarAlvos(raiz, await api.precos('excluir', { id: el.dataset.id })); } catch { el.disabled = false; }
}

const carregando = '<div class="carregando carregando-p" role="status"><span class="spinner"></span></div>';

export async function telaPassagens() {
  const { precos } = await api.listar();
  const f = est.form, hoje = hojeIso();
  const campo = (k, rot) => `<label class="f f-aero"><span>${rot}</span><input id="f-${k}" name="${k}" value="${esc(f[k])}" placeholder="${k === 'de' ? 'POA' : 'Cidade ou código'}" autocapitalize="characters" autocomplete="off" maxlength="40" data-action="aero"><span class="f-dica" id="d-${k}"></span><span class="sugestoes" id="s-${k}"></span></label>`;
  return {
    html: `<div class="segmento segmento-2" role="radiogroup" aria-label="Quantas pessoas">${[1, 2].map((n) => `<button type="button" class="segmento-op" role="radio" aria-checked="${n === est.pessoas}" data-action="psg-pessoas" data-pessoas="${n}">${n} ${n > 1 ? 'pessoas' : 'pessoa'}</button>`).join('')}</div>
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
    <div id="p-alvos">${alvosHtml(precos)}</div>
    <section class="bloco"><h2>Promoções saindo de Porto Alegre</h2>
      <div class="segmento segmento-4" role="radiogroup" aria-label="Duração da viagem">${PERIODOS.map(([t, rot]) => `<button type="button" class="segmento-op" role="radio" aria-checked="${t === est.tipo}" data-action="promo-tipo" data-tipo="${t}">${rot}</button>`).join('')}</div>
      <div class="segmento segmento-2" role="radiogroup" aria-label="Destino">${[['br', 'Brasil'], ['ext', 'Exterior']].map(([o, rot]) => `<button type="button" class="segmento-op" role="radio" aria-checked="${o === est.onde}" data-action="promo-onde" data-onde="${o}">${rot}</button>`).join('')}</div>
      <div id="p-fer">${feriadoHtml()}</div>
      <div id="p-promos" aria-live="polite">${carregando}</div></section>`,
    depois(raiz) {
      const form = raiz.querySelector('#form-passagens');
      form.addEventListener('submit', (ev) => { ev.preventDefault(); buscar(raiz, form); });
      raiz.querySelector('#p-res').addEventListener('submit', (ev) => { ev.preventDefault(); criarAlvo(raiz, ev.target); });
      form.ida.addEventListener('change', () => { form.volta.min = form.ida.value || hoje; if (form.volta.value && form.volta.value < form.ida.value) form.volta.value = ''; marcar(); });
      const marcar = () => [form.ida, form.volta].forEach((i) => i.classList.toggle('sem-data', !i.value));
      form.volta.addEventListener('change', marcar);
      marcar();
      mostrarPromos(raiz);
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
  raiz.querySelector('#p-promos').innerHTML = carregando;
  mostrarPromos(raiz);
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
