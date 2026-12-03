# Revisão UI/UX do Plugway pela lente "impeccable"

Escopo: 20 telas (capturas em `ux/baseline`), `scroll-report.json`, código em `apps/web` e capturas extras minhas em `ux/work-impeccable/` (`offcanvas--desktop.png`, `offcanvas--mobile.png`, `focus--desktop.png`). Não alterei nenhum arquivo do repositório.

## 1. Como apliquei a skill impeccable

Carreguei a skill `impeccable` pelo Plugway (rev. `0cd7bd69…`) e as referências `critique-rubric`, `mode-operate`, `operate`, `craft-floor` e `adapt`. O launcher (`impeccable context`/`shot`) não roda aqui (o binário é só para win32-x64), então usei as capturas e o Playwright local.

- **Modo Operate**: o Plugway é uma ferramenta de trabalho. Por isso o critério principal é ser familiar e fácil de escanear, com densidade e o mesmo vocabulário de componentes em todas as telas. A marca aparece em quatro coisas: tipo, paleta, densidade e um "movimento assinatura".
- **Carga cognitiva** (checklist de 8 itens; no máximo 4 opções por ponto de decisão): aplicado à edição de credencial e à liberação de skills.
- **Heurísticas de Nielsen**: o pior placar ficou em consistência (4), reconhecimento em vez de memorização (6) e eficiência (7).
- **Craft floor**: estados completos (hover, focus, disabled, loading, empty, error), sem barra lateral em caixa arredondada, sem eyebrow ou numeração decorativa, modal só quando necessário e superfícies do navegador tematizadas.
- **Adapt**: mestre-detalhe no tablet, abas ou bottom sheet no celular, alvos de toque com 44px e layout que muda de estrutura em vez de só encolher.
- **Personas**: Alex (power user), Sam (teclado e leitor de tela) e Casey (celular).

## 2. Achados globais

**Sistema de design (bom ponto de partida).** Os tokens em `app/globals.css` são coerentes: raios de 8, 10 e 14px, `--focus-ring`, `--surface-muted` e uma tipografia sans só. O `Button` (`components/ui/button.tsx:13-16`) já concentra cursor, hover com `-translate-y-px`, foco com anel de 3px e loading. A paleta verde-petróleo com âmbar tem personalidade. Há desvios:
- `variant: 'golden'` usa hex fixo (`button.tsx:24`), e há 27 ocorrências de `#F4B13B`/golden espalhadas pelo código. Isso deveria virar um token `--highlight` (com versão para dark).
- `select.tsx:22` usa `focus:` em vez de `focus-visible:`, então o anel aparece também no clique com mouse.
- A escala de tipo é irregular: 12, 12.5, 13 e 14px convivem na mesma tabela (`credentials/page.tsx:232-241`). Proposta: fixar 12/13/14/16/20/28 com razão de cerca de 1.2.

**Cursor e hover.** O Tailwind 4 deixa `button { cursor: default }`. Vários `<button>` crus não têm `cursor-pointer`, por exemplo a lista de categorias (`installations/category-directory.tsx:76`), as barras do dashboard (`dashboard/page.tsx:80`) e os períodos em `tokens/page.tsx:144`. Correção global de esforço P em `globals.css`: `button:not(:disabled), [role=button], summary, label[for], a[href] { cursor: pointer }`. Linhas de tabela e cards clicáveis precisam de hover de 150ms (fundo `--surface-muted`) e do mesmo anel de foco.

**Foco.** Em geral está visível e bem feito (anel âmbar, `focus--desktop.png`). Faltam três coisas: (a) um `:focus-visible` global como rede de segurança para `<a>` e linhas; (b) o anel de `category-directory.tsx:77` usa `outline-[var(--focus-ring)]` sem largura nem offset; (c) um skip-link para o conteúdo principal.

