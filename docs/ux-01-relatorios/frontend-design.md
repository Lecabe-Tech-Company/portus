# Revisão UI/UX do Plugway pela lente "frontend-design"

Skill carregada via Plugway (`frontend-design`, revisão af3e66c3). A única referência é LICENSE.txt. Evidência: 40 capturas em `baseline/`, `scroll-report.json` e capturas novas em `work-frontend-design/`: `offcanvas--desktop.png`, `offcanvas--mobile.png` e `focus-credenciais.png`, além da leitura do código.

## 1. Como a skill foi aplicada

- **Partir do assunto.** O Plugway é um painel de tomadas: agentes de um lado, conectores, APIs e skills do outro, e a credencial decide quais tomadas ficam ligadas. Por isso a peça central proposta é uma **matriz de acesso**, e não mais cartões, que ficaram genéricos.
- **Ousadia em um ponto só.** O elemento memorável passa a ser a barra de liberação "x de y". Ela é uma barra fina em verde-floresta, com marcador amarelo, e aparece na lista de credenciais, na edição e no conector. O restante fica quieto.
- **A estrutura é informação.** Bordas, grupos e contadores devem dizer algo. Hoje há cabeçalhos de tabela repetidos, cartões de KPI que ocupam altura sem orientar a ação e paginação de 14 categorias.
- **Sinais de página gerada a remover.** São três: rótulos em CAIXA ALTA com espaçamento na sidebar (`.eyebrow`, `globals.css`, e `app-shell.tsx:189`), metadados ligados por ponto médio ("5 ativas · 1 revogadas", "notion · HTTP · url") e números grandes em cartões iguais (credenciais e tokens).
- **Movimento como resposta à ação.** O pedido do dono vence a regra geral da skill: todo item clicável terá hover animado. O hover deve ser discreto (cor e borda em 120 ms, sem elevar o cartão). O movimento com intenção fica para abrir, expandir e confirmar, por exemplo o painel de detalhe deslizando e o contador da barra atualizando.
- **Texto do ponto de vista do usuário.** Use "Liberar ferramentas" em vez de "painel de seleção granular". Use "Executar" e depois "Executado em 80 ms". O estado vazio deve convidar à ação.
- **Patamar de qualidade.** Foco visível, `prefers-reduced-motion` (já existe em `globals.css:301`) e uso em telas estreitas sem scroll horizontal.

## 2. Direção visual e sistema "app shell sem scroll"

### Tokens (mantidos, com papéis definidos)

| Papel | Token | Uso |
|---|---|---|
| Estrutura | `--deep-forest #0F3D3A` | sidebar, ação primária, parte liberada da barra |
| Sinal | `--golden #F4B13B` | só para o que é "seu" ou está ativo: seleção, filtro aplicado, foco na sidebar e marcador da barra |
| Fundo | `--background #FAF7F2` | área de trabalho |
| Painel | `--surface #FFF` | painéis de lista e detalhe |
| Linha | `--border #E6DDD0` | divisórias de 1 px entre painéis |
| Risco | `--danger` e `--warning` | tools que alteram ou excluem dados e conectores com erro |

- Tipografia: Bricolage para interface e Geist Mono só para slugs, URLs e nomes de tool. A escala tem 4 níveis: 24 px título, 15 px seção, 13,5 px corpo e 12 px meta. Os rótulos de grupo passam para sentence case, 12 px semibold, sem tracking.
- Raios: 8 px nos controles, 10 px nos painéis e 14 px nos modais (já está em `DESIGN.md`).

### Shell sem scroll

Hoje o shell rola o documento: `app-shell.tsx:374` usa `min-h-screen`, e o `<main>` em `:423` cresce junto com o conteúdo. A proposta:

```
html,body: h-dvh overflow-hidden
┌sidebar 248/64┬────────────────────────────────────────────┐
│              │ PageBar 56px: breadcrumb/título · ações     │  grid-rows:
│              ├────────────────────────────────────────────┤  [56px auto 1fr auto]
│              │ Toolbar 44px: busca · filtros-chip · total  │
│              ├──────────┬────────────────────┬────────────┤
│              │ Rail     │ Lista (scroll      │ Detalhe     │  1fr = min-h-0
│              │ 240px    │ interno, cabeçalho │ 400–520px   │
│              │ facetas  │ fixo)              │             │
│              ├──────────┴────────────────────┴────────────┤
│              │ ActionBar 56px (só em edição: alterações/Salvar)│
└──────────────┴────────────────────────────────────────────┘
```

