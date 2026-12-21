// Posição do Sol, para pintar o lado do dia e o da noite no globo e no mapa.
// Fórmula aproximada do Almanaque Náutico (erro menor que 0,1°), sem bibliotecas.

const RAD = Math.PI / 180;

/** Ponto subsolar (onde o Sol está a pino) no instante `quando`: { lat, lon } em graus. */
export function pontoSubsolar(quando = new Date()) {
  const d = (Number(quando) / 86400000) + 2440587.5 - 2451545.0; // dias desde J2000
  const g = (357.529 + 0.98560028 * d) * RAD; // anomalia média
  const q = 280.459 + 0.98564736 * d; // longitude média
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD; // longitude eclíptica
  const e = (23.439 - 0.00000036 * d) * RAD; // obliquidade
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD; // ascensão reta
  const dec = Math.asin(Math.sin(e) * Math.sin(L)) / RAD; // declinação
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24; // tempo sideral de Greenwich (h)
  let lon = ra - gmst * 15;
  lon = ((lon % 360) + 540) % 360 - 180;
  return { lat: dec, lon };
}

/** Seno da altura do Sol num ponto (lat, lon em graus): > 0 é dia, < 0 é noite. */
export function alturaSol(lat, lon, sol) {
  const la = lat * RAD, ds = sol.lat * RAD, h = (lon - sol.lon) * RAD;
  return Math.sin(la) * Math.sin(ds) + Math.cos(la) * Math.cos(ds) * Math.cos(h);
}

/** Quanto de dia (0 a 1) a partir do seno da altura do Sol, com o crepúsculo suave (~6° abaixo do horizonte). */
export function luzDoDia(s) {
  const t = Math.max(0, Math.min(1, (s + 0.105) / 0.16));
  return t * t * (3 - 2 * t);
}