**Alvos de toque.** O botão padrão tem 32px (`h-8`) e o `sm` tem 28px. No celular os ícones de editar e excluir ficam abaixo de 44px. Correção: `@media (pointer: coarse)` sobe para `h-11` (o `category-directory` já faz isso com `min-h-11 xl:min-h-9`; basta generalizar).

**Loading.** Só `installations` tem `loading.tsx`. As demais rotas dependem de skeletons dentro da página, implementados de jeitos diferentes. Regra proposta:
- **skeleton** para listas, tabelas e KPIs com forma conhecida: componente `TableSkeleton rows={pageSize}` e `KpiSkeleton`, para todas as listagens;
- **spinner** dentro do botão (já existe) e no painel de resultado do teste de endpoint, onde o tamanho da resposta é imprevisível;
- **barra de progresso fina no topo** para navegação entre rotas.

**Movimento.** As animações `dialog-in` e `sheet-*` (`globals.css:296-299`) e o `prefers-reduced-motion` estão corretos. Faltam transições de estado em linhas selecionadas e checkboxes, e o accordion de "Chamadas" deveria animar a altura com `grid-template-rows` (cerca de 200ms, ease-out).

**Layout sem scroll (requisito central).** O `scroll-report` mostra rolagem no desktop em: conector-notion (1425px), credencial-editar (983px), skills-pacote (682px), tokens (221px), calendar (153px), slack (92px) e api-servico (15px). No celular, quase todas as telas rolam, e credencial-editar tem **228px de scroll horizontal** porque a tabela vaza. A raiz do problema:
- o shell usa `min-h-screen` (`app-shell.tsx:374`), então a página cresce sem limite;
- as paginações são de tamanho fixo (6, 10) e não consideram a altura disponível.

Conectores (`installations/page.tsx:70-95`) já resolve isso com `useViewportMosaicLayout`, que mede a área e calcula o `pageSize`. **Essa é a peça a generalizar.** Proposta de shell:
- `h-dvh` com `grid-rows-[auto_1fr]`;
- `main` com `overflow:hidden`;
- cada página declara as regiões fixas (cabeçalho e filtros) e uma região elástica (`min-h-0 flex-1`), que é uma lista paginada pela altura ou rolável internamente, com scrollbar tematizada.

O "sem scrollbar" vale para a página; listas contidas podem rolar dentro do seu painel.

**Cabeçalhos.** Os títulos de página têm 32px com descrição de duas linhas e somam cerca de 110px em toda tela. Proposta: título de 24px numa linha e descrição numa linha com truncamento e tooltip. Isso libera uns 50px por tela.

## 3. Achados por tela

### P0

1. **Editar credencial: página corrida sem seções** (`credencial-editar--desktop.png`, 983px de scroll; mobile com 1250px vertical e 228px horizontal).
   - **Problema**: nome, admin, conectores e skills ficam empilhados; Salvar só aparece no fim; a tabela de conectores tem colunas Tipo e Status que não ajudam a decidir nada. Na rubrica de carga cognitiva falham 5 de 8 itens: foco único, uma coisa por vez, divulgação progressiva, memória de trabalho e hierarquia.
   - **Proposta**: a seção 4.2.
   - **Esforço**: G.

2. **Offcanvas de tools** (`offcanvas--desktop.png`, `connector-tools-offcanvas.tsx`, largura `xl:w-[30vw]` em `ui/offcanvas.tsx:30`).
   - **Problema**:
     - grade de 2 colunas estreitas que quebra nomes no meio (`search_repositorie/s`, `create_or_update_f/ile`);
     - a página por trás fica borrada, então não dá para comparar com outros conectores;
     - não há agrupamento por leitura/escrita nem por domínio;
     - "Todas" e "Limpar" são checkboxes, quando deveriam ser botões;
     - o estado "escrita" só se percebe pela ausência do badge "leitura".
   - **Proposta**: trazer as tools para o painel de detalhe da própria página (4.2), em lista densa de uma linha por tool, agrupada.
   - **Esforço**: M.

