# Skills sob demanda pelo MCP do Plugway

## Objetivo e limite da v1

O usuário configura apenas o MCP do Plugway no Codex e no Claude Code. Importa uma distribuição pelo painel, publica uma revisão e libera skills por credencial. Uma conversa já aberta encontra a skill pelo nome ou pela intenção na próxima consulta. Só as instruções escolhidas entram no contexto. O agente usa seu próprio terminal quando o pedido requer arquivos ou execução no projeto.

O aceite cobre fontes públicas do GitHub e do npm, os três pacotes abaixo e ambos os clientes. Comandos nativos de barra, hooks e recursos globais dependem do cliente. O painel informa a limitação por ação. Uma importação bem-sucedida, sozinha, não comprova compatibilidade.

O alvo inicial de aceite é Windows x64. Na preparação do projeto o cliente baixa somente do Plugway. A distribuição do GSD inclui Node portátil. Os pacotes são distribuídos em ZIP com manifesto por arquivo.

## Ordem de implementação

### 1. Modelar catálogo, publicação e acesso por credencial

- Em `packages/core/prisma/schema.prisma`, criar pacote por usuário, skill com identidade estável dentro do pacote, revisão imutável, arquivos de distribuição por variante e vínculo explícito entre `AccessGrant` e skill. Guardar a revisão publicada no pacote para trocar juntas as skills que compartilham arquivos. Identificar cada variante por cliente, sistema e arquitetura quando necessário.
- Reutilizar `AccessGrant` nos fluxos de token manual e OAuth. Estender `apps/api/src/grants/grants.controller.ts`, o consentimento em `apps/api/src/oauth/consent.controller.ts`, a emissão em `packages/core/src/oauth-as.ts` e as telas que usam `apps/web/components/grant-form.tsx`. Permitir criar uma credencial só para skills. Ao editar, campo de skills omitido preserva o escopo e lista vazia remove todas. A migração inicia credenciais existentes sem skills e preserva seus MCPs e endpoints.
- Validar titularidade ao conceder acesso e consultar a autorização vigente ao buscar, ler referências ou emitir downloads. Duas conexões com a mesma credencial compartilham o mesmo escopo. Para acessos diferentes, usar credenciais distintas. Referências a outras skills exigem autorização própria. O painel aponta dependências antes da liberação.

### 2. Importar e publicar pelo painel

- Aceitar URL de repositório GitHub e os formatos documentados para `npx skills@latest add mattpocock/skills`, `npx @opengsd/gsd-core@<versão>` e `npx impeccable@<versão> install`. Interpretar a entrada como dados. Formato desconhecido gera mensagem com os formatos aceitos. Nenhum desses comandos roda no servidor.
- Resolver tag ou branch para commit e pacote npm para versão e integridade exatas. Quando `npx skills` aponta para outro repositório, registrar separadamente a versão do instalador e o commit do conteúdo. A URL direta de cada um dos três repositórios deve resolver para a distribuição correta, mesmo quando ela vem do npm.
- Inventariar instruções, referências, aliases, scripts, instalador e variantes a partir dos manifestos e distribuições publicados. Começar com leitura de pacotes de skills e tratamento explícito dos três exemplos. Validar destinos e redirecionamentos, tamanho e caminhos das entradas antes de aceitar arquivos externos. Não executar scripts de instalação nem lifecycle do npm na importação.
- Na prévia, mostrar origem, revisão, skills selecionáveis, referências entre elas, necessidade de terminal/instalador e arquivos compartilhados. Guardar a distribuição imutável em armazenamento privado persistente acessível ao serviço de download. Só permitir publicação depois de verificar os artefatos e seus hashes. Uma falha de importação preserva a revisão em uso. Atualização e retorno à revisão anterior exigem publicação explícita.

### 3. Entregar pela conexão MCP existente

- Em `apps/mcp/src/hub.ts`, registrar operações fixas para buscar skills, ler instruções ou referências e preparar download. Nomes propostos: `search_skills`, `read_skill` e `prepare_skill_download`. Incluir nas instruções do servidor quando consultar o catálogo. O registro das ferramentas é estável, inclusive quando a credencial ainda não tem skills. A publicação altera os resultados da próxima chamada.
- Filtrar pelo grant antes de ranquear. Retornar poucos resultados com nome, descrição e identidade do pacote. Ler o corpo só mediante seleção. Devolver identificadores de revisão e referências resolvíveis. Dentro de um mesmo pacote, uma chamada de alias como `grill-me → grilling` e a leitura dos arquivos auxiliares usam a mesma revisão. Uma consulta nova pode encontrar a revisão recém-publicada.
- O download recebe skill, revisão e variante. Verificar o conteúdo incluído: se uma distribuição indivisível contiver outras skills além das liberadas, bloquear a emissão e informar quais permissões faltam. Quando tecnicamente separável, entregar apenas os arquivos da skill e dependências compartilhadas necessárias.
- Responder com URL temporária restrita ao artefato, validade de cinco minutos para iniciar, tamanho, formato e SHA-256. Permitir concluir a transferência iniciada a tempo. Para renovar, repetir a autorização no MCP. Não registrar URL ou segredo nos logs. A revogação impede novas emissões, mas uma cópia entregue permanece no projeto. O ticket mantido no Redis é revalidado também ao iniciar a transferência.

