# Validação de skills e interface

## Reproduzir a entrega

1. Com Postgres e Redis descartáveis configurados como no workflow de baseline, gerar o cliente Prisma, aplicar as migrações, executar `npm run build`, `npm run typecheck` e `npm test`.
2. No PowerShell em Windows x64, executar `$env:PLUGWAY_VERIFY_SKILL_DISTRIBUTIONS='1'` e, na mesma sessão, `node --test tests/skill-import-live.test.cjs`. A fase do importador usa rede pública. A prova local de GSD usa o Node portátil do ZIP. A saída do detector do Impeccable deve identificar o problema da fixture em ambas as distribuições.
3. Com Docker disponível, executar `$env:PLUGWAY_VERIFY_SKILL_BACKUP='1'` no PowerShell e, na mesma sessão, `node --test tests/skill-backup.test.cjs`. No Bash, usar `PLUGWAY_VERIFY_SKILL_BACKUP=1 node --test tests/skill-backup.test.cjs`. A prova restaura banco e arquivo em destinos descartáveis e verifica a revisão publicada, a autorização e o conteúdo do pacote.
4. Na prova conversacional, conectar o cliente ao MCP antes da publicação. Registrar os resultados no painel da revisão, com versão do cliente, Windows x64, ação executada, instalador e evidência. Repetir no outro cliente. As suítes de distribuição validam os artefatos e não substituem essa sessão real.

## Ensaios com os clientes em 2 de dezembro de 2026

Conta e projetos descartáveis no Windows x64. A conexão já estava aberta no Codex quando a primeira revisão foi publicada.

| Cliente | Origem e revisão | Ação | Resultado observado |
|---|---|---|---|
| Codex CLI 0.172.0 | mattpocock/skills · `fe3b143d813e0d9f0b22531e4e4c5f239745d643` | Descobrir uma skill por intenção | A busca inicial por `grilling` retornou zero resultados. Após a publicação, na mesma conversa, “Questione meu plano de lançar um aplicativo offline para pequenos comerciantes” levou o agente a refinar a busca, ler a skill e perguntar sobre o público piloto e a operação offline. |
| Codex CLI 0.172.0 | mattpocock/skills · mesma revisão | Seguir o atalho `grill-me` | O agente leu o atalho e a dependência `grilling` na mesma revisão. O fluxo chegou à pergunta sobre como validar a necessidade de uso offline. |
| Codex CLI 0.172.0 | pbakaus/impeccable · 4.13.0 · `ffa209d130a8f7dd46f63b461d26c7d3f0a32911` | Executar o detector no projeto | O cliente validou o ZIP de 12.405.769 bytes e 72 arquivos. O executável da distribuição apontou `undersized-ui-text` na linha 1 da página de teste (fonte de 8 px, mínimo de 11 px) e retornou código 2. |
| Codex CLI 0.172.0 | pbakaus/impeccable · mesma revisão | Verificar automaticamente cada edição | Recurso limitado no workspace limpo. O hook estava inativo e exige configuração em `.codex/hooks.json` e aprovação no cliente. |
| Codex CLI 0.172.0 | open-gsd/gsd-core · 1.24.0 · distribuição `135092575862284e` | Preparar GSD e chegar a um plano | O instalador local `prepare-gsd.cjs codex` retornou 0. O agente gerou `ROADMAP.md` e `.planning/phases/01-catalogo-offline/01-01-PLAN.md`. O comando `gsd-tools.cjs roadmap analyze` confirmou três fases e a primeira ativa. |
| Codex CLI 0.172.0 | open-gsd/gsd-core · 1.24.0 → 1.23.0 · distribuição `6045144d2932203c` | Trocar a revisão preservando o plano editado | A mesma conversa encontrou e preparou a distribuição 1.23.0 em outro diretório. O plano editado manteve o SHA-256 `18373d9f41635a6c9ab19d711f399e4442bc45656fc7826105e4a0cd01df5c59`. O operador republicou a revisão 1.24.0 pelo painel após o ensaio. |
| Codex CLI 0.172.0 | open-gsd/gsd-core · 1.24.0 · distribuição `b86028d811bbafa5` | Preparar a distribuição final e validar o plano | Em um novo workspace, o agente verificou o ZIP, executou o instalador local e gerou `.planning/phases/01-estoque-offline/01-01-PLAN.md`. O validador do GSD confirmou três tarefas e encerrou sem erros ou avisos. |
| Codex CLI 0.172.0 | open-gsd/gsd-core · 1.24.0 → 1.23.0 · distribuição final `1293578f554de570` | Trocar a revisão depois de editar o plano | Na mesma conversa, o agente preparou a versão 1.23.0 em uma segunda pasta. O plano editado manteve o SHA-256 `be40c7a1d44ed5dad79a1e38580f95f4917ce41f2475cba9341d5042467e768e` antes e depois da troca. |
| Claude Code 2.1.332 | Conexão com o MCP do Plugway | Conectar o cliente usando uma credencial | Em um projeto descartável com apenas o MCP do Plugway configurado no escopo local, `claude mcp list` retornou `plugway: Connected` e código 0. |
| Claude Code 2.1.332 | mattpocock/skills, Impeccable e GSD | Executar os três cenários em uma sessão real | Pendente. A sessão local exigiu nova autenticação antes de iniciar os cenários. As revisões permanecem sem resultado conversacional para esse cliente. |

