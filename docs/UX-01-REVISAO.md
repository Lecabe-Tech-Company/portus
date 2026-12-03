# UX-01 — Revisão final de usabilidade do frontend

> Data: 2026-12-03. Entrada: quatro relatórios independentes (agentes isolados) sobre o sistema rodando com dados realistas, mais a medição de scroll de 20 telas em desktop (1440×900) e celular (390×844).
> Relatórios: `impeccable` (skill impeccable), `frontend-design` (skill frontend-design), `ui-ux-pro-max` (skill ui-ux-pro-max) e `user-stories` (histórias de usuário, falhas e ações erradas). Skills lidas pelo Plugway.

Relatórios originais de cada agente (isolados): `docs/ux-01-relatorios/` (impeccable, frontend-design, ui-ux-pro-max, user-stories).

## 1. Medição de partida (scroll em px)

| Tela | Desktop | Celular |
|---|---|---|
| Detalhe do conector (Notion) | 1.425 | 2.297 |
| Editar credencial | 983 | 1.250 + **228 horizontal** |
| Pacote de skills | 682 | 1.136 |
| Uso / tokens | 221 | 654 |
| Serviço de API | 15 | 3.114 |
| Demais telas | 0 | 0 a 1.073 |

Causa raiz comum (os quatro relatórios): o shell rola o documento inteiro (`app-shell.tsx`, `min-h-screen`) e as listas usam paginação de tamanho fixo. A única tela que ajusta a lista à altura é Conectores (`useViewportMosaicLayout`), por isso é a referência positiva.

## 2. Consenso entre os relatórios

| Tema | impeccable | frontend-design | ui-ux-pro-max | user-stories |
|---|---|---|---|---|
| Shell de altura fixa, sem scroll de página | ✓ | ✓ | ✓ | ✓ (scroll excessivo) |
| Cursor pointer, hover e foco visível | ✓ | ✓ | ✓ (60+ elementos sem pointer, anel de foco 1,7:1) | — |
| Editar credencial em seções, tools inline, um único salvar | ✓ | ✓ | ✓ | ✓ (salvar em dois níveis, sem aviso ao sair) |
| Seletor de skills agrupado, sem 17 páginas | ✓ | ✓ | ✓ | ✓ |
| Credenciais: linhas de altura fixa, resumo de acesso | ✓ | ✓ | ✓ | ✓ |
| Endpoint estilo Postman, params detectados da URL | ✓ | ✓ | ✓ | ✓ (endpoint não testável) |
| Categorias para tools, endpoints e skills | ✓ | ✓ | ✓ | ✓ |
| Skeleton em layout previsível, spinner no imprevisível | ✓ | ✓ | ✓ | — |
| Diagnóstico acionável (motivo, trace, link para corrigir) | — | — | — | ✓ (12 becos sem saída) |

## 3. Falsos positivos (vieram do seed de teste, não do produto)

- "Último uso: nunca" com 120 chamadas: o seed gerou chamadas sem atualizar `lastUsedAt`; no produto ele é atualizado a cada uso (`apps/mcp/src/oauth-provider.ts:171`).
- Selos "Somente leitura" em `delete-pages`/`update_issue`: o seed alternou a anotação por índice. O selo vem do MCP de destino (`readOnlyHint`). Mesmo assim, o seletor novo mostra o risco também pelo nome da tool (ver 4.2).
- "Parâmetros (0)" no endpoint de CEP: o seed não mapeou `urlParams`. A correção de detectar parâmetros pela URL foi mantida (ver 4.4), porque o problema real existe para endpoints criados à mão.

## 4. Como cada feedback vira implementação

### Fase 1 — Fundação (todas as telas)
1. **Shell de altura fixa:** `h-dvh`, sidebar fixa, `main` ocupa a altura restante. As páginas usam um contêiner `PageFrame` (cabeçalho + área de conteúdo flexível) e as listas preenchem a altura disponível.
2. **Lista que cabe na tela:** hook `useFitRows` mede a altura disponível e define quantas linhas cabem; a paginação passa a ser por "telas", nunca forçando scroll.
3. **Interação global:** `cursor:pointer` em todo elemento clicável (botões, links, abas, selects, checkboxes, `role=button`), hover com transição curta, `:focus-visible` com anel de 2px em cor de contraste ≥ 3:1, alvos de 44px em `pointer: coarse`, `prefers-reduced-motion` respeitado.
4. **Contraste:** `--muted` escurecido para passar 4,5:1 sobre `--surface-muted` (cabeçalhos de tabela, abas inativas).
5. **Carregamento:** `Skeleton` de linhas para listas e cartões (layout previsível); spinner com tempo decorrido só para ações de duração imprevisível (testar endpoint, importar, OAuth).

