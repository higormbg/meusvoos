// Página pública: a família acompanha os voos de uma viagem, sem login.
// O endereço é acompanhar.html#t=<token>: o token fica depois do #, então não vai para o GitHub;
// só a API do Apps Script recebe o token, e ela devolve apenas os trechos daquela viagem, sem
// nomes, localizador, assento ou anotações (api/Acompanhar.gs). Atualiza sozinha a cada 5 min.

import { CONFIG } from './config.js?v=1.20.2';
import { esc, icon, diaSemana, dataCurta, duracao } from './ui.js?v=1.20.2';
import { carregarAeroportos, enriquecer, marcarConexoes, paraGlobo } from './dados.js?v=1.20.2';
import { cartaoTrecho, horaEm, relogioAoVivo, aviaoDe } from './cartao.js?v=1.20.2';
import { criarGlobo } from './globo.js?v=1.20.2';
import { ligarLogos } from './logos.js?v=1.20.2';

const view = document.getElementById('view');
const token = new URLSearchParams(location.hash.slice(1)).get('t') || '';
let globo = null;
let relogio = null;
let ultima = 0;
let parado = false;

const aviso = (titulo, texto) => {
  view.innerHTML = `<div class="vazio">${icon('plane', 'ico ico-xl')}<h1>${esc(titulo)}</h1><p class="muted">${esc(texto)}</p></div>`;
};

/** Frase do momento: no ar, o próximo voo, ou pousaram. */
function resumo(trechos) {
  const agora = Date.now();
  const ok = trechos.filter((t) => t.conta);
  const noAr = ok.find((t) => t.emVoo || t.voandoPrevisto);
  if (noAr) {
    const chega = noAr.pousoPrev || 0;
    return `<b>${noAr.emVoo ? 'No ar agora' : 'Deve estar no ar agora'}</b>: ${esc(noAr.vooTxt)} ${esc(noAr.o.cidade)} → ${esc(noAr.d.cidade)}${chega ? `, chega por volta das ${esc(horaEm(chega, noAr.d))} (hora de ${esc(noAr.d.cidade)})` : ''}.`;
  }
  const prox = ok.find((t) => !t.passou);
  const ult = [...ok].reverse().find((t) => t.passou);
  if (ult && ult.realArr && agora - ult.realArr < 12 * 3600e3) {
    return `<b>Pousou em ${esc(ult.d.cidade)}</b> ${ult.aproxArr ? 'por volta das' : 'às'} ${esc(horaEm(ult.realArr, ult.d))} (hora local).${prox ? ` Próximo voo: ${esc(diaSemana(prox.data))}, ${esc(prox.partida || '')} ${esc(prox.o.cidade)} → ${esc(prox.d.cidade)}.` : ''}`;
  }
  if (prox) {
    const h = prox.depUtc ? (prox.depUtc - agora) / 3600e3 : null;
    const quando = h !== null && h > 0 && h < 48 ? `em ${duracao(Math.round(h * 60))}` : `${diaSemana(prox.data)}, ${dataCurta(prox.data)}${prox.partida ? ` às ${prox.partida}` : ''}`;
    return `<b>Próximo voo</b> ${esc(quando)}: ${esc(prox.vooTxt)} ${esc(prox.o.cidade)} → ${esc(prox.d.cidade)}.`;
  }
  return '<b>Viagem concluída.</b> Todos os voos já pousaram.';
}

async function carregar() {
  if (!/^[a-f0-9]{32}$/.test(token)) { aviso('Link incompleto', 'Peça o link de novo para quem está viajando.'); return; }
  if (!CONFIG.API_URL) { aviso('Indisponível', 'Esta página não está ligada a uma API.'); return; }
  let r;
  try {
    const res = await fetch(`${CONFIG.API_URL}?acomp=${encodeURIComponent(token)}`, { cache: 'no-store', redirect: 'follow' });
    r = await res.json();
  } catch {
    if (!ultima) aviso('Sem conexão', 'Não deu para buscar os voos agora. Tente de novo em instantes.');
    return;
  }
  if (!r || !r.ok) {
    // Link expirado ou desativado: para de perguntar (cada tentativa errada conta no alerta de segurança).
    if (r && r.error === 'NOT_FOUND') parado = true;
    aviso((r && r.titulo) || 'Link indisponível', (r && r.message) || 'Este link expirou ou foi desativado.');
    return;
  }
  await carregarAeroportos();
  const trechos = r.result.trechos.map((t) => enriquecer(t)).filter((t) => t.o && t.d)
    .sort((a, b) => (a.depUtc || 0) - (b.depUtc || 0));
  marcarConexoes([{ trechos }]);
  ultima = Date.now();
  const titulo = r.result.titulo || 'Viagem';
  const g = paraGlobo(trechos);
  const noAr = trechos.find((t) => t.emVoo || t.voandoPrevisto);
  const proximo = trechos.find((t) => t.conta && !t.passou);
  const atual = proximo || trechos[trechos.length - 1];
  view.innerHTML = `
    <header class="pub-cab"><span class="muted">Acompanhe a viagem</span><h1>${esc(titulo)}</h1></header>
    <p class="pub-resumo">${resumo(trechos)}</p>
    ${g.rotas.length ? '<div class="globo-caixa globo-mini"><canvas id="globo" class="globo" aria-label="Mapa com as rotas da viagem"></canvas></div>' : ''}
    <section class="bloco">${trechos.map((t) => cartaoTrecho(t, t === atual, { link: false })).join('')}</section>
    <p class="fine muted pub-pe">Horários locais de cada aeroporto. Atualizado às ${esc(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}; a página se atualiza sozinha a cada 5 minutos. Dados da API de voos podem atrasar alguns minutos. Avião em tempo real: <a href="https://adsb.fi/" target="_blank" rel="noopener">adsb.fi</a>. Link válido até ${esc(new Date(r.result.ate).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace(/\.$/, ''))}.</p>`;
  view.querySelectorAll('[data-w]').forEach((el) => { el.style.width = `${Math.max(2, Number(el.dataset.w))}%`; });
  if (globo) { globo.destruir(); globo = null; }
  const c = view.querySelector('#globo');
  if (c) {
    const destaque = new Set(trechos.filter((t) => t.conta && !t.passou).map((t) => [t.origem, t.destino].sort().join('-')));
    g.rotas = g.rotas.map((x) => ({ ...x, destaque: destaque.has([x.a.iata, x.b.iata].sort().join('-')) }));
    globo = criarGlobo(c, { ...g, aviao: aviaoDe(noAr), foco: noAr ? [noAr.o, noAr.d] : atual ? [atual.o, atual.d] : null });
  }
  if (relogio) clearInterval(relogio);
  relogio = relogioAoVivo(view, trechos);
}

ligarLogos();
carregar();
setInterval(() => { if (!document.hidden && !parado) carregar(); }, 5 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !parado && Date.now() - ultima > 2 * 60000) carregar(); });
