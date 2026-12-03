# Revisão UI/UX do Plugway: lente "ui-ux-pro-max"

> Skill carregada pelo MCP Plugway (`nextlevelbuilder/ui-ux-pro-max-skill`, revisão `fcd9f86f…`): SKILL.md e `references/quick-reference.md`.
> Observação operacional: no meio da auditoria o Postgres de teste caiu (`PANIC … pg_control: Permission denied`, 00:53 UTC) porque `/tmp/claude-0` passou para modo 700. Liberei `o+x` nessa pasta e reiniciei o Postgres (`pg_ctl start`) com as mesmas opções. Não mexi no repositório. Scripts e medições estão em `scratchpad/ux/work-ui-ux-pro-max/` (`audit.cjs`, `audit.json`, `focus.cjs`, `off.cjs` e PNGs).

## 1. Como a skill foi aplicada

Segui a ordem de prioridade da skill e usei as regras do quick-reference como checklist:

- **§1 Acessibilidade (crítico):** `color-contrast` / `color-accessible-pairs` (4,5:1), `focus-states` e `focus-appearance` (indicador com 3:1), `aria-labels`, `form-labels`, `skip-links` e `heading-hierarchy`.
- **§2 Toque e interação (crítico):** `cursor-pointer`, `touch-target-size` (44px no celular), `web-target-size` (24px na web), `press-feedback` e `loading-buttons`.
- **§3 Desempenho:** `progressive-loading` (skeleton), `content-jumping` e `virtualize-lists` (listas com mais de 50 itens).
- **§4 e §6 Estilo e cor:** `consistency`, `primary-action`, `color-semantic` (hex direto nos componentes), `font-scale` (texto com menos de 12px) e `truncation-strategy`.
- **§5 Layout:** `horizontal-scroll`, `scroll-behavior` (rolagens aninhadas), `content-priority` e `container-width`.
- **§8 Formulários:** `progressive-disclosure`, `submit-not-pre-disabled`, `unsaved-changes-guard` e `sheet-dismiss-confirm`.
- **§9 Navegação:** `modal-vs-navigation`, `deep-linking`, `state-preservation` e `breadcrumb-web`.

Para medir, rodei Playwright com a sessão real em 15 telas e 2 viewports (`audit.cjs`). O script contou elementos clicáveis sem `cursor:pointer`, alvos menores que 24 e 44px, nomes acessíveis, contraste calculado de cada nó de texto, texto com menos de 12px, foco por Tab e o DOM 150ms após o `commit`, para ver o estado de carregamento. Também revisei o código estaticamente com grep.

## 2. Auditoria medida

### 2.1 Contraste (regra `color-contrast`)

- O token `--muted #60726F` (globals.css) foi declarado como "AA validado", mas só passa sobre o branco (5,08:1) e o `--background` (4,75:1). **Ele reprova sobre `--surface-muted #F3ECE2` (4,33:1)** e sobre o fundo de cabeçalho de tabela `bg-[var(--surface-muted)]/70` (**4,13:1** medido, `components/ui/table.tsx:15`).
- Telas afetadas (nós reprovados / total, desktop): Credenciais 34/110, Chamadas 51/181, APIs 13/75, Tokens 9/115, Segredos 9/76, Serviço de API 7/138. Os casos são todos os `<th>` de tabela (12px), as abas inativas (`TabsTrigger`, 14px, 4,33:1) e os textos auxiliares dentro de cards `surface-muted`.
- O badge `golden` (`#0F3D3A` sobre `#F4B13B`) dá 6,4:1 e passa. Já `--warning #8A5A00` sobre o golden dá 3,16:1: não usar essa combinação.
- **Texto pequeno:** há 74 ocorrências de `text-[10px]` a `text-[11.5px]` no código. Em Credenciais, as contagens de ferramentas dos chips usam `text-[10.5px]` (`app/(app)/credentials/page.tsx:217`). Isso viola `font-scale` (mínimo de 12px).
- Há 29 hex fixos em componentes de produto (sem contar logos e landing), por exemplo `bg-[#F4B13B]` em `button.tsx` (variante golden) e `ring-[#F4B13B]` em `app-shell.tsx:94,158,251,269,282,404`. Isso viola `color-semantic`.

### 2.2 Foco (regras `focus-states` e `focus-appearance`)