### Fase 2 — Credenciais (dores a, b e c)
1. **Lista:** linhas de altura fixa em dois níveis (nome, tipo, status e barra de acesso; prefixo, validade, chamadas e último uso), filtros por chips com contagem no lugar dos cartões de KPI, ações sempre visíveis. Status "Atenção" quando algum conector liberado está com erro ou precisa de autorização.
2. **Editar credencial:** sub-navegação por seções (Geral, Conectores e tools, APIs, Skills, Admin), cada seção ocupando a altura útil.
   - Tools inline em mestre-detalhe (conectores à esquerda com x/y liberadas, tools do conector à direita), agrupadas por categoria derivada do nome, com risco (Leitura, Altera, Exclui), checkbox tri-estado por grupo e atalhos "Só leitura", "Tudo" e "Nada". O offcanvas sai.
   - Uma única barra de salvar com o resumo das alterações e aviso ao sair com alterações pendentes.
3. **Seletor de skills:** agrupado por pacote e categoria, com busca, seleção por grupo e lista contida na altura útil. As 17 páginas deixam de existir.

### Fase 3 — Skills, APIs e endpoint
1. **Skills:** pacotes em painel lateral e skills do pacote agrupadas por categoria, com a ação de publicar fixa no rodapé do painel.
2. **APIs:** workbench com APIs e categorias à esquerda (categoria pelo primeiro segmento do caminho), endpoints no centro com filtros por método.
3. **Endpoint estilo Postman:** barra de requisição (método, URL com variáveis destacadas, Executar com Ctrl+Enter), abas Params, Headers e Body com contagem, parâmetros detectados da URL e painel de resposta (status, tempo, tamanho, corpo).

### Fase 4 — Becos sem saída e detalhes
1. Detalhe do conector: tools agrupadas por categoria em lista densa.
2. Chamadas: motivo do erro, trace_id e link para o conector ou a credencial.
3. Mensagens: id inválido na URL e OAuth cancelado com texto em português e caminho de volta.

## 5. Fora desta rodada (registrado)

- Rotação de token de credencial (exige mudança de API).
- Mudar o padrão "todas as tools" ao vincular conector (mudança de comportamento de segurança; a tela nova deixa o padrão explícito e oferece "Só leitura" em um clique).
- Unificar Chamadas, Uso e Tokens numa só área de monitoramento.

## Resultado (medido com Playwright, 20 telas × desktop 1440×900 e celular 390×844)

Verificações automáticas em cada captura (a captura é invalidada se cair no login ou num item "não encontrado"):

- **Rolagem da página** no `<main>`;
- **Elementos cortados**: `overflow: hidden` com conteúdo maior que a caixa;
- **Elementos fugindo do contêiner**: passam da borda do pai ou da tela, ou criam rolagem lateral;
- **Rolagem interna** em qualquer painel e **texto com reticências**.

| | Antes | Depois |
|---|---|---|
| Desktop com rolagem vertical | 7 de 20 | 0 de 20 |
| Celular com rolagem vertical | 17 de 20 | 0 de 20 |
| Rolagem interna em painéis | não medido | 0 (listas paginadas pelo espaço real) |
| Texto cortado com reticências | não medido | 0 |
| Elementos cortados ou fugindo | não medido | 0 |
| Rolagem lateral da página (celular) | 2 telas | 0 (nem dentro de componentes) |

Regra adotada: "sem scroll" significa caber sem cortar nem apertar. No celular a página poderia rolar quando não desse para compactar, mas nenhuma das 20 telas precisou. O que não se aceita:

- texto com reticências no lugar do conteúdo;
- margens reduzidas para caber;
- faixas com rolagem lateral.

Padrões usados para caber:

- paginação pelo espaço real (`useFitCount`, que mede até o fim do `<main>`);
- seções em abas no celular (`MobileSectionTabs`);
- seletor nativo no celular no lugar de faixas de categorias e conectores;
- grades com `minmax(0,1fr)`;
- URLs e referências que quebram linha;
- paginador compacto (`3/7`) no celular.
