// Clima no destino da viagem, pelo Open-Meteo (grátis, sem chave, uso não comercial, licença
// CC BY 4.0). Só vão para o Open-Meteo a coordenada da cidade e as datas, nada sobre quem viaja.
//   Faltando até 16 dias: previsão de cada dia da viagem.
//   Antes disso: como costuma ser nesses mesmos dias, pela média dos 3 anos anteriores.
// As respostas ficam guardadas no aparelho (previsão por 3 h, clima típico por 30 dias).

import { esc } from './ui.js?v=1.15.0';

const PREVISAO = 'https://api.open-meteo.com/v1/forecast';
const HISTORICO = 'https://archive-api.open-meteo.com/v1/archive';
const DIAS_PREVISAO = 16;
const CHAVE = 'mv_clima';
const VALIDADE = { previsao: 3 * 3600e3, tipico: 30 * 86400e3 };

/** Código de tempo da OMS (WMO) → [emoji, descrição]. */
export function tempoDe(codigo) {
  const c = Number(codigo);
  if (c === 0) return ['☀️', 'Céu limpo'];
  if (c === 1) return ['🌤️', 'Quase limpo'];
  if (c === 2) return ['⛅', 'Parcialmente nublado'];
  if (c === 3) return ['☁️', 'Nublado'];
  if (c === 45 || c === 48) return ['🌫️', 'Neblina'];
  if (c >= 51 && c <= 57) return ['🌦️', 'Garoa'];
  if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return ['🌧️', c === 65 || c === 82 ? 'Chuva forte' : 'Chuva'];
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return ['❄️', 'Neve'];
  if (c >= 95) return ['⛈️', 'Tempestade'];
  return ['🌡️', ''];
}

const isoDia = (d) => d.toISOString().slice(0, 10);
const somar = (iso, dias) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + dias); return isoDia(d); };
const menosAnos = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() - n); return isoDia(d); };
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

/**
 * O que buscar para a estadia [inicio, fim] (datas locais), vista no dia `hoje`:
 * { tipo: 'previsao', de, ate } | { tipo: 'tipico', anos: [{de, ate}] } | null (já passou).
 */
export function planoClima(inicio, fim, hoje) {
  if (!inicio || !fim || fim < hoje) return null;
  const limite = somar(hoje, DIAS_PREVISAO - 1);
  if (inicio <= limite) return { tipo: 'previsao', de: inicio < hoje ? hoje : inicio, ate: fim > limite ? limite : fim };
  // Até 21 dias de estadia (viagem longa: mostra o começo).
  const ate = diasEntre(inicio, fim) > 20 ? somar(inicio, 20) : fim;
  return { tipo: 'tipico', anos: [1, 2, 3].map((n) => ({ de: menosAnos(inicio, n), ate: menosAnos(ate, n) })) };
}

