// Service worker (web/sw.js): ao atualizar, só apaga as cópias antigas deste app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('atualizar não apaga o que é dos outros apps nem a sessão', async () => {
  const codigo = readFileSync(new URL('../../web/sw.js', import.meta.url), 'utf8');
  const atual = /const VERSION = '([^']+)'/.exec(codigo)[1];
  const fica = [atual, 'mv-sessao', 'mv-pesados', 'md-1.0.0', 'mp-1.0.0', 'mp-sessao', 'mi-0.1.0'];
  let guardados = ['mv-0.0.1', 'mv-1.14.0', ...fica];
  const ouvintes = {};
  vm.runInNewContext(codigo, {
    self: { addEventListener: (n, f) => { ouvintes[n] = f; }, clients: { claim: async () => {} } },
    caches: { keys: async () => guardados, delete: async (k) => { guardados = guardados.filter((x) => x !== k); } },
    URL, Promise,
  });
  let fim;
  ouvintes.activate({ waitUntil: (p) => { fim = p; } });
  await fim;
  assert.deepEqual([...guardados], fica);
});
