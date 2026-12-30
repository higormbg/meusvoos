// Camada de dados. As telas só falam com este módulo.
// Modo 'demo': voos fictícios em memória. Modo 'live': API do Apps Script (POST text/plain +
// sessão assinada, mesmo esquema do Minhas Despesas). O app guarda a última lista no aparelho
// (só com sessão válida) para abrir rápido; quem decide acesso é sempre a API.

import { CONFIG } from './config.js?v=1.24.0';

const SESSION_KEY = 'mv_session';
const CACHE_KEY = 'mv_cache';
const DEMO = CONFIG.MODE === 'demo';
let demoLogado = false;
let demo = null;
let dados = null;
const ouvintes = new Set();
const emitir = (t) => ouvintes.forEach((f) => { try { f(t); } catch { /* tela trata */ } });

const ler = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const gravar = (k, v) => {
  try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* sem storage */ }
  if (k === SESSION_KEY) espelharSessao(v);
};
// O service worker não lê o localStorage: guarda a sessão também no Cache Storage, só para ele
// buscar o texto do aviso quando chega um push. Sai junto no logout.
function espelharSessao(v) {
  if (DEMO || !('caches' in self)) return;
  caches.open('mv-sessao').then((c) => (v ? c.put('./__sessao', new Response(JSON.stringify({ api: CONFIG.API_URL, s: v }))) : c.delete('./__sessao'))).catch(() => {});
}

function sessaoExpMs() {
  const tok = ler(SESSION_KEY);
  if (!tok) return 0;
  try { return Number(JSON.parse(atob(tok.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).exp) * 1000 || 0; } catch { return 0; }
}
const sessaoValida = () => sessaoExpMs() > Date.now();
function limparLocal() { gravar(SESSION_KEY, null); gravar(CACHE_KEY, null); dados = null; }
if (!DEMO && ler(SESSION_KEY) && !sessaoValida()) limparLocal();
else if (!DEMO && sessaoValida()) espelharSessao(ler(SESSION_KEY));

function erro(code, message) { const e = new Error(message); e.code = code; return e; }

async function request(action, params = {}, limiteMs = 30000) {
  if (!CONFIG.API_URL) throw erro('MISCONFIGURED', 'API_URL não configurada.');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), limiteMs);
  let data;
  try {
    // text/plain evita o preflight de CORS, que o Apps Script não trata.
    const res = await fetch(CONFIG.API_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow', signal: ctrl.signal,
      body: JSON.stringify({ action, params, session: ler(SESSION_KEY) }),
    });
    const txt = await res.text();
    try { data = JSON.parse(txt); } catch { throw erro('BAD_RESPONSE', 'Resposta inesperada do servidor. Tente de novo em instantes.'); }
  } catch (e) {
    if (e.code) throw e;
    if (e.name === 'AbortError') throw erro('TIMEOUT', 'O servidor não respondeu a tempo. Tente de novo.');
    throw erro('OFFLINE', 'Sem conexão com o servidor.');
  } finally { clearTimeout(timer); }
  if (data.ok && typeof data.session === 'string' && data.session.length < 2048) gravar(SESSION_KEY, data.session);
  if (!data.ok) {
    if (data.error === 'UNAUTHENTICATED' || data.error === 'FORBIDDEN') { limparLocal(); emitir('auth'); }
    throw erro(data.error, data.message || 'Erro na API');
  }
  return data.result;
}

