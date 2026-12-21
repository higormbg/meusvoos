// Página TEMPORÁRIA: confere como o botão do Google aparece com e sem a CSP do app. Será apagada.
import { CONFIG } from './config.js?v=1.3.0';
const log = (m) => { document.getElementById('log').textContent += `${m}\n`; };
document.addEventListener('securitypolicyviolation', (e) => log(`CSP bloqueou: ${e.violatedDirective} ${e.blockedURI}`));
const s = document.createElement('script');
s.src = 'https://accounts.google.com/gsi/client';
s.onload = () => {
  window.google.accounts.id.initialize({ client_id: CONFIG.GOOGLE_CLIENT_ID, ux_mode: 'popup', callback: () => {} });
  window.google.accounts.id.renderButton(document.getElementById('gsi'), { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', locale: 'pt-BR' });
  setTimeout(() => {
    const links = [...document.querySelectorAll('link[rel=stylesheet], style')].map((l) => l.href || `<style> ${l.textContent.length} chars`);
    log(`estilos: ${links.join(' | ')}`);
    const f = document.querySelector('#gsi iframe');
    log(`iframe: ${f ? `${f.offsetWidth}x${f.offsetHeight} ${f.src.slice(0, 60)}` : 'nenhum'}`);
  }, 4000);
};
document.head.appendChild(s);
