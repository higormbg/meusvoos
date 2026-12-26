// Configuração pública do app.
// Tudo aqui é visível para qualquer pessoa: NUNCA coloque segredos, chaves de API,
// e-mails autorizados ou o ID da planilha neste arquivo. Veja SECURITY.md.

export const CONFIG = Object.freeze({
  APP_NAME: 'Meus Voos',
  // A cada publicação: suba VERSION aqui e em sw.js.
  VERSION: '1.15.2',
  RELEASE_DATE: '2026-12-20',
  // Data e hora da publicação (horário de Brasília). O deploy preenche sozinho.
  BUILD: '',
  // Número do ajuste: quantas mudanças o projeto já teve (commits). O deploy preenche sozinho.
  AJUSTE: '',
  AUTHOR: 'Higor Gomes',

  // 'demo' usa voos fictícios (js/demo.js), sem login.
  // 'live' usa a API do Apps Script e exige GOOGLE_CLIENT_ID e API_URL.
  MODE: 'live',

  // Mesmo Client ID do Minhas Despesas: a origem (higormbg.github.io) é a mesma.
  GOOGLE_CLIENT_ID: '408089292111-hr51798btbhq1uh8p3h8s43smfoe5jnt.apps.googleusercontent.com',

  // URL /exec da implantação do Apps Script deste projeto. Preencher na instalação.
  API_URL: 'https://script.google.com/macros/s/AKfycbz3Hk9YHeeLZL8uFxgW9zZti1TdrkT3yc33BIf1Bf0UoyjIBQn4amso8lkOrBlNuraAWA/exec',

  LOCALE: 'pt-BR',
});