3. **Liberação de skills paginada de 10 em 10** (`skill-picker.tsx:35,60,78`: "Página 1 de 17").
   - **Problema**: cada item ocupa 3 linhas (nome, caminho, descrição repetitiva); não há agrupamento por pacote nem por categoria; não há "selecionar pacote inteiro".
   - **Proposta**: seção 4.3.
   - **Esforço**: M.

4. **Listagem de credenciais confusa** (`credenciais--desktop.png`, `credentials/page.tsx:170-177`, 8 colunas).
   - **Problema**:
     - "Acesso liberado" mistura chips de altura variável (de 1 a 5 linhas), então as linhas ficam irregulares;
     - "Chamadas (30d)" mostra 120 em todas as linhas e "Status" é sempre "Saudável", ou seja, ruído;
     - contradição: "CI — deploy" tem "Último uso: nunca" e ao mesmo tempo é a "mais usada" com 120 chamadas;
     - "nunca" em minúscula convive com "Nunca";
     - no celular a tabela é cortada.
   - **Proposta**: seção 4.1.
   - **Esforço**: M.

5. **Endpoint: dados contraditórios e teste pobre** (`api-endpoint--desktop.png`).
   - **Problema**: a URL tem `{cep}`, mas a tela diz "Parâmetros (0)" e "Este endpoint GET não exige parâmetros" (`endpoints/[id]/page.tsx:372,442`). O usuário não consegue testar.
   - **Proposta**: detectar os path params pela URL, mesmo sem mapeamento, e mostrá-los como campos editáveis; layout Postman (4.5).
   - **Esforço**: M.

### P1

6. **Detalhe do conector (Notion)** (`conector-notion--desktop.png`, 1425px de scroll).
   - **Problema**: lista de 30 tools de duas linhas sem paginação nem grupos. O texto "Somente leitura/Altera dados" repete o que o badge já diz. O ícone de chave inglesa repetido em todas as linhas é ruído. "2 parâmetros" fica longe do nome.
   - **Proposta**: lista de uma linha (nome mono, badge L/E, resumo truncado, nº de params), com filtro segmentado "Todas | Leitura | Escrita" e agrupamento por prefixo ou recurso (pages, database, comments, calendar…). Clicar na tool abre um painel à direita com o schema. Paginação pela altura.
   - **Esforço**: M.

7. **APIs (lista)** (`apis--desktop.png`).
   - **Problema**: tabela correta mas pobre. São 5 ações por linha (Endpoints, chave, lápis, lixeira), o que passa do limite de 4. A coluna "Autenticação: Sem auth" aparece igual em todas. O banner "ative Plugway REST" ocupa uma faixa permanente.
   - **Proposta**: mestre-detalhe (4.4), linha inteira clicável, ações secundárias num menu "⋯". O banner vira um estado inline só quando o conector está inativo.
   - **Esforço**: M.

8. **Serviço de API (CRM)** (`api-servico--desktop.png`; mobile com 3114px de scroll).
   - **Problema**: a coluna "Fluxo/Parâmetros" diz "1 header" em todas as linhas. "Ver endpoint" se repete 10 vezes. As abas de método (GET 10, POST 5…) são boas, mas não há agrupamento por recurso (estoque, faturas, pedidos…).
   - **Proposta**: árvore lateral por recurso (o primeiro segmento do path), lista de endpoints com linha clicável e o detalhe no painel direito (4.4).
   - **Esforço**: M.

9. **Skills (índice)** (`skills--desktop.png`).
   - **Problema**: o formulário de importação domina a tela e os pacotes viram uma lista de texto sem contagem, revisão, compatibilidade nem nº de credenciais. "Publicado →" parece status, mas é o link.
   - **Proposta**: seção 4.3. A importação vai para um botão "Importar pacote" que abre um diálogo pequeno (formulário curto, então modal é aceitável).
   - **Esforço**: M.

