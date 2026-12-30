// Casco do app: login, roteador e eventos. As telas ficam em telas.js.

import { CONFIG } from './config.js?v=1.24.0';
import { api, urlAcomp, versaoPublicada } from './api.js?v=1.24.0';
import { esc, icon, toast } from './ui.js?v=1.24.0';
import { carregarAeroportos } from './dados.js?v=1.24.0';
import { ligarLogos } from './logos.js?v=1.24.0';
import { telaPassagens, trocarVista, verMonitorado, trocarPromo, trocarOnde, excluirAlvo, comprei, pausar, quemVende, trocarPessoas, trocarFeriado, usarDatas } from './passagens.js?v=1.24.0';
import {
  telaProximos, telaHistorico, telaPassaporte, telaVoo, telaForm, telaMais, conferidoTxt, telaLista, telaRetro, telaMapa, telaAeronaves, icsDaViagem, limparTela, dicaAero, buscarVooNoForm, ligarPush, desligarPush, preencherDoHistorico, dicaNoVoo, aoMudarVoo, ajustarHorarios,
} from './telas.js?v=1.24.0';

// Não abre dentro de moldura de outro site (proteção contra clickjacking; o GitHub Pages não
// permite o cabeçalho frame-ancestors).
if (window.top !== window.self) {
  document.documentElement.textContent = '';
  throw new Error('Meus Voos não abre dentro de outra página.');
}

const $view = document.getElementById('view');
const $top = document.getElementById('topbar');
const $tabs = document.getElementById('tabbar');

(() => {
  const instalado = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  document.documentElement.classList.toggle('is-standalone', instalado);
})();

const ABAS = [
  { rota: 'proximos', txt: 'Próximos', ico: 'plane' },
  { rota: 'historico', txt: 'Histórico', ico: 'list' },
  { rota: 'passaporte', txt: 'Passaporte', ico: 'globe' },
  { rota: 'passagens', txt: 'Passagens', ico: 'ticket' },
  { rota: 'mais', txt: 'Mais', ico: 'more' },
];
const TITULOS = { proximos: 'Próximos', historico: 'Histórico', passaporte: 'Passaporte', passagens: 'Passagens', mais: 'Mais', voo: 'Voo', novo: 'Novo voo', editar: 'Editar voo', lista: 'Voos', retro: 'Retrospectiva', mapa: 'Mapa', aeronaves: 'Seus aviões' };
const SUB = ['voo', 'novo', 'editar', 'lista', 'retro', 'mapa', 'aeronaves'];

