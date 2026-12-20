# Instalação

Tempo estimado: 15 minutos. Tudo grátis e sem cartão.

## 1. Chave da API de voos

**Aviationstack Free (a principal: 100 consultas/mês, sem cartão, sem prazo)**
1. Crie a conta em <https://aviationstack.com> no plano **Free**.
2. Copie a *access key* do painel. Ela vai só nas propriedades do Apps Script (passo 3), nunca no repositório.

O plano grátis enxerga o voo a partir da véspera. No cadastro de um voo futuro, o app usa a rota e o horário de costume daquele número e confirma no dia. Cancelamentos com antecedência chegam pelos e-mails da companhia (leitura do Gmail).

**AeroDataBox (opcional, teste de 7 dias)**: no API.market o plano grátis é um teste de 7 dias com 400 unidades. Se colocar a chave (`ADB_KEY`), o app usa enquanto o teste valer e passa sozinho para o Aviationstack quando ele acabar.

## 2. Planilha

Use a planilha **Meus Voos** criada no seu Google Drive (já com seus voos). Copie o ID da URL:
`https://docs.google.com/spreadsheets/d/`**ESTE_TRECHO**`/edit`.

## 3. Apps Script (API)

1. Em <https://script.google.com>, **Novo projeto** (por exemplo `meusvoos`).
2. Abra <https://higormbg.github.io/meusvoos/instalar/codigo.txt>, copie tudo (Ctrl+A, Ctrl+C) e cole no lugar do conteúdo de `Código.gs`. Salve (Ctrl+S).
3. Em **Configurações do projeto** (engrenagem), marque "Mostrar o arquivo de manifesto appsscript.json". Volte ao editor, abra `appsscript.json` e troque o conteúdo pelo de <https://higormbg.github.io/meusvoos/instalar/manifesto.txt>. Salve. (Isso já liga o serviço do Gmail, só leitura.)
4. Em **Configurações do projeto › Propriedades do script**, adicione:

| Propriedade | Valor |
|---|---|
| `SPREADSHEET_ID` | o ID do passo 2 |
| `AVS_KEY` | a chave do Aviationstack |
| `ADB_KEY` (opcional) | a chave do AeroDataBox, enquanto o teste valer |
| `ALLOWED_EMAILS` (opcional) | quem pode entrar, separado por vírgula (padrão: só o dono do script) |
| `ALERT_EMAIL` (opcional) | para onde vão os avisos (padrão: o primeiro e-mail da lista) |
| `GMAIL_MONITOR` (opcional) | `0` desliga a leitura dos e-mails das companhias |

O Client ID do login Google já vem no código (é público e o mesmo do Minhas Despesas).

5. No editor, escolha a função **`configurar`** e clique em **Executar**. Autorize: planilha, e-mail (enviar avisos), Gmail (somente leitura), serviços externos e gatilhos.
6. Rode **`testarApi`** e veja no registro se a API respondeu. Rode **`testarAviso`** para receber um e-mail de teste.
7. **Implantar › Nova implantação › App da Web**: executar como **Eu**, acesso **Qualquer pessoa**. Copie a URL que termina em `/exec`.

## 4. App (GitHub Pages)

1. Em `web/js/config.js`: `MODE: 'live'` e `API_URL: '<URL /exec>'`.
2. No repositório: **Settings › Pages › Source: GitHub Actions**. Cada push em `main` publica o app.
3. Abra `https://higormbg.github.io/meusvoos/` no Safari, entre com o Google e use **Compartilhar › Adicionar à Tela de Início**.
4. No app instalado: **Mais › Ligar avisos**.

## 5. Deploy automático do Apps Script (opcional)

Igual ao Minhas Despesas: em **Settings › Secrets and variables › Actions**, crie `CLASPRC_JSON` (o mesmo conteúdo usado no Minhas Despesas) e `APPS_SCRIPT_ID` (Configurações do projeto › ID do script). Depois disso, cada mudança em `api/` publica uma nova versão na mesma URL.
