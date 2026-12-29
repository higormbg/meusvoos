// Cartão de um trecho de voo (Próximos, Voo e a página pública de acompanhamento).

import { esc, icon, dataCurta, diaSemana, duracao, num } from './ui.js?v=1.23.0';
import { STATUS, difFuso, progressoVoo, posicaoEstimada, talvezNoAr, receberPosicao, chegadaViva, pousando } from './dados.js?v=1.23.0';
import { logoCia } from './logos.js?v=1.23.0';

export const pill = (status) => {
  const s = STATUS[status] || STATUS.programado;
  return `<span class="pill pill-${s.cls}">${esc(s.txt)}</span>`;
};

export const badge = (v) => logoCia(v.cia);

export const hora = (t) => esc(t || '--:--');
/** Instante UTC (ms) na hora local de um aeroporto: "13:58". */
export const horaEm = (ms, a) => (ms ? new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: (a && a.tz) || undefined }) : '');
/** "+12 min", "−7 min", "no horário" (até 5 min). */
export const difTxt = (min) => (min === null || min === undefined ? '' : Math.abs(min) < 5 ? 'no horário' : min > 0 ? `${duracao(min)} de atraso` : `${duracao(-min)} adiantado`);

/** Depois do pouso: a esteira, ou o que fazer enquanto ela não aparece. `publico`: página da família. */
export function bagagemTxt(v, publico = false, agora = Date.now()) {
  if (!v.desembarque) return '';
  const onde = v.api_terminal_chegada ? ` do terminal ${v.api_terminal_chegada}` : '';
  if (v.segue) return publico ? 'Em conexão para o próximo voo.' : `${v.api_esteira && v.mala.nivel !== 'direto' ? `Esteira ${v.api_esteira}. ` : ''}${v.mala.txt}${v.mala.onde ? ` ${v.mala.onde}` : ''}`;
  if (v.api_esteira) return `Bagagem na esteira ${v.api_esteira}${onde ? `,${onde.replace(' do', '')}` : ''}.`;
  if (publico) return 'Agora é a hora de pegar a bagagem.';
  return agora - v.realArr < 40 * 60000 ? `Esteira ainda não divulgada. Vá para a área de bagagens${onde}; o app segue conferindo.`
    : `A esteira não foi divulgada. Procure a área de bagagens${onde} e confira os painéis.`;
}

/** Linha ao vivo do cartão: no ar (com progresso) ou recém-pousado (com esteira). */
export function aoVivoHtml(v, publico = false) {
  if (v.emVoo || v.voandoPrevisto) {
    const pr = progressoVoo(v);
    const chega = Math.max(0, chegadaViva(v) - Date.now());
    const inicio = v.emVoo ? `<b>No ar</b> · ${v.decolouTxt} ${esc(horaEm(v.realDep, v.o))}` : v.visto ? '<b>No ar</b> · avião localizado' : '<b>Deve estar no ar</b> · pelo horário (a API não respondeu)';
    return `<div class="ao-vivo" data-id="${esc(v.id)}"><span class="pulso" aria-hidden="true"></span><span>${inicio}${pousando(v) ? ' · pousando' : chega ? ` · chega em ${esc(duracao(Math.round(chega / 60000)))}` : ''}${pr ? ` · faltam ${num(pr.falta)} km` : ''}</span>${pr ? `<span class="progresso"><span data-w="${Math.round(pr.frac * 100)}"></span></span>` : ''}</div>`;
  }
  if (v.realArr && Date.now() - v.realArr < 12 * 3600e3) {
    return `<div class="ao-vivo is-pousou">${icon('plane', 'ico ico-sm')}<span><b>Pousou ${v.aproxArr ? 'por volta de ' : ''}${esc(horaEm(v.realArr, v.d))}</b>${v.aproxArr ? '' : ` (${esc(difTxt(v.atrasoChegada))})`}${v.api_esteira && !bagagemTxt(v, publico) ? ` · esteira ${esc(v.api_esteira)}` : ''}${v.api_portao_chegada ? ` · portão ${esc(v.api_portao_chegada)}` : ''}</span>${bagagemTxt(v, publico) ? `<span class="bagagem">${icon('bag', 'ico ico-sm')}<span>${esc(bagagemTxt(v, publico))}</span></span>` : ''}</div>`;
  }
  return '';
}