- O foco existe e há 50 usos de `focus-visible` em 30 arquivos. Na barra lateral o anel é golden de 2px e funciona bem.
- **Na área principal, porém, o anel é `rgba(15,61,58,.28)` com 3px.** Sobre `#FAF7F2` isso dá cerca de **1,7:1**, abaixo dos 3:1 exigidos. Evidência: `focus-row.png` (botão "Revogar" focado, anel quase invisível). Origem: `--focus-ring` em globals.css, usado em `button.tsx` (linha do `focus-visible:ring`), `tabs.tsx:34` e `select.tsx:22`.
- O `SelectTrigger` usa `focus:` em vez de `focus-visible:` (`select.tsx:22`), então o anel também aparece no clique.
- O skip link existe (`app-shell.tsx:377`) e está correto.

### 2.3 Cursor e hover (regras `cursor-pointer` e `state-clarity`)

Elementos clicáveis sem `cursor:pointer`, medidos no desktop: Conectores 17, Credencial (editar) 14, Pacote de skills 10, Configurações 4, Notion 4, e 3 cada em Segredos, Chamadas e Tokens. Causas na raiz:

- `TabsTrigger` não tem `cursor-pointer` (`components/ui/tabs.tsx:33`). Isso afeta todas as abas: Catálogo/Instalados, Ferramentas/Configuração, Por conector/Por ferramenta e Todos/Segredos/Variáveis.
- `SelectTrigger` também não tem (`components/ui/select.tsx:20`): "Todos os MCPs", "Todos os status", "Nunca expira", "r1 · Publicada".
- Os botões da lista de categorias (`app/(app)/installations/category-directory.tsx`) e os `<label for>` dos campos ficam sem cursor.
- **Pontos positivos:** o `Button` tem hover com `-translate-y-px`, respeita `motion-safe` e o loading mantém a largura (`button.tsx`). As linhas de tabela têm hover (`table.tsx:28`), mas **a linha não é clicável**: em Credenciais e APIs é preciso mirar no ícone de lápis ou no botão "Ver endpoint".

### 2.4 Alvos de toque (regras `touch-target-size` e `web-target-size`)

- Os tamanhos-base são `Button` 32px, `sm` 28px, `icon-sm` 28px e `TabsTrigger` 28px (`tabs.tsx:33`). No celular, **todas as telas têm entre 90% e 100% dos alvos abaixo de 44px**: Credenciais 15/15, APIs 30/30, Serviço de API 39/39, Tokens 24/24.
- Alvos abaixo de 24px, que reprovam até a regra da web: 26 em Editar credencial e 23 no Pacote de skills (checkbox de 18×18 com rótulo grande, que funciona, mas também o botão-ícone de 18px sem nome), 13 em Tokens (cabeçalhos ordenáveis de 16px de altura), 11 em Segredos (botões de copiar de 20×20 e o link "Ver endpoints" de 19px) e o copiar de 20×20 do endpoint.

### 2.5 Nomes acessíveis e rótulos

- Os campos têm rótulo em todas as telas: 0 inputs sem label. É um ponto positivo.
- Há botões sem nome: 1 no Pacote de skills e 3 em Configurações (um deles é o `<a download>` de exportar conta). Os `IconButton` exigem `aria-label` por tipo, o que é bom. O problema são os `Button` comuns usados só com ícone.
- Na lista de credenciais, a lixeira tem o rótulo "Revogar". O ícone sugere excluir, mas a ação é revogar (`credentials/page.tsx:265-269`). Isso viola `destructive-emphasis` e `icon-context`.

### 2.6 Estados de carregamento (regras `progressive-loading` e `loading-states`)

- `Skeleton` aparece em 21 arquivos e spinner só dentro do `Button`. A direção está correta.
- **Exceção:** em `/installations/[id]`, o DOM aos 150ms mostrava apenas "Carregando conector…" (`installations/loading.tsx:6`, sr-only). O skeleton de rota não reflete a anatomia da página de detalhe: o mesmo `loading.tsx` serve ao catálogo e ao detalhe.
- O shell inteiro usa um único `role=status` (`app-shell.tsx:295`), o que é aceitável.

### 2.7 Modais e offcanvas (requisito do dono e regra `modal-vs-navigation`)

