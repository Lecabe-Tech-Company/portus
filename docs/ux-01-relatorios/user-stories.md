# Plugway: histórias de usuário, falhas e becos sem saída

Fontes: capturas em `ux/baseline/*.png`, `scroll-report.json`, um percurso com Playwright (`ux/work-user-stories/walk.cjs`, que gerou as capturas `cred-offcanvas.png`, `newcred.png`, `endpoint-test.png`, `logs-expand.png` e `remote-badurl.png`) e leitura do código em `apps/web`. Nada foi alterado no repositório nem apagado na API.

## 1. Personas

- **Rafa, dev solo (Cursor e Claude Code).** Quer ligar 3 ou 4 MCPs e uma API interna ao agente em menos de 10 minutos. Não lê textos longos e cola URLs sem `https://`.
- **Marina, tech lead de um time de 8 pessoas.** Cria uma credencial por agente (CI, suporte, notebook) e precisa responder "o que este agente pode fazer?" e "por que falhou?". Trabalha com dezenas de tools e centenas de skills.
- **Ana, admin da plataforma.** Aprova conectores do catálogo, vê o uso e revoga acessos. Usa o celular para emergências, como revogar um token vazado.

## 2. Por tela

### Dashboard (`/dashboard`)
- *Como Marina, quero ver qual agente está falhando para agir rápido.*
- O card de taxa de sucesso mostra **60% em vermelho, com 120 erros**, mas não leva às chamadas com erro. A lista "Chamadas por credencial" filtra o próprio dashboard, e não a tela de Chamadas. Para investigar, o usuário faz 3 cliques e perde o filtro.
- **Impacto: médio.** Os números não batem entre telas: o dashboard tem 300 chamadas em 7 dias, o Admin mostra "Chamadas (24 h) 227" e Credenciais mostra 120 em 30 dias para todas as credenciais. Isso abala a confiança no painel.
- No celular, a tela tem 685 px de scroll.

### Conectores (`/installations`), a referência positiva
- *Como Rafa, quero achar o Linear e instalar.* Funciona bem: busca, categorias e abas Instalados/Não instalados.
- Fricções:
  - A paginação de 4 cards por página (1–4 de 32, 8 páginas) obriga a paginar até dentro de "Instalados".
  - As categorias também são paginadas ("1–12 de 14").
  - O ícone de lixeira aparece direto no card. Um clique errado leva a "Desinstalar", embora haja confirmação.
  - No celular, a tela tem 1.073 px de scroll.
- **Impacto: baixo.**

### Detalhe do conector (`/installations/[id]`)
- *Como Marina, recebi a informação de que o Slack caiu e quero reconectar.* O banner é bom: "A autorização OAuth expirou ou foi recusada" com "Reautorizar agora", "Tentar novamente" e o detalhe técnico (`installations/[id]/page.tsx:56-160`).
- Falhas:
  1. Se o usuário cancelar ou negar no provedor, a API redireciona para **`/installations?oauth=error&reason=access_denied`**, ou seja, para a lista e não para o conector (`api/.../installations.controller.ts:160,168`). A tela mostra o toast "Não foi possível conectar: access_denied" (`installations/page.tsx:151`) com o código bruto, e o usuário não sabe de qual conector se trata nem como voltar.
  2. O Notion tem 30 tools numa lista corrida com **1.425 px de scroll no desktop e 2.297 px no celular**. Não há agrupamento por leitura/escrita nem por domínio (páginas, calendário, comentários), e todas as linhas dizem "2 parâmetros" sem permitir expandir o schema.
  3. As descrições contradizem o selo: `create-pages`, `delete-pages` e `update-issue` aparecem com **"leitura · Somente leitura"**, enquanto `search` e `get-comments` dizem "Altera dados no destino" (capturas `conector-notion`, `conector-slack-erro`). Quem escolhe permissões pelo selo libera escrita achando que é leitura.
- **Dumb action:** trocar o slug em Configuração. O aviso existe ("pode afetar agentes"), mas não diz quais credenciais e clientes serão afetados.
- **Impacto: alto.** O selo de leitura errado é um risco de segurança.

### Novo conector / Conectar por URL (`/installations/new`, `/installations/remote`)
- *Como Rafa, colo `mcp.exemplo.com` e clico em Conectar.* Resultado: um "Dados inválidos" genérico no topo e "URL inválida" no campo (`remote-badurl.png`). Não aparece a dica "comece com https://" e o sistema não completa o protocolo sozinho.
- `/installations/new` sem `?template=` redireciona em silêncio para o catálogo (`new/page.tsx:47-53`), e as capturas de "novo" e da lista são idênticas. Um link antigo ou favorito leva o usuário a um lugar inesperado.
- A sondagem OAuth `/installations/oauth/probe` engole erros (`new/page.tsx:66`, `.catch(() => undefined)`). Se ela falhar, a tela não pede o Client ID e o erro só aparece depois, no detalhe do conector.
- O formulário (o tipo de autenticação escolhido e os headers) se perde em silêncio ao clicar no menu ou ao usar Voltar.
- **Impacto: médio.**

