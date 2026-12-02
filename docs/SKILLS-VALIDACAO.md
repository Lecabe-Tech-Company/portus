# Validação de skills e interface

## Reproduzir a entrega

1. Com Postgres e Redis descartáveis configurados como no workflow de baseline, gerar o cliente Prisma, aplicar as migrações, executar `npm run build`, `npm run typecheck` e `npm test`.
2. No Windows x64, executar a suíte opt-in com `PLUGWAY_VERIFY_SKILL_DISTRIBUTIONS=1` e `node --test tests/skill-import-live.test.cjs`. A fase do importador usa rede pública. A prova local de GSD usa o Node portátil do ZIP. A saída do detector do Impeccable deve identificar o problema da fixture em ambas as distribuições.
3. Com Docker disponível, executar `PLUGWAY_VERIFY_SKILL_BACKUP=1` e `node --test tests/skill-backup.test.cjs`. A prova restaura banco e arquivo em destinos descartáveis e verifica a revisão publicada, a autorização e o conteúdo do pacote.
4. Na prova conversacional, conectar o cliente ao MCP antes da publicação. Registrar os resultados no painel da revisão, com versão do cliente, Windows x64, ação executada, instalador e evidência. Repetir no outro cliente. As suítes de distribuição validam os artefatos e não substituem essa sessão real.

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