/** Resume os dias de anos anteriores: máxima e mínima médias, dias com chuva e o tempo mais comum. */
export function resumirTipico(series) {
  const max = [], min = [], cod = new Map();
  let chuva = 0, dias = 0;
  series.forEach((s) => {
    const d = (s && s.daily) || {};
    (d.time || []).forEach((_, i) => {
      if (d.temperature_2m_max[i] === null || d.temperature_2m_min[i] === null) return;
      dias += 1;
      max.push(d.temperature_2m_max[i]); min.push(d.temperature_2m_min[i]);
      if ((d.precipitation_sum[i] || 0) >= 1) chuva += 1;
      // Agrupa os códigos parecidos para achar o tempo mais comum.
      const c = Number(d.weather_code[i]);
      const g = c <= 1 ? 0 : c <= 3 ? 2 : c <= 48 ? 45 : c <= 67 || (c >= 80 && c <= 82) ? 61 : c <= 86 ? 71 : 95;
      cod.set(g, (cod.get(g) || 0) + 1);
    });
  });
  if (!dias) return null;
  const media = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const comum = [...cod.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return { max: Math.round(media(max)), min: Math.round(media(min)), chuvaPct: Math.round((chuva / dias) * 100), codigo: comum, dias };
}

function lerCache() { try { return JSON.parse(localStorage.getItem(CHAVE) || '{}') || {}; } catch { return {}; } }
function gravarCache(c) {
  const agora = Date.now();
  Object.keys(c).forEach((k) => { if (agora - c[k].t > 60 * 86400e3) delete c[k]; });
  try { localStorage.setItem(CHAVE, JSON.stringify(c)); } catch { /* sem espaço: segue sem guardar */ }
}

async function buscar(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`clima ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

/** Busca (ou tira do cache) o clima da estadia. Devolve null se não houver o que mostrar. */
export async function climaEstadia({ lat, lon, inicio, fim }, hoje = isoDia(new Date())) {
  const plano = planoClima(inicio, fim, hoje);
  if (!plano || lat === undefined || lon === undefined) return null;
  const chave = `${Number(lat).toFixed(2)},${Number(lon).toFixed(2)},${inicio},${fim},${plano.tipo}`;
  const cache = lerCache();
  const salvo = cache[chave];
  if (salvo && Date.now() - salvo.t < VALIDADE[plano.tipo]) return salvo.d;
  const pos = `latitude=${Number(lat).toFixed(3)}&longitude=${Number(lon).toFixed(3)}&timezone=auto`;
  let dados;
  if (plano.tipo === 'previsao') {
    const j = await buscar(`${PREVISAO}?${pos}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&start_date=${plano.de}&end_date=${plano.ate}`);
    const d = j.daily || {};
    dados = { tipo: 'previsao', ate: plano.ate, fimViagem: fim, dias: (d.time || []).map((dia, i) => ({ dia, max: d.temperature_2m_max[i], min: d.temperature_2m_min[i], chuva: d.precipitation_probability_max ? d.precipitation_probability_max[i] : null, codigo: d.weather_code[i] })) };
  } else {
    const series = await Promise.all(plano.anos.map((a) => buscar(`${HISTORICO}?${pos}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum&start_date=${a.de}&end_date=${a.ate}`).catch(() => null)));
    const r = resumirTipico(series.filter(Boolean));
    dados = r ? { tipo: 'tipico', ...r, anos: plano.anos.map((a) => a.de.slice(0, 4)).sort() } : null;
  }
  cache[chave] = { t: Date.now(), d: dados };
  gravarCache(cache);
  return dados;
}

/**
 * Estadias de uma viagem: para cada cidade onde fica (paradas), a chegada e a saída.
 * vg: viagem de agruparViagens (trechos enriquecidos, com o/d).
 */
export function estadias(vg) {
  const ok = vg.trechos.filter((t) => t.conta && t.o && t.d);
  return [...(vg.stopovers || []), ...(vg.paradas || [])].slice(0, 3).map((cidade) => {
    const i = ok.findIndex((t) => t.d.cidade === cidade);
    if (i < 0) return null;
    const chega = ok[i];
    const chegaDia = somar(chega.data, Number(chega.dias) || 0);
    const sai = ok.slice(i + 1).find((t) => t.o.cidade === cidade);
    return { cidade, lat: chega.d.lat, lon: chega.d.lon, inicio: chegaDia, fim: sai ? sai.data : (vg.fim > chegaDia ? vg.fim : chegaDia) };
  }).filter(Boolean);
}

const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const graus = (n) => (n === null || n === undefined ? '–' : `${Math.round(n)}°`);
const dataTxt = (iso) => `${Number(iso.slice(8, 10))}/${iso.slice(5, 7)}`;

/** HTML do clima de uma estadia (já buscado). */
export function climaHtml(est, dados) {
  if (!dados) return '';
  const fonte = '<a class="fonte" href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>';
  if (dados.tipo === 'previsao') {
    const dias = dados.dias.filter((d) => d.max !== null);
    if (!dias.length) return '';
    const corte = dados.ate < dados.fimViagem ? ` · previsão até ${dataTxt(dados.ate)}` : '';
    return `<div class="clima-cab"><b>Clima em ${esc(est.cidade)}</b><span class="muted">previsão${corte}</span></div>
      <div class="clima-dias scroll">${dias.map((d) => {
        const [ico, txt] = tempoDe(d.codigo);
        const sem = DIAS_SEMANA[new Date(`${d.dia}T12:00:00Z`).getUTCDay()];
        return `<div class="clima-dia" title="${esc(txt)}"><span class="muted">${sem} ${dataTxt(d.dia)}</span><span class="clima-ico" aria-label="${esc(txt)}">${ico}</span><b>${graus(d.max)}</b><span class="muted">${graus(d.min)}</span>${d.chuva !== null && d.chuva !== undefined ? `<span class="clima-chuva">${Math.round(d.chuva)}%</span>` : ''}</div>`;
      }).join('')}</div>
      <p class="fine muted">Chance de chuva em %. Dados: ${fonte}.</p>`;
  }
  const [ico, txt] = tempoDe(dados.codigo);
  const anos = dados.anos.length > 1 ? `${dados.anos[0]} a ${dados.anos[dados.anos.length - 1]}` : dados.anos[0];
  return `<div class="clima-cab"><b>Clima em ${esc(est.cidade)}</b><span class="muted">${dataTxt(est.inicio)} a ${dataTxt(est.fim)}</span></div>
    <div class="clima-tipico"><span class="clima-ico grande" aria-hidden="true">${ico}</span><div><b>${graus(dados.max)} / ${graus(dados.min)}</b><span class="muted">${esc(txt)} · chuva em ${dados.chuvaPct}% dos dias</span></div></div>
    <p class="fine muted">Como costuma ser nesses dias (média de ${esc(anos)}). A previsão aparece 16 dias antes. Dados: ${fonte}.</p>`;
}

/** Preenche os blocos .clima[data-i] de uma tela com as estadias dadas (sem travar a tela). */
export function ligarClima(raiz, lista) {
  raiz.querySelectorAll('.clima[data-i]').forEach((el) => {
    const est = lista[Number(el.dataset.i)];
    if (!est) return;
    climaEstadia(est).then((dados) => {
      const html = climaHtml(est, dados);
      if (html && el.isConnected) { el.innerHTML = html; el.hidden = false; }
    }).catch(() => { /* sem internet ou serviço fora: não mostra nada */ });
  });
}