### APIs (`/endpoints`)
- *Como Marina, quero ver quais APIs meus agentes chamam.* A tabela é limpa, mas tem 3 botões de criar com nomes parecidos ("Importar API", "Criar API vazia", "Criar endpoint").
- O banner "ative o conector nativo Plugway REST" aparece fixo. O usuário não entende que, sem ele, nenhum endpoint funciona e que depois ainda precisa liberá-lo numa credencial.
- A lixeira da API fica ao lado de Editar e Autenticação, e o modal de confirmação é o único freio.
- No celular, a tela tem 1.002 px de scroll.
- **Impacto: médio.** A cadeia "endpoint → conector REST → credencial" não aparece em lugar nenhum.

### Serviço / API (`/endpoints/services/[id]`)
- *Como Marina, quero achar o endpoint "faturas" entre 28.* A tela tem filtros por método e paginação de 10 em 10, mas os nomes vêm do import ("Excluir faturas 10", "Listar clientes 7") e não há tags ou recursos (clientes, faturas, estoque) para agrupar.
- A ordem é por método, então os DELETEs aparecem primeiro, justamente as ações mais perigosas.
- No celular, a tela tem **3.114 px de scroll**, o pior caso do produto.
- **Impacto: médio.**

### Endpoint (`/endpoints/[id]`)
- *Como Rafa, quero testar `GET viacep/{cep}/json` antes de liberar ao agente.*
- **Beco sem saída comprovado:** a URL contém `{cep}`, mas a tela diz "Parâmetros (0)" e "Este endpoint GET não exige parâmetros de entrada". Ao clicar em Executar teste, o resultado é **"Não foi possível resolver o destino."** (`endpoint-test.png`). Não há campo para informar o `cep`, nem aviso de "variável de URL não mapeada", nem atalho para corrigir. O usuário precisa adivinhar que o problema está em Editar, e a edição fica em outra página.
- Testar e editar ficam em telas separadas, sem histórico de testes, sem um campo para colar headers e sem visual de resposta com status e tempo (o "estilo Postman" pedido).
- **Dumb action:** o duplo clique em "Executar teste" não foi bloqueado visualmente até o primeiro request responder.
- **Impacto: alto.**

### Importar API (`/endpoints/import`)
- *Como Rafa, colo o link da documentação.* Ao digitar "minha api", aparece **"URL contém caracteres proibidos ou fragmento"**, uma mensagem técnica que não diz que falta `https://`.
- Com uma API interna (`http://10.x`/`localhost`), aparece **"Endereço interno ou especial não permitido"**. A mensagem não sugere a alternativa que existe, "Colar ou enviar arquivo (JSON/YAML)", que fica na aba ao lado.
- O wizard tem 3 passos e 1.340 linhas de código. Se o import falhar no passo 3, não há caminho para "importar só os que deram certo" nem para "baixar relatório".
- **Impacto: médio.**

### Skills (`/skills`)
- *Como Marina, quero achar a skill de "security audit".* A tela lista só pacotes, sem a quantidade de skills e sem busca por skill. O placeholder `https://github.com/mattpocock/skills` parece um valor preenchido e é um pacote que já foi importado, o que leva a importar em duplicidade.
- Ao enviar um texto inválido, a tela mostra um parágrafo de regras ("Use uma URL de repositório público GitHub…, npx skills add…") em vez de dizer o que está errado.
- **Impacto: médio.**

### Pacote de skills (`/skills/[id]`)
- *Como Marina, quero publicar só 10 das 140 skills.* A lista é paginada (**página 1 de 14**) e "Selecionar todas" já vem marcada.
- Para desmarcar, é preciso percorrer 14 páginas ou confiar no filtro de texto. Não há categorias (marketing, dev, segurança) nem ação "inverter" ou "limpar".
- "Publicar seleção desta revisão" e "Liberar por credencial" ficam lado a lado sem explicar que publicar não libera nada para os agentes: a liberação acontece em cada credencial.
- O desktop tem 682 px de scroll e o celular 1.136 px.
- **Impacto: alto** (dor declarada pelo dono do produto).