- Há 14 `Dialog`. Os de confirmação ou formulário curto estão certos: excluir API, valor de segredo, códigos MFA, logo.
- **Dois fogem da regra:** `rest-service-auth-dialog.tsx:25` usa tamanho `lg` e envolve `rest-service-auth-form.tsx`, que tem **913 linhas** (OAuth, pré-chamadas). `template-form.tsx:82` também é `lg`, um formulário completo de publicação de conector. Os dois deveriam virar página ou painel.
- **O offcanvas de tools** (`connector-tools-offcanvas.tsx`) tem 432px e grade de 2 colunas (`:168`, `:247`). Para o GitHub ele precisa de **1.487px de rolagem interna** no desktop e **2.604px** no celular (`offcanvas-desktop.png`). Os nomes quebram no meio ("search_repositorie / s") e não há agrupamento por leitura/escrita nem por categoria. Ele também é aberto a partir de uma página que já rola 983px: são duas rolagens aninhadas (`scroll-behavior`).

### 2.8 Rolagem (requisito "sem scrollbar")

As medidas vêm de `scroll-report.json`. As piores são:

- **Desktop:** Notion 1.425px, Editar credencial 983px, Pacote de skills 682px, Tokens 221px, Calendar 153px.
- **Celular:** Serviço de API 3.114px, Notion 2.297px, Editar credencial 1.250px **com 228px de scroll horizontal**, Pacote 1.136px, Conectores 1.073px, APIs 1.002px.
- O `Table` aplica `overflow-x-auto` (`table.tsx:5`), então no celular as tabelas viram faixas roladas para o lado. Em Credenciais, a coluna "Prefixo" e as seguintes ficam fora da tela (`credenciais--mobile.png`).

### 2.9 Consistência de componentes

- **Paginação em 4 padrões:** numerada (Conectores, APIs, Serviço de API), "Anterior / Página X de Y / Próxima" (`skill-picker.tsx:73-77`, 10 por página), "Registros 1–10 / Anterior / Próxima" (Chamadas) e só setas (categorias). Além disso, `paged-rows.tsx:7` usa 6 por página e `data-table.tsx:8` usa 10.
- **Ação de linha em 3 padrões:** ícones (Credenciais), botão "Endpoints" junto com ícones (APIs) e botão "Ver endpoint" (Serviço de API).
- **Texto inconsistente:** "nunca" e "Nunca" aparecem na mesma tabela de Credenciais, em "Último uso" e "Expiração".
- **Filtros:** Conectores usa aba + busca + select + categorias, Serviço de API usa chips de método, APIs usa só busca e Skills não tem filtro.

## 3. Achados por tela

Esforço: P = pequeno, M = médio, G = grande.

**Credenciais (`/credentials`)**
- **P0** A tabela tem 8 colunas, e a coluna "Acesso liberado" mistura chips de conectores com e sem contagem ("github", "coolify" sem "x/y ferr."), em 11px e 10,5px. As linhas ficam com alturas de 60 a 130px e, no celular, a tabela rola na horizontal. **Proposta:** usar uma lista em cards de densidade fixa com 3 zonas. À esquerda, nome, tipo e status como ponto + texto. No centro, uma barra de "escopo" com 3 contadores iguais (ícone de conector `4`, de tools `59/89`, de skills `40`), com um popover listando os detalhes. À direita, uso de 30 dias com sparkline e último uso. A linha inteira leva ao detalhe, e "Revogar" vai para um menu ⋯. No celular, as mesmas zonas empilham, sem tabela. **Esforço M.**
- **P1** A lixeira significa "Revogar": trocar pelo ícone `KeyRound`/`Ban` com o texto no menu. **Esforço P.**
- **P2** Os 3 KPIs ocupam uma faixa de cerca de 100px que pouco orienta. Trocar por uma faixa compacta de 40px ("6 credenciais · 5 saudáveis · mais usada: CI — deploy"). **Esforço P.**

**Editar credencial (`/credentials/[id]`)**
- **P0** É uma página corrida de 983px (1.250px e mais 228px de scroll horizontal no celular). As skills vêm paginadas em 17 páginas de 10, e cada item ocupa cerca de 80px com caminho e descrição. As tools ficam num offcanvas estreito. **Proposta:** usar o mestre-detalhe da §4.2. Uma coluna esquerda com 280px lista os "recursos" agrupados (Conectores, APIs, Skills, Admin) com contadores. A área direita mostra o seletor do recurso escolhido em lista densa, com virtualização e categorias. Um cabeçalho fixo traz nome, expiração e "Salvar" (com aviso de alterações não salvas). O offcanvas é eliminado. **Esforço G.**
- **P1** A caixa de "Administração via MCP" ocupa 95px. Trocar por uma linha de switch com tooltip "o que isso libera". **Esforço P.**
- **P1** "Selecionar do filtro (169)" aparece sem filtro ativo. Usar um checkbox tri-estado no cabeçalho da lista, no padrão do Gmail. **Esforço P.**