- **"Sem scroll"** significa que nem a página nem o eixo X rolam. Cada painel é um contêiner contido (`min-h-0 overflow-auto`) com cabeçalho fixo. Onde a contagem é previsível, a paginação se ajusta à altura: um `ResizeObserver` calcula quantas linhas cabem.
- **Cabeçalho compacto.** O `PageHeader` atual ocupa cerca de 110 px, com título de 32 px e descrição em 2 linhas (`conectores--desktop.png`). Passa a ter uma linha: título de 24 px, com a descrição em `title`/tooltip ou em uma linha truncada. Isso libera cerca de 60 px em todas as telas.
- **Breakpoints:**
  - ≥1280: 3 painéis (rail, lista e detalhe).
  - 1024–1279: rail recolhido em um botão "Filtros" que abre popover, com lista e detalhe.
  - 768–1023: lista e detalhe em abas ("Lista | Detalhe"), e a seleção troca a aba sozinha.
  - <768: um painel por vez, com cabeçalho de 48 px, botão de voltar e barra de ação inferior fixa. As tabelas viram linhas de 2 níveis (título e meta), nunca colunas cortadas.
- **Carregamento:**
  - Skeleton com a forma exata do painel em listas, KPIs e detalhes, que têm layout previsível (o projeto já tem `Skeleton` em quase todas as páginas).
  - Spinner com texto e tempo decorrido em chamadas de teste, importações, OAuth e "Atualizar ferramentas", em que o resultado é imprevisível.
  - Só `installations` tem `loading.tsx` de rota. Os demais grupos de rota devem ganhar o seu.
- **Interação:**
  - O cursor já é pointer em todos os botões, links e labels (verificado com `getComputedStyle` em /credentials).
  - Falta hover nas linhas de skill (`skill-picker.tsx:61`) e nas linhas de tool.
  - O foco tem anel dourado forte na sidebar (`focus-credenciais.png`), mas `--focus-ring` no conteúdo é `rgba(15,61,58,.28)` (`globals.css`), fraco sobre o fundo areia. Padronize `outline: 2px solid var(--accent); outline-offset: 2px` no conteúdo e dourado sobre a floresta.
- **Modais e painéis laterais:** modal só para confirmar exclusão ou revogação e para formulários de até 3 campos (criar API vazia, importar pacote, nova instância). A liberação de tools sai do offcanvas.

## 3. Achados por tela