### Credenciais (`/credentials`)
- *Como Marina, quero saber o que o "Agente de suporte" pode fazer.*
- Na coluna "Acesso liberado", `slack` e `linear` aparecem sem contagem, enquanto os outros mostram "(6/9 ferr.)". Não dá para saber se sem número significa "tudo".
- O status **"Saudável" ignora a saúde dos conectores**: o Slack está "Com erro", mas a credencial que o usa aparece Saudável (`credentials/page.tsx:30,252`).
- "CI — deploy" mostra **120 chamadas em 30 dias e "Último uso: nunca"**.
- A ação "Revogar" usa o ícone de lixeira.
- No celular, Status, Editar e Revogar ficam **fora da tela, atrás de um scroll horizontal** da tabela (`credenciais--mobile.png`), justo no caso "revogar um token vazado pelo celular".
- **Impacto: alto.**

### Editar credencial (`/credentials/[id]`)
- *Como Marina, quero tirar `update_issue` do Sentry desta credencial.* O caminho tem 5 passos: clicar na contagem "6 / 9 ferramentas" (o affordance fica escondido e só é explicado no subtítulo), abrir o offcanvas, desmarcar, clicar em **"Salvar permissões"** e depois **descer 983 px** até "Salvar credencial".
- **Dumb action crítica:** "Salvar permissões" só altera o estado local (`connector-tools-offcanvas.tsx:120-135`). Se o usuário sair depois disso, **perde tudo sem aviso**. Testei mudar o nome e clicar em "Chamadas": a navegação ocorreu sem diálogo (`LEAVE-DIRTY ... dialog? false`). Não existe proteção contra alterações não salvas em nenhum formulário (grep por `beforeunload` sem resultado).
- **Permissão ampla por padrão:** "Conectar novo conector" libera todas as tools (`allowedTools: null`, `mcp-picker.tsx:72-76`). Marcar "Todas" também grava `null`, que provavelmente inclui as tools futuras, e a interface não avisa.
- As skills são 169 itens em **17 páginas**, sem agrupar por pacote.
- No celular, há 228 px de scroll horizontal.
- Em "Nova credencial", ao enviar sem nome, aparece só o toast "Dados inválidos" no rodapé, por cima dos botões. O erro do campo fica 1.500 px acima e a tela não rola até ele (`newcred.png`).
- **Impacto: alto.**

### Segredos e variáveis (`/stored-values`)
- *Como Rafa, quero trocar a chave da Stripe.* Funciona: Editar, preencher e "Deixe vazio para manter".
- Fricções:
  - A coluna Tipo mostra "Secret/Variable" em inglês.
  - Todas as descrições são iguais ("Valor usado pelos endpoints.").
  - Ao tentar excluir um valor em uso, o modal avisa que ele "não pode ser excluído", mas não lista onde é usado. O usuário precisa ir em "Ver endpoints" e voltar.
- **Impacto: baixo.**

### Chamadas (`/logs`)
- *Como Marina, quero entender por que `google-calendar.delete_event` foi "Negado".* A linha expandida mostra credencial, tokens e bytes, **mas nenhum motivo**: os erros seed não trazem `l.error`, e a tela não mostra o `trace_id` que o MCP promete ao suporte.
- Não há link "Editar escopo desta credencial" nem "Abrir conector" (`logs-expand.png`).
- Os rótulos do filtro diferem dos selos: "Falha no MCP" no filtro contra "Falha no conector" no selo, e "Erro da tool" contra "Erro da ferramenta".
- Não há busca por tool nem escolha de período (fixo em 30 dias), e a paginação é de 10 em 10.
- **Impacto: alto.** É a principal tela de diagnóstico e não leva a nenhuma ação.

### Uso e Tokens (`/usage`, `/tokens`)
- *Como Ana, quero saber quem consome mais.* As duas telas repetem KPIs: chamadas, latência e o mesmo gráfico diário.
- O menu "Monitorar" tem 3 itens (Chamadas, Uso, Tokens) com sobreposição, e o usuário não sabe qual abrir.
- Uso mostra "MCPs saudáveis 8/11, 2 precisam de atenção", e 8 + 2 ≠ 11.
- Tokens usa jargão como "Saída por descoberta" e "p95 das respostas", sem tooltip.
- O desktop tem 221 px de scroll e o celular 654 px.
- **Impacto: médio.**

### Configurações (`/settings`)
- A tela usa acordeões, está ok e não tem scroll.
- "Para trocar o email, fale com o suporte" não diz como contatar o suporte, o que é um pequeno beco sem saída.
- "Administradores precisam manter o MFA ativo" aparece sem ação para trocar o dispositivo autenticador.
- **Impacto: baixo.**

### Admin (`/admin`)
- O estado vazio "Nada por aqui." fica isolado no meio da tela, sem explicar como um template chega à revisão (via "Publicar conector").
- **Impacto: baixo.**