Depois de publicar o ZIP final 1.24.0, solicitamos pelo MCP as duas distribuições históricas usando os identificadores das revisões antigas. Os downloads retornaram HTTP 200 e seus bytes mantiveram os hashes originais `135092575862284ebd08a6c95e4923b6df036e3beefc0c7f6723a12e4ed0b083` (44.167.688 bytes) e `6045144d2932203c37b5172c0296451927d09bbed460086b37003cd7a6e2e322` (43.756.089 bytes).

## Revisão Impeccable

A revisão abrangeu a landing, autenticação, consentimento e rotas do painel. Os componentes compartilhados propagam as correções pelas telas. A suíte `route-shells.browser.py` enumera todos os `page.tsx` e testa renderização, exceções e largura do documento com falha de API injetada. Os cenários `connector-layout`, `monitoring`, `search-select` e `skills` exercitam interações específicas com dados. O detector de código complementa essas verificações.

| Etapa | Aplicação no Plugway |
|---|---|
| init | Registrar operadores, objetivo e limites em `apps/web/PRODUCT.md`. |
| critique | Examinar o custo de revisar e publicar pacotes grandes e distinguir compatibilidade de autorização. |
| audit | Inspecionar rotas e componentes, controle por teclado, contraste no tema escuro e largura do conteúdo. |
| distill | Recolher metadados técnicos e o formulário de evidências até que sejam necessários. |
| layout | Exibir disponibilidade por cliente, instalador e publicação antes da lista de seleção. |
| typeset | Ajustar escala dos títulos de autenticação e campos móveis, manter hashes e nomes longos legíveis. |
| colorize | Corrigir texto do botão de autenticação no tema escuro, placeholders claros e cor dos erros de importação REST. |
| clarify | Explicar escopo de revogação, origem do pacote, revisão, teste realizado e efeito de uma seleção em lote. |
| extract | Compartilhar o seletor entre pacote, credencial e OAuth e o botão primário entre autenticação e painel. |
| adapt | Paginar dez skills por vez e permitir que cabeçalhos, ações e mensagens quebrem linha. |
| harden | Recuperar andamento da importação após recarga e distinguir erro recuperável, falta de dados e publicação concorrente. |
| animate | Usar transição curta na confirmação da seleção e respeitar a preferência de movimento reduzido. |
| optimize | Renderizar só a página visível e suspender consultas periódicas em abas ocultas. |
| polish | Conferir linguagem dos clientes e plataformas, estado da seleção e navegação estrutural. |
| audit | Repetir o detector e as regressões headless; conferir também o resultado do fluxo de importação, publicação e teste. |
| document | Consolidar tokens, componentes e comportamentos em `apps/web/DESIGN.md`. |