10. **Pacote de skills** (`skills-pacote--desktop.png`, 682px de scroll, "Página 1 de 14").
    - **Problema**: o mesmo problema da liberação de skills. "Publicar seleção" fica perdido no meio da página. Compatibilidade e arquivos ficam no rodapé, em `<details>`.
    - **Proposta**: 3 regiões. À esquerda, revisão e metadados; no centro, as skills agrupadas por categoria; à direita, a prévia do SKILL.md selecionado. Barra de ação fixa no rodapé do painel.
    - **Esforço**: M.

11. **Dashboard** (`dashboard--desktop.png`).
    - **Problema**: em "Chamadas por credencial" as barras têm todas largura total, mesmo cada uma valendo 20%; a barra não codifica o valor. O slider abaixo do gráfico diário é um controle incomum: só serve para escolher o dia e duplica o clique na barra. Os botões "Conecte seu agente" usam cores de marca de terceiros, o que gera ruído.
    - **Proposta**: barras proporcionais com a parte de erro em segmento vermelho; remover o slider e usar tooltip com seleção por clique; botões dos clientes neutros com logo.
    - **Esforço**: P.

12. **Tokens** (`tokens-uso--desktop.png`, 221px de scroll).
    - **Problema**: as barras sob cada nome estão quase todas cheias e não informam nada. O slider se repete.
    - **Proposta**: gráfico de 180px de altura e tabela com paginação pela altura.
    - **Esforço**: P.

### P2

13. **Chamadas** (`chamadas--desktop.png`).
    - **Problema**: boa densidade, mas há cerca de 150px vazios embaixo; a paginação fixa de 10 não usa a altura; falta filtro de período e busca.
    - **Proposta**: paginação pela altura; detalhe da chamada num painel lateral em vez de accordion, para não empurrar a lista.
    - **Esforço**: P.

14. **Segredos** (`segredos--desktop.png`).
    - **Problema**: "Valor usado pelos endpoints." aparece igual em todas as linhas, e os tipos misturam inglês com português ("Secret/Variable").
    - **Proposta**: trocar por "Segredo/Variável" e mostrar a descrição só quando existir.
    - **Esforço**: P.

15. **Endpoint**.
    - **Problema**: o fluxo de execução usa `border-l-2` com hex fixo (`endpoints/[id]/page.tsx:216,270,285`), o que o craft floor veta (barra lateral). Os rótulos "1. PRÉ-CHAMADAS" são numeração decorativa em caixa alta.
    - **Proposta**: um stepper horizontal com chips conectados.
    - **Esforço**: P.

16. **Conectores** (referência positiva).
    - **Problema**: a lista de categorias tem paginação própria ("1-12 de 14"), um controle desnecessário. As ações das cards são 4 (download, imagem, lixeira, "Nova instância", Abrir).
    - **Proposta**: a lista de categorias rola dentro do painel; as ações secundárias vão para "⋯".
    - **Esforço**: P.

## 4. Propostas de layout

### 4.0 Padrão base: "Workbench" (generaliza Conectores)

Shell com `h-dvh`. A página tem três partes:
- **cabeçalho compacto** de 56px, com título, contadores e a ação primária;
- **barra de filtros** de 40px;
- **área elástica** com `grid-cols-[240px_minmax(0,1fr)_minmax(360px,32%)]`: navegação por categoria, lista e detalhe.

Componentes novos em `components/ui`:
- `Workbench` (as regiões);
- `useFitPageSize(containerRef, rowHeight)`, extraído de `installations/page.tsx:70-95`;
- `CategoryRail`, uma versão genérica de `category-directory`, com contagem e busca;
- `DetailPane`, com cabeçalho, abas e um footer de ações fixo.

Comportamento por largura:

| Largura | Layout |
|---|---|
| ≥1280px | 3 colunas |
| 1024–1279px | categorias viram um select na barra de filtros; ficam lista e detalhe |
| 768–1023px | lista; o detalhe vira um painel sobreposto de 480px |
| <768px | lista; ao tocar, o detalhe ocupa a tela com botão "voltar" e as abas no topo; filtros num bottom sheet |