| P | Tela | Evidência | Problema | Proposta | Esf. |
|---|---|---|---|---|---|
| P0 | Editar credencial | `credencial-editar--desktop.png`; scroll v=983 no desktop, v=1250 e **h=228** no celular | Página corrida sem seções. A tabela de conectores estoura a largura no celular. As skills têm 17 páginas de 10 | Workspace com seções e matriz de tools inline (§4.2) | G |
| P0 | Editar credencial (offcanvas) | `offcanvas--desktop.png`; `connector-tools-offcanvas.tsx:34` | O painel de 432 px usa cartões em 2 colunas, os nomes quebram no meio ("search_repositorie/s") e só cerca de 10 tools aparecem por vez. Não há visão do conector nem agrupamento | Painel de detalhe com tools agrupadas, em linhas densas | M |
| P0 | Lista de credenciais | `credenciais--desktop.png` | A coluna "Acesso liberado" mistura chips de altura variável, o que faz as linhas terem de 60 a 130 px. O texto "(55/83 ferr.)" tem 10,5 px. O prefixo ocupa uma coluna inteira | Linhas de altura fixa com barra-resumo e detalhe lateral (§4.1) | M |
| P0 | Lista de credenciais | `credenciais--desktop.png`, linha "CI — deploy"; `credentials/page.tsx:242` | "Último uso: nunca" aparece junto com 120 chamadas em 30 dias. Isso contradiz o dado e mina a confiança. Há ainda "Nunca" e "nunca" com grafias diferentes | Derivar o último uso dos logs ou ocultar a célula quando `lastUsedAt` for nulo e houver chamadas. Padronizar a grafia | P |
| P0 | Shell | `app-shell.tsx:374,423` | O documento rola, e por isso nenhuma tela respeita "sem scroll" ao crescer | Shell `h-dvh` com grid de linhas (§2) | M |
| P1 | Pacote de skills | `skills-pacote--desktop.png`, v=682; `skill-picker.tsx:35,60` | 14 páginas de 10 skills, "Publicar" escondido abaixo da lista e compatibilidade no rodapé | Lista agrupada e virtualizada, com barra de ação fixa (§4.3) | M |
| P1 | Skills | `skills--desktop.png` | Campo de importação e 3 linhas de pacote, com 60% da tela vazia. Não mostra contagem de skills, revisão nem estado de teste | Mestre-detalhe de pacotes e skills (§4.3) | M |
| P1 | APIs | `apis--desktop.png` | A tabela tem botão "Endpoints" e mais 3 ícones por linha. Não há categorias, e a linha "Endpoints sem API vinculada" quebra o padrão | Workspace em 3 painéis com árvore API → categoria → endpoint (§4.4) | G |
| P1 | Serviço de API | `api-servico--desktop.png`; v=3114 no celular | 28 endpoints em páginas de 10. O botão "Ver endpoint" se repete em cada linha. O filtro por método existe, mas não há filtro por recurso | Agrupar por recurso (`/clientes`, `/faturas`…), linha clicável e detalhe à direita | M |
| P1 | Endpoint | `api-endpoint--desktop.png` | O teste fica escondido atrás de "Executar teste", e parâmetros e cabeçalhos aparecem como texto morto no rodapé | Estilo Postman (§4.5) | G |
| P1 | Conector (detalhe) | `conector-notion--desktop.png`, v=1425 | 30 tools em lista corrida. O selo "leitura" aparece só nas de leitura, mas o que importa é sinalizar risco | Agrupar por categoria, com selo de "Altera dados" e "Exclui" em `--warning` e `--danger` e lista contida | M |
| P1 | Conectores | `conectores--desktop.png` | Bom modelo. Porém só 4 cartões por página em 1440×900, e as categorias (14 itens) são paginadas em 1–12 | Grade calculada pela altura (6 a 9 cartões) e rail de categorias com scroll interno | P |
| P1 | Global | `app-shell.tsx:189`, `.eyebrow` | Rótulos em CAIXA ALTA com tracking e metadados ligados por "·" | Sentence case e meta em campos rotulados ou chips | P |
| P2 | Chamadas | `chamadas--desktop.png` | Expandir com o chevron empurra a lista | Detalhe da chamada no painel à direita (mestre-detalhe) | P |
| P2 | Tokens | `tokens-uso--desktop.png`, v=221 | A tabela fica dentro de um cartão abaixo do gráfico | Gráfico e tabela lado a lado em ≥1280. Abaixo disso, abas "Gráfico" e "Tabela" | P |
| P2 | Visão geral | `dashboard--desktop.png`; v=685 no celular | Os botões de agentes usam cores de marca de terceiros (laranja e azul) que competem com a paleta. O slider sob o gráfico é ambíguo | Botões neutros com logo colorido e seleção do dia por clique na barra | P |
| P2 | Celular (geral) | `scroll-report.json`: conectores 1073, apis 1002, conector-notion 2297 | Listas longas rolam a página | Lista contida, paginação por altura e filtros em uma folha inferior | M |

## 4. Desenhos detalhados

### 4.1 Lista de credenciais (`/credentials`)