### Comportamento global
- **Links com id inválido** expõem jargão da API: `/endpoints/xyz` e `/skills/abc` mostram **"Validation failed (uuid is expected)"** com o botão "Tentar novamente", que repete o mesmo erro. Já `/installations/<uuid inexistente>` mostra "Instalação não encontrada" + "Tentar novamente", também sem um link "Voltar para Conectores". Credenciais faz certo: "Credencial não encontrada. Ela pode ter sido revogada…".
- **Sessão expirada no meio do uso:** `lib/api.ts` não trata 401. O usuário vê toasts de erro até recarregar, e só a carga inicial redireciona para o login (`app-shell.tsx:365-368`).
- **Rede caída:** a mensagem "Não foi possível conectar ao Plugway. Tente de novo." está boa.

## 3. Becos sem saída e correções sugeridas

| # | Situação | Hoje | Correção |
|---|---|---|---|
| 1 | O endpoint tem `{cep}` na URL, mas nenhum parâmetro mapeado | "Não foi possível resolver o destino." | Detectar `{var}` não mapeada, mostrar o campo no painel de teste e oferecer "Mapear parâmetro" ali mesmo |
| 2 | OAuth cancelado ou negado no provedor | Redireciona para a lista com o toast `access_denied` | Voltar para `/installations/{id}`, traduzir o motivo ("Você cancelou a autorização") e mostrar o botão "Tentar de novo" |
| 3 | Chamada "Negado" ou "Falha" nos logs | Sem motivo, sem trace_id, sem link | Mostrar o motivo e o trace_id, com os botões "Editar escopo da credencial" e "Abrir conector" |
| 4 | Token perdido ou vazado | Não existe "rotacionar" (o grep não encontra nada). É preciso criar outra credencial e refazer todo o escopo | "Gerar novo token" na credencial, mantendo o escopo |
| 5 | "Salvar permissões" no offcanvas e saída da página | Perde tudo sem aviso | Gravar direto ou mostrar uma barra fixa "Alterações não salvas" e proteger a navegação com `beforeunload` |
| 6 | API interna no import ("Endereço interno… não permitido") | O usuário fica parado | Sugerir "Cole o arquivo JSON/YAML" com um link para a aba |
| 7 | URL sem protocolo (conector remoto ou import) | "URL inválida" / "caracteres proibidos" | Completar `https://` automaticamente ou dizer "Inclua https://" |
| 8 | Id inválido na URL | "Validation failed (uuid is expected)" e um retry inútil | Mostrar "não encontrado" amigável e o link para a lista |
| 9 | Excluir segredo em uso | "não podem ser excluídos" | Listar os endpoints que o usam dentro do modal |
| 10 | Sessão expirada (401) durante o uso | Toasts repetidos | Interceptar 401 e redirecionar para `/login?next=` |
| 11 | Erro do campo em formulário longo | Só o toast "Dados inválidos" | Rolar e focar o primeiro campo com erro e resumir os erros no toast |
| 12 | Trocar o email | "fale com o suporte" sem contato | Link ou email do suporte |

## 4. Top 10 problemas de experiência (por impacto)

1. **Editar credencial: salvar em dois níveis, sem proteção de saída.** "Salvar permissões" não salva, e o botão real fica 983 px abaixo. Risco de perder trabalho e de achar que mudou um acesso que não mudou.
2. **Selos "leitura" e descrições contraditórios** (`delete-pages` aparece como "Somente leitura"). Marina libera escrita achando que é leitura. É um problema de segurança.
3. **Permissão total por padrão** ao vincular um conector, e "Todas" vira `null` (provavelmente inclui tools futuras), sem aviso.
4. **Endpoint com variável de URL não testável** e sem caminho de correção. Teste e edição ficam separados, longe do "estilo Postman".
5. **Chamadas sem diagnóstico acionável:** sem motivo, sem trace_id e sem link para corrigir a credencial ou o conector.
6. **Skills: 14 a 17 páginas de checkboxes** no pacote e na credencial, sem categorias e com "selecionar todas" ligado por padrão.
7. **Lista de credenciais pouco confiável:** "Saudável" ignora conectores com erro, "nunca usada" aparece com 120 chamadas, chips sem contagem e ações escondidas no celular.
8. **OAuth com falha devolve o usuário para a lista** com um código bruto, sem contexto do conector.
9. **Scroll excessivo:** serviço de API com 3.114 px no celular, tools do Notion com 1.425 px no desktop (2.297 px no celular), pacote de skills com 682 px, credencial com 983 px. Falta agrupar e categorizar endpoints, tools e skills.
10. **Mensagens técnicas e duplicação de navegação:** "Validation failed (uuid…)", "caracteres proibidos ou fragmento", "Secret/Variable" e os três itens de monitoramento sobrepostos (Chamadas, Uso, Tokens) com números que não batem entre telas.
