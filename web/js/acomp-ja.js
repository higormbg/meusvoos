// Pede os voos do link antes de tudo: a API é a parte mais demorada da página da família, então o
// pedido sai enquanto o resto do código e as fotos do mapa ainda estão chegando.
import { CONFIG } from './config.js?v=1.21.0';

export const token = new URLSearchParams(location.hash.slice(1)).get('t') || '';
export const valido = /^[a-f0-9]{32}$/.test(token);

export const pedirVoos = (extra = '') => fetch(`${CONFIG.API_URL}?acomp=${encodeURIComponent(token)}${extra}`, { cache: 'no-store', redirect: 'follow' }).then((r) => r.json());

export const primeira = valido && CONFIG.API_URL ? pedirVoos() : null;
if (primeira) primeira.catch(() => { /* tratado em acompanhar.js */ });