/** `link`: false na página pública (o cartão não abre o detalhe). */
export function cartaoTrecho(v, grande = false, { link = true } = {}) {
  const cancelado = v.status === 'cancelado';
  const portao = [v.api_terminal && `Terminal ${v.api_terminal}`, v.api_portao && `Portão ${v.api_portao}`].filter(Boolean).join(' · ');
  const tag = link ? 'a' : 'div';
  return `<${tag} class="trecho ${grande ? 'trecho-grande' : ''} ${cancelado ? 'is-cancelado' : ''}"${link ? ` href="#/voo/${encodeURIComponent(v.id)}"` : ''}>
    <div class="trecho-cab">${badge(v)}<span><b>${esc(v.vooTxt)}</b> · ${esc(v.ciaNome)}</span><span class="trecho-data">${esc(diaSemana(v.data))}, ${esc(dataCurta(v.data))}</span></div>
    <div class="trecho-rota">
      <div><span class="iata">${esc(v.origem)}</span><span class="cidade">${esc(v.o ? v.o.cidade : '')}</span><span class="horario ${cancelado ? 'riscado' : ''}">${hora(v.partida)}</span></div>
      <div class="trecho-linha"><span>${esc(v.dur ? duracao(v.dur, v.durAprox) : '')}</span>${icon('plane', 'ico aviao')}</div>
      <div class="dir"><span class="iata">${esc(v.destino)}</span><span class="cidade">${esc(v.d ? v.d.cidade : '')}</span><span class="horario ${cancelado ? 'riscado' : ''}">${hora(v.chegada)}${Number(v.dias) ? `<sup>+${esc(v.dias)}</sup>` : ''}</span></div>
    </div>
    ${aoVivoHtml(v, !link) || (talvezNoAr(v) ? `<div class="ao-vivo" data-id="${esc(v.id)}" hidden></div>` : '')}
    <div class="trecho-pe">${pill(v.status)}${v.fusoDif && v.d ? `<span class="muted" title="Horários locais de cada aeroporto">${esc(v.d.cidade)}: ${esc(difFuso(v.fusoDif))}</span>` : ''}${portao ? `<span class="muted">${esc(portao)}</span>` : ''}${v.api_partida && v.status === 'atrasado' ? `<span class="muted">Nova partida ${esc(v.api_partida)}</span>` : ''}</div>
  </${tag}>`;
}

/** Atualiza a linha "No ar" dos cartões a cada minuto: o avião estimado anda e o "chega em" diminui. */
export function atualizarAoVivo(raiz, lista) {
  raiz.querySelectorAll('.ao-vivo[data-id]').forEach((el) => {
    const v = lista.find((x) => x.id === el.dataset.id);
    const novo = v ? aoVivoHtml({ ...v, pos: posicaoEstimada(v, Date.now()) }) : '';
    if (!novo) return;
    const t = document.createElement('template');
    t.innerHTML = novo;
    const n = t.content.firstElementChild;
    const p = v.visto && el.parentElement ? el.parentElement.querySelector('.trecho-pe .pill') : null;
    if (p) p.outerHTML = pill(v.status);
    n.querySelectorAll('[data-w]').forEach((e) => { e.style.width = `${Math.max(2, Number(e.dataset.w))}%`; });
    el.replaceWith(n);
  });
}

/**
 * Liga o relógio de 1 minuto (devolve o id do intervalo, ou null se nada puder estar no ar).
 * buscar(id): pede a posição real do avião; aoMudar(v): a tela atualiza o que mais mostra dele.
 */
export function relogioAoVivo(raiz, lista, { buscar = null, aoMudar = null } = {}) {
  const vivos = lista.filter((v) => v.emVoo || v.voandoPrevisto || (buscar && talvezNoAr(v)));
  if (!vivos.length) return null;
  const passo = async () => {
    if (document.hidden || !raiz.isConnected) return;
    atualizarAoVivo(raiz, lista);
    if (!buscar) return;
    for (const v of vivos) {
      let p = null;
      try { p = await buscar(v.id); } catch { /* sem posição agora: segue a estimada */ }
      if (!raiz.isConnected) return;
      if (receberPosicao(v, p)) { atualizarAoVivo(raiz, lista); window.dispatchEvent(new Event('mv-posicao')); if (aoMudar) aoMudar(v); }
    }
  };
  if (buscar) passo();
  return setInterval(passo, 60000);
}

/** Função de posição para o globo e o mapa (recalculada a cada desenho). */
export const aviaoDe = (v) => (v && (v.emVoo || v.voandoPrevisto || talvezNoAr(v)) ? () => posicaoEstimada(v, Date.now()) : null);