function rota() {
  const partes = (location.hash.replace(/^#\/?/, '') || 'proximos').split('/').map(decodeURIComponent);
  return { nome: partes[0] || 'proximos', arg: partes[1] || '', arg2: partes[2] || '', arg3: partes[3] || '', arg4: partes[4] || '' };
}

function barras(nome) {
  const sub = SUB.includes(nome);
  const aba = sub ? '' : nome;
  $top.classList.toggle('topbar-sub', sub);
  $top.innerHTML = sub
    ? `<a class="voltar" href="#/proximos" data-action="voltar">${icon('back')}<span>Voltar</span></a><h1 class="titulo">${esc(TITULOS[nome])}</h1><span class="lado"></span>`
    : `<h1 class="titulo">${esc(TITULOS[nome] || CONFIG.APP_NAME)}</h1>
    ${api.mode === 'demo' ? '<span class="demo-tag">demonstração</span>' : ''}
    ${['proximos', 'historico'].includes(nome) ? `<a class="btn-redondo" href="#/novo" aria-label="Adicionar voo">${icon('plus')}</a>` : ''}`;
  $tabs.innerHTML = ABAS.map((a) => `<a href="#/${a.rota}" class="aba ${a.rota === aba ? 'is-on' : ''}" ${a.rota === aba ? 'aria-current="page"' : ''}>${icon(a.ico)}<span>${a.txt}</span></a>`).join('');
}

let buscaAtual = '';
let renderId = 0;

async function render() {
  if (!api.isAuthenticated()) { telaLogin(); return; }
  document.body.classList.remove('is-login');
  document.body.classList.toggle('is-mapa', rota().nome === 'mapa');
  const { nome, arg, arg2, arg3, arg4 } = rota();
  const meu = ++renderId;
  limparTela();
  barras(nome);
  if (!$view.firstElementChild || $view.dataset.rota !== nome) $view.innerHTML = '<div class="carregando" role="status"><span class="spinner"></span></div>';
  try {
    await carregarAeroportos();
    let t;
    if (nome === 'historico') t = await telaHistorico(arg || 'todos', buscaAtual);
    else if (nome === 'passaporte') t = await telaPassaporte(arg || 'todos', arg2);
    else if (nome === 'voo') t = await telaVoo(arg);
    else if (nome === 'novo') t = await telaForm('');
    else if (nome === 'editar') t = await telaForm(arg);
    else if (nome === 'passagens') t = await telaPassagens();
    else if (nome === 'mais') t = await telaMais();
    else if (nome === 'lista') t = await telaLista(arg, arg2, arg3 || 'todos', arg4);
    else if (nome === 'retro') t = await telaRetro(arg, arg2);
    else if (nome === 'mapa') t = await telaMapa();
    else if (nome === 'aeronaves') t = await telaAeronaves(arg || 'todos', arg2);
    else t = await telaProximos();
    if (meu !== renderId) return;
    $view.dataset.rota = nome;
    const volta = $top.querySelector('.voltar');
    if (volta && t.volta) volta.setAttribute('href', t.volta);
    $view.innerHTML = t.html;
    if (t.depois) t.depois($view);
    // Larguras de barras e progresso (CSP sem estilo inline: aplica pelo CSSOM).
    $view.querySelectorAll('[data-w]').forEach((el) => { if (!el.style.width) el.style.width = `${Math.max(2, Number(el.dataset.w))}%`; });
  } catch (e) {
    if (meu !== renderId) return;
    if (!api.isAuthenticated()) { telaLogin(); return; }
    $view.innerHTML = `<div class="vazio">${icon('alert', 'ico ico-xl')}<h1>Não deu para carregar</h1><p class="muted">${esc(e.message || 'Erro')}</p><button class="btn" data-action="recarregar">${icon('refresh')} Tentar de novo</button></div>`;
  }
}

function telaLogin() {
  limparTela();
  document.body.classList.remove('is-mapa');
  document.body.classList.add('is-login');
  $top.innerHTML = ''; $tabs.innerHTML = '';
  $view.innerHTML = `<div class="login">
    <div class="login-logo"><img src="assets/icons/icon-192.png" alt="" width="88" height="88"></div>
    <h1>${esc(CONFIG.APP_NAME)}</h1>
    <p class="muted">Seus voos, o histórico e os avisos de mudança, num lugar só.</p>
    ${CONFIG.MODE === 'demo'
    ? '<button class="btn btn-pri" data-action="entrar-demo">Ver a demonstração</button><p class="fine muted">Demonstração com voos fictícios.</p>'
    : `<div id="gsi"></div><p class="fine muted">${icon('lock', 'ico ico-sm')} Acesso restrito a usuários autorizados.</p>`}
    <p class="fine muted">v${esc(CONFIG.VERSION)} · Desenvolvido por: ${esc(CONFIG.AUTHOR)}</p></div>`;
  if (CONFIG.MODE === 'live') iniciarGoogle();
}

function iniciarGoogle() {
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client';
  s.async = true;
  s.onload = () => {
    window.google.accounts.id.initialize({
      client_id: CONFIG.GOOGLE_CLIENT_ID, ux_mode: 'popup',
      callback: async ({ credential }) => {
        $view.innerHTML = '<div class="carregando" role="status"><span class="spinner"></span>Entrando…</div>';
        try { await api.loginWithGoogle(credential); render(); } catch (e) { telaLogin(); toast(e.code === 'FORBIDDEN' ? 'Este e-mail não tem acesso.' : 'Não foi possível entrar.'); }
      },
    });
    window.google.accounts.id.renderButton(document.getElementById('gsi'), { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', locale: 'pt-BR' });
  };
  s.onerror = () => {
    const caixa = document.getElementById('gsi');
    if (caixa) caixa.innerHTML = '<p class="muted">Não deu para carregar o login do Google. Confira a conexão e abra de novo.</p>';
  };
  document.head.appendChild(s);
}

// ---------- Eventos (um ouvinte por tipo) ----------

/** Manda o link de acompanhamento pela folha de compartilhar do iPhone (ou copia). */
async function enviarAcomp(url, titulo) {
  const texto = `Acompanhe nossos voos${titulo ? ` para ${titulo}` : ''} (horários, atrasos e o avião no mapa):`;
  try {
    if (navigator.share) { await navigator.share({ title: 'Meus Voos', text: texto, url }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Link copiado. Mande para quem vai acompanhar.'); } catch { window.prompt('Copie o link:', url); }
}

const ACOES = {
  'entrar-demo': async () => { await api.loginDemo(); render(); },
  'versao-nova': async (el) => {
    el.disabled = true;
    const v = await versaoPublicada();
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration().catch(() => null) : null;
    if (!v) toast('Não deu para conferir agora. Confira a internet.');
    else if (v === CONFIG.VERSION) toast(`Você já está na versão mais nova (${v}).`);
    else {
      // O service worker baixa a versão nova e, quando assume, o app recarrega sozinho.
      toast(`Baixando a versão ${v}…`);
      if (reg) await reg.update().catch(() => {}); else location.reload();
    }
    el.disabled = false;
  },
  'atualizar-dados': async (el) => {
    el.disabled = true;
    try { await api.listar({ forcar: true }); toast('Dados atualizados.'); await render(); } catch (e) { toast(e.message || 'Não deu para atualizar agora.'); }
    el.disabled = false;
  },
  recarregar: async (el) => {
    el.disabled = true; el.classList.add('girando');
    try { await api.listar({ forcar: true }); await render(); toast('Atualizado agora.'); } catch (e) { el.disabled = false; el.classList.remove('girando'); toast(e.message || 'Não deu para atualizar.'); }
  },
  rolar: (el) => { const a = document.getElementById(el.dataset.alvo); if (a) a.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  voltar: (el, ev) => { if (history.length > 1) { ev.preventDefault(); history.back(); } },
  'quem-vende': (el) => quemVende($view, el),
  'preco-excluir': (el) => excluirAlvo($view, el),
  'preco-comprei': (el) => comprei($view, el),
  'preco-pausar': (el) => pausar($view, el),
  'promo-onde': (el) => trocarOnde($view, el),
  'promo-fer': (el) => trocarFeriado($view, el),
  'promo-datas': () => usarDatas($view),
  'psg-vista': (el) => trocarVista($view, el),
  'mon-ver': (el) => verMonitorado($view, el),
  'psg-pessoas': (el) => trocarPessoas($view, el),
  'promo-tipo': (el) => trocarPromo($view, el),
  tema: (el) => {
    window.mvTema.trocar(el.dataset.tema);
    el.parentElement.querySelectorAll('[data-tema]').forEach((b) => b.setAttribute('aria-checked', String(b === el)));
  },
  'mapa-fechar': (el, ev) => { if (history.length > 1) { ev.preventDefault(); history.back(); } },
  'buscar-voo': () => buscarVooNoForm($view),
  'escolher-aero': (el) => {
    const i = $view.querySelector(`#f-${el.dataset.campo}`);
    i.value = el.dataset.iata;
    dicaAero($view, el.dataset.campo);
    ajustarHorarios($view);
  },
  excluir: () => { const c = $view.querySelector('#confirmar'); c.hidden = false; c.scrollIntoView({ block: 'center', behavior: 'smooth' }); },
  'excluir-nao': () => { $view.querySelector('#confirmar').hidden = true; },
  'excluir-sim': async (el) => {
    el.disabled = true;
    try { await api.excluir(el.dataset.id); toast('Voo excluído.'); location.hash = el.dataset.volta || '#/historico'; } catch (e) { el.disabled = false; toast(e.message); }
  },
  verificar: async (el) => {
    el.disabled = true; el.textContent = 'Consultando…';
    try {
      const r = await api.verificar(el.dataset.id);
      const txt = r.mudancas && r.mudancas.length ? r.mudancas.join(' · ') : r.resumo || 'nada mudou no seu voo.';
      await render();
      // Fica escrito embaixo do botão: some rápido demais num aviso flutuante.
      const p = document.getElementById('consulta-res');
      if (p) { p.textContent = `${txt.charAt(0).toUpperCase()}${txt.slice(1)}${r.restam >= 0 ? ` Restam ${r.restam} consultas este mês.` : ''}`; p.hidden = false; }
    } catch (e) { toast(e.message); el.disabled = false; el.textContent = 'Consultar agora'; }
  },
  'push-ligar': async () => { try { await ligarPush(); toast('Avisos ligados.'); render(); } catch (e) { toast(e.message || 'Não deu para ligar os avisos.'); } },
  'push-desligar': async () => { await desligarPush(); toast('Avisos desligados.'); render(); },
  'push-teste': async () => { try { const r = await api.push('teste'); toast(r.enviados ? 'Teste enviado.' : 'Nenhum aparelho recebeu.'); } catch (e) { toast(e.message); } },
  'agenda-assinar': async (el) => {
    el.disabled = true;
    try { const l = await api.agenda(); location.href = l.webcal; } catch (e) { toast(e.message); } finally { el.disabled = false; }
  },
  'agenda-copiar': async () => {
    try {
      const l = await api.agenda();
      try { await navigator.clipboard.writeText(l.https); toast('Link da agenda copiado.'); } catch { window.prompt('Copie o link da agenda:', l.https); }
    } catch (e) { toast(e.message); }
  },
  'agenda-trocar': async () => {
    if (!window.confirm('Trocar o link da agenda? O link antigo para de funcionar e você precisa assinar de novo.')) return;
    try { await api.agenda(true); toast('Link trocado. Assine a agenda de novo.'); } catch (e) { toast(e.message); }
  },
  'relogio-copiar': async (el) => {
    try {
      const l = await api.relogio();
      const url = l[el.dataset.qual] || l.menu;
      try { await navigator.clipboard.writeText(url); toast('Endereço copiado. Cole no app Atalhos.'); } catch { window.prompt('Copie o endereço:', url); }
    } catch (e) { toast(e.message); }
  },
  'relogio-ver': async (el) => {
    const pre = $view.querySelector('#relogio-previa');
    el.disabled = true;
    try {
      const l = await api.relogio();
      const r = await fetch(l.proximo, { redirect: 'follow' });
      pre.textContent = await r.text();
      pre.hidden = false;
    } catch (e) { toast('Não deu para carregar a prévia.'); } finally { el.disabled = false; }
  },
  'relogio-trocar': async () => {
    if (!window.confirm('Trocar o endereço do relógio? O antigo para de funcionar e você cola o novo nos atalhos.')) return;
    try { await api.relogio(true); toast('Endereço trocado. Copie o novo para os atalhos.'); } catch (e) { toast(e.message); }
  },
  'viagem-ics': async (el) => { try { await icsDaViagem(el.dataset.id); } catch (e) { toast(e.message); } },
  'acomp-criar': async (el) => {
    el.disabled = true;
    try {
      const r = await api.acompLink(el.dataset.ids.split(',').filter(Boolean), el.dataset.titulo || '');
      await enviarAcomp(r.url, el.dataset.titulo);
      render();
    } catch (e) {
      el.disabled = false; toast(e.message);
      // Tela antiga de um voo que não existe mais: busca a lista e volta para Próximos.
      if (e.code === 'NOT_FOUND') { try { await api.listar({ forcar: true }); } catch { /* fica com a lista que tem */ } location.hash = '#/proximos'; }
    }
  },
  'acomp-copiar': async (el) => { await enviarAcomp(urlAcomp(el.dataset.token), ''); },
  'acomp-desligar': async (el) => {
    el.disabled = true;
    try { await api.acompDesligar(el.dataset.token); toast('Link desativado: ele parou de funcionar.'); render(); } catch (e) { el.disabled = false; toast(e.message); }
  },
  'seguranca-teste': async (el) => {
    el.disabled = true;
    try { const r = await api.segurancaTeste(); toast(`E-mail de teste enviado para ${r.para || 'o dono'}.`); render(); } catch (e) { el.disabled = false; toast(e.message); }
  },
  'backup-agora': async (el) => {
    el.disabled = true;
    try { await api.backupAgora(); toast('Backup feito.'); render(); } catch (e) { el.disabled = false; toast(e.message); }
  },
  'retro-compartilhar': async (el) => {
    const texto = el.dataset.texto;
    try {
      if (navigator.share) await navigator.share({ title: 'Meus Voos', text: texto });
      else { await navigator.clipboard.writeText(texto); toast('Resumo copiado.'); }
    } catch (e) { if (e && e.name !== 'AbortError') toast('Não deu para compartilhar.'); }
  },
  // Sair também desliga os avisos deste aparelho: ele deixa de estar ligado à conta.
  sair: async () => { if (api.mode === 'live') await desligarPush().catch(() => {}); await api.logout(); location.hash = '#/proximos'; render(); },
};

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el || el.tagName === 'INPUT') return;
  const fn = ACOES[el.dataset.action];
  if (fn) fn(el, ev);
});

let buscaTimer = null;
document.addEventListener('input', (ev) => {
  const el = ev.target;
  if (el.dataset.action === 'buscar') {
    buscaAtual = el.value;
    clearTimeout(buscaTimer);
    buscaTimer = setTimeout(render, 220);
  } else if (el.dataset.action === 'aero') {
    dicaAero($view, el.id.slice(2));
  } else if (el.dataset.action === 'voo-num') {
    dicaNoVoo($view);
    clearTimeout(buscaTimer);
    buscaTimer = setTimeout(() => preencherDoHistorico($view), 500);
  }
});
// Saiu do campo do voo ou escolheu a data: normaliza e busca sozinho.
document.addEventListener('change', (ev) => {
  const id = ev.target.id;
  if (id === 'f-voo' || id === 'f-data') aoMudarVoo($view);
  if (['f-data', 'f-partida', 'f-chegada', 'f-origem', 'f-destino'].includes(id)) ajustarHorarios($view);
  if (id === 'f-duracao') ev.target.dataset.auto = '';
});
// Itens que rolam a tela (números do Passaporte) também respondem ao Enter.
document.addEventListener('keydown', (ev) => {
  const el = ev.target.closest && ev.target.closest('[data-action][role="button"]');
  if (el && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); el.click(); }
});

window.addEventListener('hashchange', () => { if (rota().nome !== 'historico') buscaAtual = ''; render(); window.scrollTo(0, 0); });
ligarLogos();
api.onChange((t) => { if (t === 'data' || t === 'auth') render(); });

window.addEventListener('mv-conferido', () => { const el = document.querySelector('[data-conferido]'); if (el) el.textContent = conferidoTxt(); });

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // Versão nova publicada: o service worker novo assume e o app recarrega sozinho, a não ser
  // no meio de um cadastro (aí recarrega na próxima troca de tela).
  const jaTinha = !!navigator.serviceWorker.controller;
  let recarregar = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!jaTinha) return;
    if (['novo', 'editar'].includes(rota().nome)) recarregar = true; else location.reload();
  });
  window.addEventListener('hashchange', () => { if (recarregar) location.reload(); });
  navigator.serviceWorker.register('sw.js').catch(() => { /* segue sem offline */ });
}

render();