```
PageBar: Credenciais                                   [+ Nova credencial]
Toolbar: [🔍 Buscar] (Todas 6)(Saudáveis 5)(Sem acesso 0)(Expiram em 30d 0)(Revogadas 1)
┌ Lista ─────────────────────────────────────────┬ Detalhe (440px) ─────────┐
│ ● CI — deploy        Token   ▬▬▬▬░░ 61/92 tools │ CI — deploy  Token       │
│   plw_e7364d…  Expira 8 dez 2026  120 ch · 2 min│ [Editar acesso][Copiar   │
│ ● Agente de suporte  Token   ▬▬░░░ 9 skills     │  prefixo][Revogar]       │
│ ● Claude.ai          OAuth   ▬▬▬▬░ 41/63 tools  │ Uso 30d ▁▃▅▂▇ 120        │
│ …                                               │ Conectores               │
│                                                 │  coolify ▬▬▬▬▬░ 55/83    │
│                                                 │  vercel  ▬▬▬▬░░  6/9     │
│                                                 │ Skills 0 · APIs 0        │
└─────────────────────────────────────────────────┴──────────────────────────┘
```

- **Linha fixa de 56 px em 2 níveis.** O primeiro nível traz ponto de status, nome, tipo e a barra-resumo, que soma as tools liberadas sobre o total, com o número de skills ao lado. O segundo traz prefixo em mono, validade, chamadas e último uso. Clicar na linha abre o detalhe. O lápis desaparece porque a linha inteira é clicável, e "Editar acesso" fica no detalhe.
- **KPIs como filtros.** Os 3 cartões de KPI (cerca de 100 px) viram chips de filtro com contagem na toolbar.
- **Detalhe sem navegar.** Mostra o mini-gráfico de uso, o acesso por conector com barras, skills e APIs, e ações. Revogar pede confirmação em modal, o que é um uso correto de modal.
- **Responsivo.** Em 768–1279, o detalhe abre sobre a lista como painel de 440 px. Abaixo de 768, só a lista em 2 níveis, e o toque leva a `/credentials/[id]`.

### 4.2 Editar credencial (`/credentials/[id]`)

```
PageBar: ‹ Credenciais / Claude Code — notebook   Token plw_b91b56…
┌ Seções (200px) ┬ Conteúdo ──────────────────────────────────────────────┐
│ Geral          │ Conectores e tools                     [+ Conectar]     │
│ Conectores  4  │ ┌ Conectores ──────┬ GitHub · 24/36 liberadas ─────────┐│
│ APIs        0  │ │ Sentry   6/9  ▬▬▬│ [🔍 tool] (Todas)(Liberadas)(Não)  ││
│ Skills     40  │ │ Linear   9/14 ▬▬ │ Predefinição: [Só leitura][Tudo]   ││
│ Admin MCP  ⚠   │ │▶GitHub  24/36 ▬▬ │ ▾ Issues            ☑ 5/6          ││
│                │ │ Notion  20/30 ▬▬ │   ☑ list_issues     Leitura        ││
│                │ │                  │   ☐ create_issue    Altera dados   ││
│                │ │                  │ ▸ Pull requests     ◪ 4/7          ││
│                │ └──────────────────┴────────────────────────────────────┘│
├────────────────┴────────────────────────────────────────────────────────┤
│ 3 alterações não salvas · GitHub +2 −1          [Descartar] [Salvar]     │
└──────────────────────────────────────────────────────────────────────────┘
```

- **Seções como sub-navegação.** Geral (nome, validade), Conectores e tools, APIs (endpoints liberados), Skills e Admin MCP. O Admin MCP fica isolado, com aviso, sem ocupar o topo como hoje (`grant-form.tsx:193-217`). Cada item mostra uma contagem. A seção ativa preenche toda a altura.
- **Tools inline, em mestre-detalhe.** O offcanvas sai. A lista de conectores tem barras, e o painel do conector mostra as tools agrupadas.
  - O agrupamento usa a categoria declarada pelo MCP. Na falta dela, usa o prefixo do nome (`issue`, `pull_request`, `repo`…) e, por último, a classe de risco: Leitura, Altera dados, Exclui.
  - Cada grupo tem checkbox tri-estado com "x/y".
  - Há predefinições de um clique: "Só leitura", "Tudo" e "Nada".
  - Linhas de 36 px, nome em mono numa linha só e descrição truncada com tooltip. O selo marca risco, não leitura.