Em nenhuma largura a página rola; só a lista pagina pela altura.

### 4.1 Credenciais (lista)

Lista mestre-detalhe no lugar da tabela de 8 colunas.

- **Linha de altura fixa (56px)**:
  - ícone do tipo (Token/OAuth);
  - nome em negrito e prefixo mono abaixo;
  - um resumo do acesso numa linha: "4 conectores · 59 tools · 40 skills";
  - mini-sparkline de 30 dias com o número de chamadas;
  - último uso relativo;
  - status como ponto colorido com texto, mostrado só quando não está saudável (expira em menos de 7 dias, revogada, conector com erro).
- **Detalhe à direita**: o acesso por conector numa lista compacta (logo, nome, barra "24/36"), as skills por pacote, a expiração e as ações "Editar acesso", "Rotacionar" e "Revogar". A confirmação de revogar fica num modal.
- Os KPIs do topo viram uma linha de 32px de "chips-resumo" que também filtram ("5 ativas", "1 revogada", "Expirando").
- **Celular**: a linha vira um card de duas linhas e o detalhe ocupa a tela.

### 4.2 Editar credencial (liberar tools)

Workbench com três colunas: escopo, tools e resumo.

- **Cabeçalho fixo**: nome editável inline, expiração em um select compacto, e Cancelar/Salvar sempre visíveis, com um indicador de "alterações não salvas (3)".
- **Coluna 1 (260px), "Escopo"**, com abas verticais:
  - "Conectores (4)": cada item mostra logo, nome e um anel ou barra "24/36". O item ativo destaca. No fim, "+ Conectar conector" abre um search-select inline.
  - "APIs REST";
  - "Skills (40/169)";
  - "Avançado": Admin MCP, com o aviso atual.
- **Coluna 2 (flex), as tools do conector selecionado**:
  - barra com busca, segmentado "Todas | Leitura | Escrita", "Só liberadas" e ações em lote como botões ("Liberar leitura", "Liberar todas", "Limpar");
  - lista **agrupada por categoria** (heurística pelo prefixo e pelo recurso: `issues`, `branches`, `files`; ou pela categoria vinda do servidor), com cabeçalho de grupo recolhível e checkbox tri-state "8/12";
  - cada tool numa linha de 36px: checkbox, nome mono sem quebra no meio (com `truncate` e title), badge L/E colorido (E em âmbar) e resumo truncado;
  - atalhos de teclado: espaço marca, ↑/↓ navega, `a` marca o grupo;
  - a lista rola dentro do painel ou pagina pela altura.
- **Coluna 3 (320px), "Resumo do acesso"**: totais por conector, alertas ("3 tools de escrita em GitHub"), um diff das mudanças pendentes e a prévia do snippet do agente. Abaixo de 1280px vira um popover no botão "Resumo".
- **Celular**: abas no topo (Escopo, Tools, Resumo); Salvar numa barra inferior fixa na zona do polegar; checkboxes de 44px.
- **Efeito**: o offcanvas sai. Ver as tools de outro conector passa a custar um clique, e o contexto continua visível.

### 4.3 Skills: liberação e catálogo

- **Modelo**: Pacote → Categoria → Skill. Quando a categoria não vier dos metadados, derivar pelo sufixo ou prefixo (`*-audit`, `*-review`) ou pela pasta.
- **Lista virtualizada** (por exemplo `@tanstack/react-virtual`) no lugar de páginas de 10, com linhas de 32px: checkbox, nome, pacote em texto apagado e a descrição só no hover ou no painel de detalhe. O caminho `skills/x/SKILL.md` sai da linha.
- **Seleção em massa**: grupos recolhíveis com checkbox tri-state por pacote e por categoria; busca com destaque; "Selecionar resultado da busca (n)".
- **Detalhe**: o painel direito mostra a prévia do SKILL.md, os arquivos e a compatibilidade.
- **Página /skills**: Workbench com rail de pacotes (contagem e revisão), lista de skills por categoria e detalhe. "Importar pacote" abre um diálogo pequeno.
- **Efeito**: 169 skills cabem em cerca de 15 categorias visíveis de uma vez, em vez de 17 páginas.

