/** TEMPORÁRIO: testa daqui os serviços de posição de aviões. Só devolve códigos de resposta, nada pessoal. */
function diagCeu_(qual) {
  rateLimit_('diag', 12);
  if (/^ceu[0-3]$/.test(qual)) { var c = handleCeu_({ g: qual.slice(3) }); return json_({ quando: c.quando, n: c.avioes.length, amostra: c.avioes.slice(0, 3), sync: statusSync_().rotinas.posicao }); }
  var ua = { 'User-Agent': 'MeusVoos (+https://github.com/higormbg/meusvoos)' }, out = [];
  [['lol', 'https://api.adsb.lol/v2/lat/-23.4/lon/-46.5/dist/250', {}], ['lol+ua', 'https://api.adsb.lol/v2/lat/-23.4/lon/-46.5/dist/250', ua],
    ['fi', 'https://opendata.adsb.fi/api/v3/lat/-23.4/lon/-46.5/dist/250', ua], ['opensky', 'https://opensky-network.org/api/states/all?lamin=-26&lamax=-20&lomin=-50&lomax=-43', {}]].filter(function (t) { return t[0] === qual; }).forEach(function (t) {
    var i = Date.now();
    try {
      var r = UrlFetchApp.fetch(t[1], { muteHttpExceptions: true, headers: t[2] }), b = r.getContentText(), n = 0;
      try { var j = JSON.parse(b); n = (j.ac || j.aircraft || j.states || []).length; } catch (e) { n = b.slice(0, 160); }
      out.push([t[0], r.getResponseCode(), n, Date.now() - i]);
    } catch (e) { out.push([t[0], 'erro', String(e.message).slice(0, 160)]); }
  });
  return json_({ ok: true, result: { testes: out, sync: statusSync_().rotinas.posicao } });
}