- **Salvamento.** Uma barra de ação fixa mostra as alterações pendentes e um só "Salvar". Hoje há "Salvar permissões" no offcanvas e "Salvar credencial" na página, ou seja, dois salvamentos.
- **Skills** seguem o desenho do §4.3, como seletor agrupado e virtualizado.
- **Responsivo.**
  - 1024–1279: as seções viram abas horizontais no topo.
  - 768–1023: a lista de conectores vira um select acima das tools.
  - Abaixo de 768: seções em abas com rolagem horizontal contida, conector escolhido por select, tools agrupadas e recolhíveis. A tabela de conectores (causa do h=228) deixa de existir.

### 4.3 Skills (`/skills` e `/skills/[id]`) e seletor de skills

```
PageBar: Skills                                     [Importar pacote] (modal: URL/npx)
┌ Pacotes (300px) ─────┬ anthropics/skills · r3 publicada ────────────────────┐
│ anthropics/skills    │ Revisão [r3 ▾]  Codex ✓ testado 02/12  Claude Code —   │
│ 120 skills · r3  ✓   │ ┌ Categorias ┬ Skills ─────────────────────────────┐ │
│ mattpocock/skills    │ │ Todas 140  │ ☑ Auditoria (12/12)                 │ │
│ 9 skills · r1        │ │ Auditoria 12│  ☑ backend-audit   checklist de …   │ │
│ sickn33/antigravity… │ │ Escrita  18│  ☑ seo-audit       …                │ │
│ 140 skills · r1      │ │ Dados     9│ ☐ Escrita (0/18)                    │ │
│                      │ └────────────┴─────────────────────────────────────┘ │
│                      │ 140 de 140 selecionadas       [Publicar seleção]     │
└──────────────────────┴───────────────────────────────────────────────────────┘
```

- **Categorias.** Vêm do frontmatter, se houver `category` ou `tags`. Na falta, da pasta de origem (`skills/<grupo>/…`). Em último caso, de um agrupamento por sufixo e prefixo (`*-audit`) calculado na importação e editável.
- **Lista.** Virtualizada, linha de 36 px com nome, pacote em cinza e descrição truncada. O caminho do `SKILL.md` vai para o tooltip ou o detalhe. Hoje cada skill ocupa cerca de 80 px em 3 linhas (`skills-pacote--desktop.png`).
- **Ações.** O checkbox do grupo seleciona a categoria inteira. "Selecionar resultado do filtro (n)" é mantido. A ação "Publicar" e o contador ficam fixos no rodapé do painel. A compatibilidade sobe para o cabeçalho do pacote como chips com data.
- **Reuso.** O mesmo componente atende a edição de credencial, com a coluna Pacote como faceta extra. As 17 páginas viram uma lista contínua e filtrável.
- **Celular.** Pacotes numa tela. O toque abre o pacote. Categorias como chips roláveis no eixo X dentro de um contêiner de 40 px, lista virtualizada e barra inferior com "Publicar".

### 4.4 APIs (`/endpoints`) com categorias

```
PageBar: APIs   [Importar API] [Nova API] [Novo endpoint]    (aviso Plugway REST → chip na toolbar)
┌ APIs e categorias (260) ┬ Endpoints ─────────────────────────┬ Detalhe/Postman ─┐
│ ▾ CRM Interno  28       │ [🔍] (GET 10)(POST 5)(…)(Rascunho 4)│ (ver 4.5)        │
│    Clientes   6         │ GET  Listar clientes  /clientes/{id}│                  │
│    Faturas    5         │ POST Criar fatura     /faturas      │                  │
│    Estoque    4         │ DEL  Excluir estoque  /estoque  ⚠   │                  │
│ ▸ ERP Lecabe   34       │                                     │                  │
│ ▸ Loja Virtual 19       │                                     │                  │
│ ▸ Avulsos       1       │                                     │                  │
└─────────────────────────┴─────────────────────────────────────┴──────────────────┘
```

