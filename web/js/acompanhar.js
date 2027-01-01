// Página pública: a família acompanha os voos de uma viagem, sem login.
// O endereço é acompanhar.html#t=<token>: o token fica depois do #, então não vai para o GitHub;
// só a API do Apps Script recebe o token, e ela devolve apenas os trechos daquela viagem, sem
// nomes, localizador, assento ou anotações (api/Acompanhar.gs). Atualiza sozinha a cada 5 min.

import { CONFIG } from './config.js?v=1.24.1';
import { esc, icon, diaSemana, dataCurta, duracao } from './ui.js?v=1.24.1';
import { carregarAeroportos, enriquecer, marcarConexoes, paraGlobo, talvezNoAr, chegadaViva } from './dados.js?v=1.24.1';
import { token, valido, pedirVoos, primeira } from './acomp-ja.js?v=1.24.1';
import { cartaoTrecho, horaEm, relogioAoVivo, aviaoDe } from './cartao.js?v=1.24.1';
import { criarGlobo, carregarTerra } from './globo.js?v=1.24.1';
import { ligarLogos } from './logos.js?v=1.24.1';

const view = document.getElementById('view');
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
    const chega = chegadaViva(noAr);
    return `<b>${noAr.emVoo || noAr.visto ? 'No ar agora' : 'Deve estar no ar agora'}</b>: ${esc(noAr.vooTxt)} ${esc(noAr.o.cidade)} → ${esc(noAr.d.cidade)}${chega ? `, chega por volta das ${esc(horaEm(chega, noAr.d))} (hora de ${esc(noAr.d.cidade)})` : ''}.`;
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

// Última resposta, guardada no aparelho de quem acompanha: reabrir o link mostra os voos na hora,
// com o horário da informação, enquanto a nova chega. Some quando o link acaba.
const GUARDA = `mv-acomp-${token.slice(0, 8)}`;
const guardada = () => { try { const g = JSON.parse(localStorage.getItem(GUARDA)); return g && Date.now() - g.em < 6 * 3600e3 ? g : null; } catch { return null; } };
const guardar = (r) => { try { if (r) localStorage.setItem(GUARDA, JSON.stringify({ em: Date.now(), r })); else localStorage.removeItem(GUARDA); } catch { /* sem espaço ou privado: segue sem */ } };

let primeiraVez = primeira;
async function carregar() {
  if (!valido) { aviso('Link incompleto', 'Peça o link de novo para quem está viajando.'); return; }
  if (!CONFIG.API_URL) { aviso('Indisponível', 'Esta página não está ligada a uma API.'); return; }
  let r;
  try {
    const pedido = primeiraVez || pedirVoos();
    primeiraVez = null;
    r = await pedido;
  } catch {
    if (!mostrado) aviso('Sem conexão', 'Não deu para buscar os voos agora. Tente de novo em instantes.');
    return;
  }
  if (!r || !r.ok) {
    // Link expirado ou desativado: para de perguntar (cada tentativa errada conta no alerta de segurança).
    if (r && r.error === 'NOT_FOUND') { parado = true; guardar(null); }
    else if (mostrado) return; // tropeço da API com os voos já na tela: fica o que tem
    if (globo) { globo.destruir(); globo = null; }
    aviso((r && r.titulo) || 'Link indisponível', (r && r.message) || 'Este link expirou ou foi desativado.');
    return;
  }
  guardar(r);
  ultima = Date.now();
  await mostrar(r, Date.now());
}

let mostrado = '';
async function mostrar(r, em) {
  await carregarAeroportos();
  const trechos = r.result.trechos.map((t) => enriquecer(t)).filter((t) => t.o && t.d)
    .sort((a, b) => (a.depUtc || 0) - (b.depUtc || 0));
  marcarConexoes([{ trechos }]);
  const hora = new Date(em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  // Nada mudou desde o que está na tela: só acerta a hora (o mapa nem pisca).
  const igual = JSON.stringify([r.result.titulo, r.result.ate, trechos.map((t) => [t.id, t.status, t.passou, t.desembarque, t.api_checado, t.api_portao, t.api_partida, t.api_chegada, t.real_partida, t.real_chegada, t.api_esteira, t.emVoo, t.voandoPrevisto, talvezNoAr(t)])]);
  if (mostrado === igual) { const h = view.querySelector('#hora'); if (h) h.textContent = hora; view.querySelector('.pub-resumo').innerHTML = resumo(trechos); return; }
  mostrado = igual;
  const titulo = r.result.titulo || 'Viagem';
  const g = paraGlobo(trechos);
  const noAr = trechos.find((t) => t.emVoo || t.voandoPrevisto) || trechos.find((t) => talvezNoAr(t));
  const proximo = trechos.find((t) => t.conta && !t.passou);
  const atual = proximo || trechos[trechos.length - 1];
  view.innerHTML = `
    <header class="pub-cab"><span class="muted">Acompanhe a viagem</span><h1>${esc(titulo)}</h1></header>
    <p class="pub-resumo">${resumo(trechos)}</p>
    ${g.rotas.length ? '<div class="globo-caixa globo-mini"><canvas id="globo" class="globo" aria-label="Mapa com as rotas da viagem"></canvas></div>' : ''}
    <section class="bloco">${trechos.map((t) => cartaoTrecho(t, t === atual, { link: false })).join('')}</section>
    <p class="fine muted pub-pe">Horários locais de cada aeroporto. Atualizado às <span id="hora">${esc(hora)}</span>; a página se atualiza sozinha a cada 5 minutos, e o avião, a cada minuto. Dados da API de voos podem atrasar alguns minutos. Avião em tempo real: <a href="https://adsb.fi/" target="_blank" rel="noopener">adsb.fi</a>. Link válido até ${esc(new Date(r.result.ate).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace(/\.$/, ''))}.</p>`;
  view.querySelectorAll('[data-w]').forEach((el) => { el.style.width = `${Math.max(2, Number(el.dataset.w))}%`; });
  if (globo) { globo.destruir(); globo = null; }
  const c = view.querySelector('#globo');
  if (c) {
    const destaque = new Set(trechos.filter((t) => t.conta && !t.passou).map((t) => [t.origem, t.destino].sort().join('-')));
    g.rotas = g.rotas.map((x) => ({ ...x, destaque: destaque.has([x.a.iata, x.b.iata].sort().join('-')) }));
    globo = criarGlobo(c, { ...g, aviao: aviaoDe(noAr), foco: noAr ? [noAr.o, noAr.d] : atual ? [atual.o, atual.d] : null });
  }
  if (relogio) clearInterval(relogio);
  relogio = relogioAoVivo(view, trechos, { buscar: posicao, aoMudar: () => { view.querySelector('.pub-resumo').innerHTML = resumo(trechos); } });
}

/** Posição ao vivo, à parte dos voos: uma consulta por minuto serve a todos os trechos. */
let pos = null;
function posicao(id) {
  if (!pos || Date.now() - pos.em > 50000) pos = { em: Date.now(), p: pedirVoos('&pos=1') };
  return pos.p.then((r) => (r && r.ok ? r.pos[id] : null));
}

ligarLogos();
if (valido) { carregarAeroportos().catch(() => { /* mostrar() tenta de novo */ }); carregarTerra().catch(() => { /* o globo tenta de novo */ }); }
const antes = valido && guardada();
if (antes) mostrar(antes.r, antes.em).catch(() => { /* a nova já vem */ }).then(carregar); else carregar();
setInterval(() => { if (!document.hidden && !parado) carregar(); }, 5 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !parado && Date.now() - ultima > 2 * 60000) carregar(); });
