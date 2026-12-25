// Câmbio da viagem: quanto está a moeda do destino, o intervalo dos últimos 30 dias e o aviso de queda.

import { esc, icon } from './ui.js?v=1.13.0';
import { api } from './api.js?v=1.13.0';

const EURO = 'AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK MC SM VA ME XK';
const MOEDAS = { US: 'USD', PR: 'USD', EC: 'USD', PA: 'USD', SV: 'USD', AR: 'ARS', CL: 'CLP', UY: 'UYU', PY: 'PYG', PE: 'PEN', CO: 'COP', MX: 'MXN', BO: 'BOB', DO: 'DOP', CR: 'CRC', GB: 'GBP', CH: 'CHF', CA: 'CAD', JP: 'JPY', AU: 'AUD', NZ: 'NZD', ZA: 'ZAR', TR: 'TRY', AE: 'AED' };
const NOMES = { EUR: 'Euro', USD: 'Dólar', GBP: 'Libra', CHF: 'Franco suíço', CAD: 'Dólar canadense', ARS: 'Peso argentino', CLP: 'Peso chileno', UYU: 'Peso uruguaio' };

export const moedaDe = (pais) => (EURO.split(' ').includes(pais) ? 'EUR' : MOEDAS[pais] || '');

/** Moeda da viagem: a do primeiro lugar no exterior onde se fica (ou aonde se chega). */
export function moedaViagem(vg) {
  const ok = vg.trechos.filter((t) => t.conta && t.d);
  const paradas = new Set([...(vg.stopovers || []), ...(vg.paradas || [])]);
  const t = ok.find((x) => paradas.has(x.d.cidade) && moedaDe(x.d.pais)) || ok.find((x) => moedaDe(x.d.pais));
  return t ? moedaDe(t.d.pais) : '';
}

const reais = (n) => `R$\u00a0${Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function cambioHtml(c, alvo, ate) {
  const nome = NOMES[c.moeda] || c.moeda, dia = c.data ? `${c.data.slice(8, 10)}/${c.data.slice(5, 7)}` : '';
  // Moeda que vale centavos: mais claro ao contrário (R$ 1 = 160 pesos), e aviso não faz sentido.
  if (c.hoje < 0.5) return `<div class="clima-cab"><b>${esc(nome)}</b><span class="muted">${esc(dia)}</span></div><p class="cambio-valor"><b>R$ 1 = ${Math.round(1 / c.hoje).toLocaleString('pt-BR')} ${esc(c.moeda)}</b></p><p class="fine muted">Cotação comercial.</p>`;
  const perto = c.max > c.min ? (c.hoje - c.min) / (c.max - c.min) : 0.5;
  return `<div class="clima-cab"><b>${esc(nome)}</b><span class="muted">${esc(dia)}</span></div>
    <p class="cambio-valor"><b>${reais(c.hoje)}</b> <span class="muted">${perto <= 0.15 ? 'perto do menor' : perto >= 0.85 ? 'perto do maior' : 'no meio'} dos últimos 30 dias (${reais(c.min)} a ${reais(c.max)})</span></p>
    ${alvo ? `<p class="cambio-alvo"><span>${icon('bell', 'ico ico-sm')} Aviso em <b>${reais(alvo.max)}</b></span><button class="btn-ico" type="button" data-cambio="excluir" aria-label="Apagar aviso de câmbio">${icon('trash')}</button></p>`
    : `<details><summary>Avisar se baixar</summary><form class="form cambio-form" novalidate><label class="f"><span>Avisar quando chegar a (R$)</span><input name="max" inputmode="decimal" value="${(Math.floor(c.hoje * 0.97 * 20) / 20).toFixed(2).replace('.', ',')}"></label><p class="erro" role="alert" hidden></p><button class="btn" type="submit">${icon('bell')} Criar aviso</button></form></details>`}
    <p class="fine muted">Cotação comercial, por <a class="fonte" href="https://frankfurter.dev/" target="_blank" rel="noopener">Frankfurter</a>. No cartão e na casa de câmbio entram imposto e margem.</p>`;
}

/** Preenche o bloco #cambio (sem travar a tela; se a cotação falhar, não mostra nada). */
export async function ligarCambio(raiz, moeda, ate) {
  const el = raiz.querySelector('#cambio');
  if (!el || !moeda) return;
  let c;
  try { c = await api.cambio('ver', { moeda }); } catch { return; }
  const mostrar = async () => {
    const lista = (await api.listar()).cambio || [];
    el.innerHTML = cambioHtml(c, lista.find((x) => x.moeda === moeda), ate);
    el.hidden = false;
  };
  if (!el.isConnected) return;
  await mostrar();
  el.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const erro = el.querySelector('.erro'), botao = el.querySelector('[type=submit]'), max = Number(ev.target.max.value.trim().replace(',', '.'));
    if (!(max > 0)) { erro.textContent = 'Informe um valor, por exemplo 5,80.'; erro.hidden = false; return; }
    botao.disabled = true;
    try { await api.cambio('salvar', { moeda, max, ate }); await mostrar(); } catch (e) { erro.textContent = e.message; erro.hidden = false; botao.disabled = false; }
  });
  el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-cambio="excluir"]');
    if (!b) return;
    b.disabled = true;
    try { await api.cambio('excluir', { moeda }); await mostrar(); } catch { b.disabled = false; }
  });
}