### 4.4 APIs e serviço

- `/endpoints` vira um Workbench:
  - **rail**: as APIs (CRM, ERP, Loja e "Avulsos") com contagem e ponto de auth;
  - **lista**: endpoints da API selecionada, agrupados por recurso (o primeiro segmento do path), cada linha com badge de método de largura fixa, nome e path mono truncado, e um ponto de status só quando é rascunho ou inativo;
  - **detalhe**: o "mini-Postman" (4.5).
- A tela de serviço deixa de existir como página separada; "Autenticação" e "Editar API" vão para o menu do item no rail.
- O filtro por método continua como segmentado na barra.

### 4.5 Endpoint estilo Postman

- **Linha de request (topo, 48px)**: select de método colorido, URL com os `{params}` destacados como tokens clicáveis, botão "Enviar" (⌘↵) e ações "Copiar cURL" e "Salvar como exemplo".
- **Painel dividido** (vertical ≥1280px, horizontal abaixo), com divisor arrastável:
  - **Request**, com abas: Params (path e query detectados da URL, com tabela chave/valor/descrição/habilitado), Headers, Body (editor JSON com validação pelo schema), Auth (herdado da API, só leitura com link), Fluxo (pré e pós-chamadas como stepper);
  - **Response**, com status colorido, tempo, tamanho e abas Body (JSON com dobra e busca), Headers, Trace (pré/principal/pós em linha do tempo) e Schema;
  - um spinner centralizado durante a execução, já que o tamanho é imprevisível;
  - histórico das últimas 10 execuções num dropdown.
- O cabeçalho com nome e status ativo, Editar e Excluir (com confirmação em modal) fica numa linha.
- **Celular**: abas "Request | Response" e Enviar fixo embaixo.

## 5. Top 10 por impacto/esforço

| # | Mudança | Impacto | Esforço |
|---|---|---|---|
| 1 | Regra global de `cursor:pointer`, `:focus-visible` de segurança, alvos de 44px com `pointer:coarse` e `select.tsx` passando a usar focus-visible | Alto (todas as telas) | P |
| 2 | Extrair `useFitPageSize` e `Workbench` do padrão de Conectores; shell com `h-dvh` e `main` sem scroll | Muito alto (remove o scroll do sistema) | M |
| 3 | Editar credencial em 3 colunas, com tools inline agrupadas e filtro L/E, sem offcanvas | Muito alto (dores b e d) | G |
| 4 | Seletor de skills virtualizado e agrupado por pacote e categoria, com seleção tri-state | Muito alto (dor c) | M |
| 5 | Lista de credenciais em mestre-detalhe com linha fixa e resumo de acesso; corrigir "nunca" vs. 120 chamadas | Alto (dor a) | M |
| 6 | Endpoint estilo Postman, com params detectados da URL (corrige o bug "Parâmetros (0)" com `{cep}`) | Alto | M |
| 7 | Tools do conector em lista densa agrupada com painel de schema (Notion: de 1425px para 0) | Alto | M |
| 8 | APIs em Workbench (rail de APIs, endpoints por recurso, detalhe) e fim da página de serviço | Alto | M |
| 9 | `TableSkeleton` e `KpiSkeleton` para todas as listagens; spinner só no resultado de teste e em botões | Médio | P |
| 10 | Limpeza de ruído: barras proporcionais no dashboard e nos tokens, colunas constantes removidas, tradução de Secret/Variable, token `--highlight` no lugar dos 27 hex fixos e cabeçalhos compactos | Médio | P |