**Pacote de skills (`/skills/[id]`)**
- **P0** São 140 skills em 14 páginas, com o CTA "Publicar seleção" abaixo da lista, e a compatibilidade e os arquivos ficam no fim (682px de rolagem). **Proposta:** usar 3 abas (Skills · Compatibilidade · Arquivos), uma lista densa com 36px por linha, categorias derivadas do prefixo do nome ou caminho (audit, review, plan…) numa coluna de filtros e o CTA fixo no cabeçalho. **Esforço M.**

**Skills (`/skills`)**
- **P1** A tela só tem o campo de importação e uma lista de 3 pacotes, sem contagem, uso ou categorias. **Proposta:** um catálogo de skills de todos os pacotes, em grade, com uma coluna de categorias igual à de Conectores. A importação vai para o botão "Importar pacote", num diálogo pequeno com 1 campo. Cada card mostra pacote, nº de credenciais que liberam a skill e chamadas em 30 dias. **Esforço M.**
- **P2** O botão "Importar pacote" fica desabilitado de antemão (`skills/page.tsx:73`), o que viola `submit-not-pre-disabled`. **Esforço P.**

**Conector, detalhe (`/installations/[id]`)**
- **P0** São 30 tools numa lista de 58px por linha, com 1.425px de rolagem, e o filtro fica escondido à direita. **Proposta:** uma lista densa de 36px com agrupamento recolhível por categoria (prefixo do verbo: `list/get/search` = Leitura, `create/update` = Escrita, `delete/cancel` = Destrutivas), contadores no cabeçalho de cada grupo e um painel de detalhe com o schema dos parâmetros à direita. **Esforço M.**
- **P1** O loading de rota é só o texto sr-only. Fazer um skeleton com o formato do cabeçalho, das abas e das linhas. **Esforço P.**

**APIs (`/endpoints`) e Serviço (`/endpoints/services/[id]`)**
- **P1** A tela é simples demais e os endpoints não têm categorias. Serviço de API é a pior tela no celular (3.114px). **Proposta:** um mestre-detalhe de 3 colunas, no estilo Postman. À esquerda, uma árvore API → tag/categoria (vinda das `tags` do OpenAPI ou do primeiro segmento do path: `/clientes`, `/estoque`) → endpoint com o badge do método. No centro, o endpoint selecionado. A tela de lista de APIs vira só o primeiro nível dessa árvore. No celular, a árvore vira um drawer. **Esforço G.**
- **P2** O botão "Ver endpoint" se repete em cada linha: tornar a linha clicável. **Esforço P.**

**Endpoint (`/endpoints/[id]`)**
- **P0** O testador fica no meio da página, sem campos editáveis quando não há parâmetros, e "Resultado & Trace" aparece vazio ao lado. Parâmetros e Cabeçalhos ficam abaixo, só para leitura (`endpoints/[id]/page.tsx:318,378,442,469`). Veja a proposta na §4.3. **Esforço M/G.**

**Dashboard e Chamadas**
- **P2** Os dois estão bons no desktop. No celular, o Dashboard rola 685px: reduzir o gráfico a um sparkline e mover "Conecte seu agente" para um botão. Em Chamadas, adicionar busca e a coluna de credencial. **Esforço P.**

**Diálogos grandes**
- **P1** Autenticação de API (dialog `lg` com 913 linhas) e Publicar conector (`lg`) devem virar páginas ou abas da própria API. **Esforço M.**

## 4. Padrões de interação recomendados

### 4.1 Seleção em massa (tools, skills, endpoints) com categorias e busca

Um único componente, `ScopePicker`, substitui `skill-picker.tsx` e `connector-tools-offcanvas.tsx`:

- **Cabeçalho fixo:** busca com atalho `/`, chips de categoria com contagem ("Leitura 18 · Escrita 12 · Destrutivas 6") e um checkbox tri-estado "Todos os visíveis". O resumo fica sempre visível ("24 de 36 · 3 destrutivas liberadas").
- **Lista:** densa, com 1 linha de 36px por item (nome em mono, a descrição truncada com tooltip, badge de risco). É **virtualizada** (regra `virtualize-lists`, porque são mais de 50 itens) e **não paginada**. Os grupos recolhem, e cada cabeçalho de grupo tem seu próprio checkbox tri-estado.
- **Atalhos:** Shift+clique seleciona um intervalo, Espaço marca e as setas navegam (`keyboard-nav`). Há presets: "Somente leitura", "Tudo", "Nada".
- **Desfazer:** depois de uma ação em massa, um toast com "Desfazer" (`undo-support`).

