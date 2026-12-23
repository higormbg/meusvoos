# Design system

Tudo está em `web/css/app.css`: primeiro os tokens, depois os componentes. Cada cor tem as duas versões (claro e escuro) no mesmo token, com `light-dark()`; o tema segue o do aparelho.

## Tokens

| Grupo | Tokens | Uso |
|---|---|---|
| Superfícies | `--bg`, `--surface`, `--surface-2`, `--border` | Fundo da tela, cartões, áreas internas (trilhos, etiquetas) e bordas |
| Texto | `--ink`, `--muted` | Texto principal e secundário (os dois passam de 4,5:1 nos dois temas) |
| Destaque | `--accent`, `--accent-ink` | Ação principal, aba ativa, rotas no globo e texto sobre o destaque |
| Estado | `--ok`, `--warn`, `--bad` | Programado, alterado/atrasado e cancelado |
| Espaço | `--s1` 4 · `--s2` 8 · `--s3` 12 · `--s4` 16 · `--s5` 20 · `--s6` 24 · `--s8` 32 | Base 4 px |
| Raio | `--r-sm` 10 · `--r-md` 14 · `--r-lg` 18 · `--r-pill` | Campos e listas pequenas, cartões, etiquetas |
| Tipo | `--t-caption` 12 · `--t-footnote` 13 · `--t-subhead` 14,5 · `--t-callout` 15 · `--t-body` 16 · `--t-headline` 17 · `--t-title3` 20 · `--t-title2` 22 · `--t-title1` 32 · `--t-display` 40 | Escala do iOS, fonte Inter com números tabulares |
| Toque | `--tap` 44 px | Altura mínima de tudo que se toca |
| Elevação | `--shadow-float`, `--shadow-pop` | Barra de abas e listas de sugestão |

## Componentes

- **Superfície**: cartões de voo, números, recordes, painéis, campos e avisos usam a mesma regra (fundo `--surface`, borda `--border`). Mudou ali, muda em todo o app.
- **Barra superior**: título grande nas quatro abas; nas telas internas (voo, cadastro), botão Voltar à esquerda e título pequeno no centro, como no iOS.
- **Cartão de voo** (`.trecho`): cabeçalho com companhia e data, rota com códigos grandes, duração no meio e selo de situação embaixo. Cancelado: borda vermelha e horários riscados.
- **Linha do histórico** (`.linha`): voo, rota, cidades, data e etiquetas (duração, aeronave, matrícula).
- **Selos** (`.pill`): `ok`, `neutro`, `atencao`, `ruim`, sempre com texto (a cor nunca é a única informação).
- **Números e gráficos** (`.numero`, `.mini`, `.barras`, `.colunas`): um número grande, o rótulo embaixo em `--muted`.
- **Viagem**: etiquetas `.tag` (Ida em azul, Volta em verde, Entre cidades em âmbar), cabeçalho de parte (`.parte`) em Próximos, cabeçalho de viagem (`.viagem-cab`) no Histórico e atalho `.tag-viagem` no detalhe do voo.
- **Quem voou** (`.quem`): ícone de uma ou duas pessoas e os nomes ("Ana e Beto"), na viagem (Próximos e Histórico) e no detalhe. A coluna `quem` da planilha guarda os nomes separados por vírgula; o app não tem nomes fixos, usa os que aparecem nos voos. No Passaporte, `.pessoas` filtra por pessoa (`#/passaporte/<ano>/<pessoa>`); no cadastro, caixas por pessoa já usada e um campo para outra.
- **Ao vivo** (`.ao-vivo`, `.pulso`, `.progresso`): no cartão do voo, "No ar · decolou · chega em · faltam km" com barra de progresso; depois do pouso, "Pousou (atraso) · esteira · portão". No detalhe, o globo mostra o avião na direção do voo e três números (altitude, velocidade, hora da posição).
- **Pontualidade** (Passaporte) e **previsão da cota** (Mais, `.cota`): barras por companhia e por mês; mês acima de 85% da cota fica em âmbar.
- **Retrospectiva** (`.retro-hero`, `.retro-grid`, `.retro-card`, `.retro-atalho`): o ano em voos, com filtro por pessoa, comparação com o ano anterior e botão Compartilhar (texto). Atalho no Passaporte e no Mais.
- **Avisos por tipo**: ícone de bilhete para check-in, relógio para saída, envelope para o que veio do e-mail.
- **Itens clicáveis de relatório**: números, barras, colunas, etiquetas e campos do voo levam à lista dos voos daquele item (`#/lista/<tipo>/<valor>/<ano>`), com globo, totais e as linhas.
- **Conexão** (`.conexao`): tempo em UTC, troca de aeroporto, internacional; `is-curta` em âmbar e `is-risco` em vermelho.
- **Estados**: carregando (`.carregando`), vazio (`.vazio`, com ícone, título, uma frase e a ação) e erro (mesmo formato, com "Tentar de novo").
- **Toque**: itens clicáveis encolhem 2% ao pressionar; foco de teclado sempre visível em `--accent`.

## Regras

- Nada de cor, tamanho ou raio solto no CSS dos componentes: use o token.
- Nada de `style=""` no HTML (a CSP bloqueia); larguras e alturas calculadas entram pelo JavaScript.
- Texto de interface em português do Brasil, curto, sem jargão.

## Aparência e tamanhos de tela

- **Tema:** automático (segue o aparelho), claro ou escuro, em Mais › Aparência. `js/tema.js` roda no `<head>`, antes da página aparecer, e guarda a escolha só no aparelho (`mv_tema`).
- **Celular e tablet em pé (até 1023 px):** uma coluna, menu embaixo.
- **Monitor (1024 px ou mais):** menu na lateral; Próximos e Voo com o globo fixo ao lado; Passaporte, Mais e Histórico em duas colunas.
