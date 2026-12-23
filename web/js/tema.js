// Aparência: automática (segue o aparelho), clara ou escura. Roda antes da página aparecer
// (script comum no <head>, não módulo) para não piscar a cor errada. A escolha fica neste aparelho.
(function () {
  var CORES = { light: '#eef2f7', dark: '#06080d' };
  function ler() {
    try { var t = localStorage.getItem('mv_tema'); return t === 'light' || t === 'dark' ? t : 'auto'; } catch (e) { return 'auto'; }
  }
  function aplicar() {
    var t = ler(), raiz = document.documentElement;
    if (t === 'auto') raiz.removeAttribute('data-theme'); else raiz.setAttribute('data-theme', t);
    // Barra do navegador na mesma cor do app.
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) {
      m.content = CORES[t] || (/dark/.test(m.media) ? CORES.dark : CORES.light);
    });
  }
  window.mvTema = {
    atual: ler,
    trocar: function (t) {
      try { if (t === 'light' || t === 'dark') localStorage.setItem('mv_tema', t); else localStorage.removeItem('mv_tema'); } catch (e) { /* sem armazenamento */ }
      aplicar();
      window.dispatchEvent(new Event('mv-tema'));
    },
  };
  aplicar();
}());
