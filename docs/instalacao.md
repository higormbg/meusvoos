# Instalação

Tempo estimado: 20 minutos. Tudo grátis e sem cartão.

## 1. Chave da API de voos (escolha uma)

**AeroDataBox (recomendado: preenche voo futuro pelo número)**
1. Crie a conta em <https://api.market> e abra a página do AeroDataBox.
2. Assine o plano **Basic (grátis)**. Se o cadastro pedir cartão, pare e use o Aviationstack.
3. Copie a chave (API key). Ela vai só nas propriedades do Apps Script (passo 3), nunca no repositório.

**Aviationstack (plano B, sem cartão: 100 consultas/mês, só o dia do voo)**
1. Crie a conta em <https://aviationstack.com> no plano **Free**.
2. Copie a *access key*.

## 2. Planilha

Use a planilha **Meus Voos** criada no seu Google Drive (já com seus voos). Copie o ID da URL:
`https://docs.google.com/spreadsheets/d/`**ESTE_TRECHO**`/edit`.

## 3. Apps Script (API)

1. Em <https://script.google.com>, **Novo projeto** com o nome `Meus Voos API`.
2. Em **Configurações do projeto**, marque "Mostrar o arquivo de manifesto appsscript.json".
3. Crie os arquivos de `api/` com o mesmo nome e cole o conteúdo de cada um (ou use o deploy automático do passo 5).
4. Em **Configurações do projeto › Propriedades do script**, adicione:

| Propriedade | Valor |
|---|---|
| `GOOGLE_CLIENT_ID` | o mesmo do Minhas Despesas (está em `web/js/config.js`) |
| `ALLOWED_EMAILS` | seu e-mail (e de quem mais for usar, se quiser), separados por vírgula |
| `SPREADSHEET_ID` | o ID do passo 2 |
| `ADB_KEY` **ou** `AVS_KEY` | a chave do passo 1 |
| `ALERT_EMAIL` (opcional) | para onde vão os avisos (padrão: o primeiro e-mail da lista) |
| `GMAIL_MONITOR` (opcional) | `0` desliga a leitura dos e-mails das companhias |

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