### 4.2 Mestre-detalhe sem rolagem de página

- **Layout:** `h-dvh` com grid `[sidebar] [lista 280–320px] [detalhe 1fr]`. Só a lista e o detalhe rolam internamente, e a página nunca rola. Cabeçalho e rodapé de ação ficam fixos dentro do detalhe.
- **Endereço:** a seleção fica na URL (`?r=github`), para ter deep link e o voltar funcionar (`deep-linking`, `state-preservation`).
- **Abaixo de 1024px:** a lista vira a tela inteira e o detalhe entra por cima, com "← Voltar". Isso troca a rolagem horizontal da tabela por navegação de dois níveis.
- **Onde aplicar:** Editar credencial, Detalhe de conector, APIs/endpoints e Pacote de skills. A página de Conectores, que é a referência positiva, já segue o princípio com categorias à esquerda e grade à direita.

### 4.3 Testador de endpoint estilo Postman

- **Barra de requisição fixa:** `[GET ▾] [URL com {cep} destacado] [Enviar ⌘↵]`. Os segmentos `{param}` são editáveis na própria URL.
- **Painel superior com abas:** Params (tabela chave/valor, preenchida a partir de `urlParams`), Headers (os fixos aparecem bloqueados com cadeado, os de teste são editáveis), Body (editor JSON validado contra o `inputSchema`), Auth (só leitura, com link para a autenticação da API) e Fluxo (pré-chamada → principal → pós-chamada como trilha horizontal).
- **Painel inferior redimensionável:** status com cor e texto, tempo e tamanho, e abas Body (JSON formatado e recolhível), Headers e Trace (linha do tempo das pré e pós-chamadas).
- **Estados:** vazio "Envie para ver a resposta", com a última resposta salva quando houver. Durante a chamada, um spinner, porque o layout não é previsível. Em erro, a mensagem traz "Tentar de novo".
- **À direita (≥1280px):** um painel "Como o agente chama", com o snippet `call_api_endpoint({slug, …})` e o botão de copiar.
- **Celular:** as abas Requisição/Resposta empilham, cada uma com sua rolagem interna.

## 5. Top 10 mudanças por impacto/esforço

1. **Anel de foco com contraste de 3:1 ou mais:** trocar `--focus-ring` por um anel sólido de 2px em `--accent` com offset de 2px (golden no modo escuro) em `button.tsx`, `tabs.tsx:34` e `select.tsx:22` (de `focus:` para `focus-visible:`). Impacto alto, **esforço P**.
2. **`cursor-pointer` e hover em `TabsTrigger` e `SelectTrigger`:** corrige mais de 60 ocorrências com 2 linhas (`tabs.tsx:33`, `select.tsx:20`). **Esforço P**.
3. **Contraste do `--muted`:** escurecer para cerca de `#55665F` (aproximadamente 4,9:1 sobre `#F3ECE2`) ou tirar a transparência do cabeçalho de tabela. Junto, eliminar os tamanhos de 10 e 11px. **Esforço P**.
4. **`ScopePicker` virtualizado com categorias**, no lugar do `skill-picker` paginado e do offcanvas de tools. Resolve as dores (b) e (c). **Esforço M**.
5. **Editar credencial em mestre-detalhe sem rolagem**, com cabeçalho e "Salvar" fixos. Resolve a dor (b) e o scroll horizontal de 228px no celular. **Esforço G**.
6. **Lista de credenciais em cards padronizados com contadores de escopo** e a linha inteira clicável. Resolve a dor (a). **Esforço M**.
7. **Endpoint estilo Postman**, conforme a §4.3. **Esforço M/G**.
8. **Categorias em tools, endpoints e skills:** derivar do verbo da tool, das tags do OpenAPI ou do primeiro segmento do path, e do prefixo ou pasta da skill. Reaproveitar `category-directory.tsx`. **Esforço M**.
9. **Um padrão de paginação e de ação de linha**: o paginador numerado de Conectores e o menu ⋯. Unificar `paged-rows` (6) e `data-table` (10) e tratar listas de configuração com virtualização em vez de páginas. **Esforço P/M**.
10. **Tirar formulários grandes de modais:** Autenticação de API e Publicar conector viram páginas ou abas. Também fazer skeletons fiéis por rota (detalhe de conector) e alvos de 44px no celular (`size` responsivo no `Button`: `h-11 md:h-8`). **Esforço M**.