- **Origem das categorias.** Tags do OpenAPI na importação. Para endpoints manuais, o primeiro segmento do caminho, editável. Hoje os endpoints já se dividem por recurso (`api-servico--desktop.png`).
- **Ações da API.** Autenticação, editar e excluir saem das linhas e vão para o menu "⋯" do nó da API no rail. "Ativar rascunhos (4)" vira chip de filtro com ação em lote.
- **Endpoints avulsos.** O grupo "Endpoints sem API vinculada" vira o nó "Avulsos", e o padrão da tabela não quebra mais.
- **Responsivo.** Abaixo de 1280, o detalhe substitui a lista, com "‹ Endpoints". Abaixo de 768, cada nível ocupa uma tela: API, depois endpoints, depois o endpoint.

### 4.5 Endpoint estilo Postman (`/endpoints/[id]`)

```
┌ GET ▾ │ https://viacep.com.br/ws/{cep}/json/                    │ [▶ Executar] ┐
├ Params(1) Headers(0) Body Auth Pré/Pós(0) Config ─┬ Resposta ─────────────────────┤
│ Caminho  cep  [01001000      ]  obrigatório       │ 200 OK · 80 ms · 1,2 KB        │
│ Query    + adicionar                              │ Body | Headers | Trace         │
│                                                   │ { "cep": "01001-000", … }      │
│                                                   │  (JSON com dobra e copiar)     │
├ Histórico de testes: 200 80ms 02/12 · 500 1,2s… ──┴────────────────────────────────┤
```

- **Barra de requisição.** Método, URL com variáveis `{cep}` destacadas em dourado e clicáveis (levam ao campo do parâmetro), e o botão Executar com atalho ⌘/Ctrl+Enter.
- **Abas da requisição** com contagem. Pré/Pós mostra o fluxo atual de 3 passos, que hoje ocupa uma faixa fixa no topo (`endpoints/[id]/page.tsx:201`). "Config" reúne timeout, política e slug, que hoje são chips soltos.
- **Resposta.** Status com cor semântica, tempo e tamanho. Abas Body, Headers e Trace, em que o Trace mostra as pré e pós-chamadas como linha do tempo. Durante a execução aparecem spinner e tempo correndo, porque a duração é imprevisível. O vazio diz "Preencha `cep` e execute para ver a resposta".
- **Histórico** de execuções recolhível, com tamanho redimensionável. Clicar em um item recarrega a requisição e a resposta.
- **Edição.** "Editar endpoint" deixa de ser outra página. Os campos ficam editáveis no lugar, com a barra "Salvar alterações" e "Excluir" no menu "⋯".
- **Responsivo.** Abaixo de 1024, Requisição e Resposta viram abas, e Executar troca para a aba Resposta. No celular a barra de URL quebra em 2 linhas: método e Executar em cima, URL embaixo.

## 5. As 10 mudanças de maior impacto pelo esforço

1. **Shell `h-dvh`** com PageBar de uma linha, toolbar e grid `1fr min-h-0`. É a base de todo o "sem scroll" e libera cerca de 60 px por tela. Esforço M.
2. **Seletor de skills agrupado e virtualizado**, com categorias e checkbox por grupo. Elimina 14 a 17 páginas na edição de credencial e no pacote. Esforço M.
3. **Matriz de tools inline na edição de credencial**, no lugar do offcanvas, com grupos, selo de risco e predefinição "Só leitura". Esforço M.
4. **Edição de credencial em seções** com barra de salvamento única e indicação de alterações. Corrige também o h=228 no celular. Esforço M.
5. **Lista de credenciais** com linhas fixas de 56 px, barra-resumo de acesso, KPIs como chips de filtro e detalhe lateral. Esforço M.
6. **Corrigir o "Último uso: nunca" com 120 chamadas** e padronizar "Nunca/nunca". Esforço P, e recupera a confiança no dado.
7. **Endpoint estilo Postman**, com barra de requisição, abas e resposta lado a lado. Esforço G.
8. **Workspace de APIs em 3 painéis** com categorias por tag OpenAPI ou recurso, e ações dentro do menu "⋯". Esforço G.
9. **Foco e hover padronizados:** outline de 2 px em `--accent` no conteúdo, hover nas linhas de skill e tool, e sentence case nos rótulos da sidebar. Esforço P.
10. **Paginação ajustada à altura** em Conectores, Chamadas e Tokens, com rail de categorias de scroll interno e detalhe de chamada em painel lateral. Esforço P/M.