function idNovo() {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Endereço da página pública de acompanhamento (o token vai depois do #: não chega ao GitHub). */
export const urlAcomp = (token) => `${new URL('acompanhar.html', location.href).href.split('#')[0]}#t=${encodeURIComponent(token)}`;

// Última vez que os dados vieram da API (mesmo sem nada novo). Mostrado em Mais › Sobre.
const CONFERIDO_KEY = 'mv_conferido';
function marcarConferido() {
  gravar(CONFERIDO_KEY, new Date().toISOString());
  window.dispatchEvent(new Event('mv-conferido'));
}
export const conferidoEm = () => ler(CONFERIDO_KEY) || '';

/** Versão que está publicada no site agora (lida do sw.js, sem passar pelo cache). '' se não deu. */
export async function versaoPublicada() {
  try {
    const r = await fetch('sw.js', { cache: 'no-store' });
    return (/VERSION = 'mv-([\d.]+)'/.exec(r.ok ? await r.text() : '') || [])[1] || '';
  } catch { return ''; }
}

/** Resumo curto do aparelho ("iPhone · Safari"), sem identificar a pessoa. */
export function aparelho(ua = navigator.userAgent, instalado = globalThis.matchMedia?.('(display-mode: standalone)')?.matches) {
  const so = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'outro sistema';
  const nav = /WhatsApp/.test(ua) ? 'WhatsApp' : /Instagram/.test(ua) ? 'Instagram' : /FBAN|FBAV/.test(ua) ? 'Facebook'
    : /EdgA?\/|EdgiOS/.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /FxiOS|Firefox\//.test(ua) ? 'Firefox'
      : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'navegador';
  return `${so} · ${nav}${instalado ? ' (app instalado)' : ''}`;
}

const rotas = {}; // rotas dos aviões tocados no mapa
const ceu = {}; // aviões do globo, por grupo
export const api = {
  mode: CONFIG.MODE,
  onChange(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); },
  isAuthenticated() { return DEMO ? demoLogado : sessaoValida(); },

  async loginDemo() { demoLogado = true; },
  async loginWithGoogle(idToken) {
    // O aparelho só aparece no e-mail de alerta se a conta não tiver acesso.
    const r = await request('auth.login', { idToken, aparelho: aparelho() });
    gravar(SESSION_KEY, r.session);
    return r;
  },
  async logout() {
    if (DEMO) { demoLogado = false; return; }
    try { await request('auth.logout'); } catch { /* ignora */ }
    limparLocal();
  },

  /** Voos + avisos + uso da API de voos. Abre com a cópia do aparelho e atualiza em seguida. */
  async listar({ forcar = false } = {}) {
    if (DEMO) {
      if (!demo) {
        // Os voos fictícios só são baixados na demonstração.
        const { vooDemo, avisosDemo, precosDemo } = await import('./demo.js?v=1.24.0');
        demo = { voos: vooDemo(), avisos: avisosDemo(), precos: precosDemo(), uso: { unidades: 12, limite: 95, rotulo: 'consultas', fornecedor: 'demo' } };
      }
      return demo;
    }
    if (!forcar && dados) return dados;
    if (!forcar) {
      const c = ler(CACHE_KEY);
      if (c && sessaoValida()) {
        try {
          dados = JSON.parse(c);
          this.atualizarEmSegundoPlano();
          return dados;
        } catch { /* refaz */ }
      }
    }
    dados = await request('voos.listar');
    gravar(CACHE_KEY, JSON.stringify(dados));
    marcarConferido();
    return dados;
  },
  atualizarEmSegundoPlano() {
    request('voos.listar').then((d) => {
      const mudou = JSON.stringify(d) !== JSON.stringify(dados);
      dados = d; gravar(CACHE_KEY, JSON.stringify(d));
      marcarConferido();
      if (mudou) emitir('data');
    }).catch(() => emitir('offline'));
  },

  async salvar(voo) {
    if (DEMO) {
      await this.listar();
      const v = { ...voo, id: voo.id || idNovo() };
      demo.voos = [...demo.voos.filter((x) => x.id !== v.id), v];
      return v;
    }
    const v = await request('voos.salvar', { voo });
    await this.listar({ forcar: true });
    return v;
  },
  async excluir(id) {
    if (DEMO) { demo.voos = demo.voos.filter((x) => x.id !== id); return; }
    await request('voos.excluir', { id });
    await this.listar({ forcar: true });
  },
  /** Consulta a API de voos agora para este voo e grava o que mudou. */
  async verificar(id) {
    if (DEMO) throw erro('DEMO', 'Na demonstração não há consulta à API de voos.');
    const r = await request('voos.verificar', { id }, 45000);
    await this.listar({ forcar: true });
    return r;
  },
  /** Busca origem, destino e horários pelo número e data (para preencher o cadastro). */
  async consultar(voo, data) {
    if (DEMO) throw erro('DEMO', 'Na demonstração não há consulta à API de voos.');
    return request('voos.consultar', { voo, data }, 45000);
  },
  /** Promoções saindo de Porto Alegre ('fds' | 'semana' | 'quinzena'). */
  async promocoes(tipo, pessoas = 1, datas = {}) {
    if (DEMO) return (await import('./demo.js?v=1.24.0')).promosDemo(tipo, pessoas, datas);
    return request('passagens.promos', { tipo, pessoas, ...datas }, 90000);
  },
  /** Passagens de uma rota e data: { de, para, ida, volta, direto, pessoas }. */
  async passagens(f) {
    if (DEMO) return (await import('./demo.js?v=1.24.0')).passagensDemo(f);
    return request('passagens.buscar', f, 90000);
  },
  /** Posição do avião agora (adsb.fi, pelo servidor), ou null. */
  async posicao(id) {
    if (DEMO) return null;
    return (await request('voos.posicao', { id }, 20000)).pos;
  },
  /** Alguns aviões reais voando agora, para o globo da tela inicial (grupos de 0 a 3). Guarda por 10 min. */
  async ceu(g) {
    if (ceu[g] && Date.now() - ceu[g].em < (ceu[g].r.avioes.length ? 10 : 2) * 60000) return ceu[g].r;
    const r = DEMO ? (await import('./demo.js?v=1.24.0')).ceuDemo(g) : await request('voos.ceu', { g }, 30000);
    if (!r || !Array.isArray(r.avioes)) return { quando: '', avioes: [] };
    ceu[g] = { r, em: Date.now() };
    return r;
  },
  /** Todos os aviões de uma região do mapa: { lat, lon, raio } (milhas náuticas). */
  async ceuRegiao(q) {
    if (DEMO) return { quando: '', avioes: [] };
    return request('voos.ceu', q, 20000);
  },
  /** Rotas conhecidas de um voo qualquer do mapa, pelo código do rádio: [['POA', 'GRU'], ...]. */
  async rota(sinal) {
    if (DEMO) return [['CGH', 'CGB']];
    if (!rotas[sinal]) rotas[sinal] = request('voos.rota', { sinal }, 20000).then((r) => r.rotas || []).catch((e) => { delete rotas[sinal]; throw e; });
    return rotas[sinal];
  },
  /** Câmbio: 'ver' ({ moeda }), 'salvar' ({ moeda, max, ate }) ou 'excluir' ({ moeda }). */
  async cambio(acao, params) {
    if (DEMO) {
      if (acao === 'ver') return (await import('./demo.js?v=1.24.0')).cambioDemo(params.moeda);
      throw erro('DEMO', 'Indisponível na demonstração.');
    }
    const r = await request(`cambio.${acao}`, params, 30000);
    if (r.cambio && dados) { dados.cambio = r.cambio; gravar(CACHE_KEY, JSON.stringify(dados)); }
    return r;
  },
  /** Quem vende um voo da busca: os campos da busca + tok (vem em cada resultado). */
  async vendedores(f) {
    if (DEMO) return (await import('./demo.js?v=1.24.0')).vendedoresDemo(f);
    return request('passagens.vendedores', f, 90000);
  },
  /** Avisos de preço: cria ({ de, para, ida, volta, direto, max, atual }) ou apaga ({ id }). Devolve a lista. */
  async precos(acao, params) {
    if (DEMO) throw erro('DEMO', 'Indisponível na demonstração.');
    const r = await request(`preco.${acao}`, params, params.flex ? 90000 : undefined); // Monitorar já faz a primeira conferência
    if (dados) { dados.precos = r.precos; gravar(CACHE_KEY, JSON.stringify(dados)); }
    return r.precos;
  },
  /** Link secreto da agenda (webcal para o iPhone, https para o Google Agenda). novo = troca o link. */
  async agenda(novo = false) {
    const token = DEMO ? 'demonstracao' : (await request('agenda.link', { novo })).token;
    const https = `${CONFIG.API_URL || 'https://script.google.com/macros/s/demo/exec'}?cal=${encodeURIComponent(token)}`;
    return { https, webcal: https.replace(/^https:/, 'webcal:') };
  },
  /** Endereço secreto do Apple Watch (app Atalhos). novo = troca o endereço. */
  async relogio(novo = false) {
    const token = DEMO ? 'demonstracao' : (await request('relogio.link', { novo, base: CONFIG.API_URL })).token;
    const menu = `${CONFIG.API_URL || 'https://script.google.com/macros/s/demo/exec'}?relogio=${encodeURIComponent(token)}`;
    return { menu, consultar: `${menu}&q=consultar`, proximo: `${menu}&q=proximo` };
  },
  /** Link público para a família acompanhar uma viagem (sem login). */
  async acompLink(ids, titulo) {
    if (DEMO) throw erro('DEMO', 'Indisponível na demonstração.');
    const r = await request('acomp.link', { ids, titulo });
    await this.listar({ forcar: true });
    return { ...r, url: urlAcomp(r.token) };
  },
  async acompDesligar(token) {
    if (DEMO) throw erro('DEMO', 'Indisponível na demonstração.');
    const r = await request('acomp.desligar', { token });
    await this.listar({ forcar: true });
    return r;
  },
  async segurancaTeste() {
    if (DEMO) throw erro('DEMO', 'Indisponível na demonstração.');
    return request('seguranca.teste', {});
  },
  async backupAgora() {
    if (DEMO) throw erro('DEMO', 'Indisponível na demonstração.');
    const r = await request('backup.agora', {});
    await this.listar({ forcar: true });
    return r;
  },
  async push(acao, params = {}) {
    if (DEMO) throw erro('DEMO', 'Indisponível na demonstração.');
    return request(`push.${acao}`, params);
  },
};