### 4. Preparar o projeto quando o usuário pedir

- A resposta MCP orienta o agente a escolher a variante local, baixar pelo terminal, conferir tamanho e SHA-256 e extrair em diretório próprio dentro do workspace. Preservar caminhos relativos e permissões de execução suportadas. Impedir escrita fora do destino por caminhos absolutos, travessia ou links. Preparar em diretório temporário e só disponibilizar a cópia completa após a validação.
- Identificar a cópia por revisão e hash. Para reutilizar arquivos extraídos, validar seu conteúdo contra o manifesto da distribuição. Cópia alterada leva a uma nova extração limpa. Planos, configurações do usuário e saídas do trabalho ficam fora do diretório gerenciado. Se um instalador só funcionar sobrescrevendo arquivos do usuário ou alterando o cliente globalmente, registrar a limitação antes de executá-lo.
- Rodar o instalador local apenas quando o usuário pedir a skill no projeto, usando as permissões normais do terminal e a versão indicada no painel. Verificar, pacote a pacote, que o instalador consome a distribuição verificada ou resolve a mesma versão publicada. Falta de terminal, binário incompatível ou aprovação de hook pendente devem produzir um resultado específico para a ação solicitada.

### 5. Registrar evidência e liberar a versão

No painel, um mantenedor registra por revisão, variante, versão do cliente e sistema operacional a data, a ação testada, o instalador utilizado, o resultado observável e eventuais limitações. Distinguir sucesso, falha e ação ainda não testada. Cada revisão nova começa sem resultados próprios. Para recursos parciais, mostrar o resultado de cada ação.

## Critérios de aceitação

Executar cada linha funcional nos dois clientes, registrando resultados separados. Começar com workspace limpo e apenas o MCP configurado. Abrir a sessão antes de publicar a skill. Repetir a importação dos três pacotes pela URL GitHub e pelo comando npm correspondente, inclusive com versão explícita nos instaladores que a aceitam.

| Cenário | Prova de aceite |
|---|---|
| Matt Pocock | Pedir “questione meu plano” sem nomear uma skill. O agente busca por intenção e inicia a entrevista. Em novo pedido, chamar `grill-me` resolve `grilling`. A busca inicial não despeja os corpos das skills no contexto. |
| GSD Core | Pedir para iniciar um projeto, completar a preparação local e chegar a um plano salvo. Editar o plano, publicar outra revisão e preparar o novo pacote. O plano editado permanece intacto. |
| Impeccable | Pedir revisão de uma interface com um problema conhecido e observar a execução do detector e seu resultado. Registrar separadamente a disponibilidade do hook automático, inclusive qualquer exigência de configuração do cliente. |
| Escopo por credencial | Dar duas credenciais ao mesmo usuário com seleções distintas. Busca, leitura por ID e download refletem cada seleção. Incluir tentativa por alias, distribuição compartilhada e ID de outro usuário. Repetir com token e OAuth, inclusive credencial só de skills. Revogar ou retirar o acesso numa sessão aberta impede novas leituras e emissões. |
| Publicação e consistência | Uma sessão aberta encontra uma skill recém-liberada na próxima consulta. Publicar outra revisão durante um fluxo mantém referências e download antigos coerentes, enquanto nova consulta encontra a nova revisão. Voltar à anterior restaura a seleção publicada. |
| Download e integridade | Link expirado recusa início e o MCP emite outro se autorizado. Transferência iniciada dentro do prazo conclui. Hash incorreto, arquivo com caminho inválido ou transferência interrompida impedem uso. Uma cópia limpa é reutilizada e um script alterado leva a nova extração. |
| Compatibilidade e regressão | O painel exibe revisão, cliente, ação, instalador e evidência. Nova revisão aparece como ainda não testada. Rodar também os testes existentes de gateway e REST. Credenciais anteriores mantêm os mesmos acessos. |

**Sequência de entrega sugerida.** Fazer primeiro o fluxo vertical de Matt Pocock com token e OAuth, publicação e descoberta em sessão aberta. Validar em seguida o download com executáveis e o isolamento por credencial. Só então fechar GSD e Impeccable com os instaladores reais. A conclusão da v1 depende dos resultados manuais dos dois clientes. Falhas nos fluxos principais permanecem pendências de aceite, mesmo quando documentadas no painel.

**Fontes para validar os formatos no início da implementação.** [Matt Pocock](https://github.com/mattpocock/skills#readme) · [GSD Core](https://github.com/open-gsd/gsd-core#quickstart) · [Impeccable](https://github.com/pbakaus/impeccable#installation).
