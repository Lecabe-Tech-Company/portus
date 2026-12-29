# Conectar integrações empresariais no Plugway

## Configuração por empresa

1. Abra **Marketplace** e escolha **MCP** ou **APIs REST**. A marca **Oficial do Plugway** identifica entradas mantidas no código.
2. Para MCP, selecione **Conectar**, autorize a conta da empresa e confira as ferramentas descobertas. Para REST, abra **Ver endpoints → Importar API**, revise a URL base sugerida, selecione os endpoints e salve a configuração reutilizável.
3. Em **APIs → Configurações**, abra a API e use **Criar instância** para cada empresa ou loja. Configure autorização OAuth ou cabeçalhos secretos na instância. Os endpoints são criados em rascunho, com retorno de metadados. Teste com um registro conhecido antes de habilitar os endpoints para agentes e permitir os campos de resposta necessários ao fluxo.
4. Em **Credenciais**, dê ao agente acesso somente à instalação e aos endpoints necessários. Quando usar o conector **Plugway REST**, selecione os endpoints do serviço que o agente poderá chamar. Valide uma execução antes de agendar o fluxo no orquestrador utilizado pela empresa.
5. Repita a autorização para cada empresa ou loja. Guarde chaves e tokens apenas na configuração privada do cliente ou em **Segredos e variáveis**. Use origens HTTPS exatas nas referências a segredos.

**Importar integração** no Marketplace também oferece MCP por URL e importação de OpenAPI, Swagger ou coleção Postman para integrações privadas.

## Credenciais dos conectores empresariais

| Sistema | Onde obter e como configurar |
| --- | --- |
| Omie | No [portal Omie](https://developer.omie.com.br/service-list/), localize o aplicativo da empresa e copie o App Key e o App Secret. Preencha os dois campos secretos sugeridos na autenticação da instância. O Plugway monta o JSON de consulta só para as quatro rotas cadastradas de clientes, produtos, contas a pagar e a receber. Para a paginação use `pagina` e `registros_por_pagina` no corpo. |
| Conta Azul | [Cadastre a aplicação](https://developers.contaazul.com/auth) e copie o Client ID e o Client Secret. Autorize a empresa no serviço REST via OAuth 2.0, com URLs e permissões do portal da Conta Azul. |
| Bling | [Cadastre o aplicativo](https://developer.bling.com.br/aplicativos), registre a URI de callback do Plugway e habilite as permissões de leitura de produtos, contatos e pedidos de venda correspondentes aos endpoints escolhidos. |
| Nuvemshop | Para o [MCP Admin](https://nuvemshop.dev/ai-agents/admin-mcp), clique em **Autorizar** e selecione a loja. Para [REST](https://nuvemshop.dev/api/authentication), crie e instale o app parceiro, copie o token e anote o `user_id` da resposta OAuth como `storeId`. Use `Authorization: Bearer …` e o `User-Agent` do app. Ative apenas os escopos necessários, como `read_orders` e `read_products`. |
| Asaas | [Gere uma chave](https://docs.asaas.com/reference/listar-cobrancas) no painel do ambiente correspondente. Use o campo secreto `access_token` e informe o `User-Agent` do seu aplicativo. O sandbox usa `https://api-sandbox.asaas.com/v3` e uma chave própria. |
| VTEX | [Gere uma chave de aplicação](https://developers.vtex.com/docs/guides/api-authentication-using-application-keys) com perfil de leitura de pedidos. Informe a URL da conta e preencha os campos secretos `X-VTEX-API-AppKey` e `X-VTEX-API-AppToken`. |
| Focus NFe | No painel, copie o token de produção ou homologação. [Use autenticação Basic](https://doc.focusnfe.com.br/reference/autenticacao) com o token como usuário e senha vazia. O campo secreto Authorization recebe `Basic <base64 de token:>`. |
| Gupy | Solicite ao administrador da empresa [um token de integração](https://developers.gupy.io/reference/authentication) com acesso aos recursos usados. Preencha o Authorization secreto com o prefixo `Bearer`. A consulta de candidaturas deve ficar limitada aos agentes responsáveis pelo processo seletivo. |
| Factorial | [Crie uma chave de API](https://apidoc.factorialhr.com/docs/api-keys), limite as permissões ao cadastro consultado e preencha `x-api-key` como segredo. |
| BambooHR | [Obtenha uma chave](https://documentation.bamboohr.com/reference/get-employees-directory) de um usuário com acesso ao diretório. Configure `https://SUA_EMPRESA.bamboohr.com` e autenticação Basic com a chave como usuário e `x` como senha. O campo secreto recebe `Basic <base64 de chave:x>`. |
| QuickBooks Online | No portal Intuit, crie um aplicativo com [acesso à API de contabilidade](https://developer.intuit.com/app/developer/qbo/docs/api/accounting/all-entities/account). Autorize com `com.intuit.quickbooks.accounting` e use o `realmId` da empresa como `companyId`. |

## Variáveis e callbacks de OAuth

O MCP Admin da Nuvemshop registra seu cliente OAuth automaticamente. O Plugway tem o issuer da Nuvemshop cadastrado no código e verifica os endpoints OAuth anunciados. Os modelos REST empresariais usam credenciais por serviço da empresa e podem ser configurados na interface sem variáveis de ambiente adicionais.

Para REST com OAuth Authorization Code, defina a URI de redirecionamento no aplicativo do fornecedor como `APP_URL + /api/rest-services/oauth/callback`. Copie as URLs de autorizar e trocar o token da documentação do fornecedor, informe os escopos e salve o Client ID e o Client Secret na configuração do serviço. Em seguida, clique em **Autorizar** e escolha a empresa ou a conta correta.

Para os MCPs configurados com um app compartilhado pelo Plugway, use `PLUGWAY_OAUTH_<PROVEDOR>_CLIENT_ID` e, quando exigido pelo fornecedor, `PLUGWAY_OAUTH_<PROVEDOR>_CLIENT_SECRET`. A callback destes MCPs é `APP_URL + /api/oauth/upstream/callback`. Veja a [configuração de Google, GitHub e Slack no Coolify](./OAUTH-APPS-COOLIFY.md).

## Primeiros fluxos para validar com as empresas

- **Comércio e financeiro.** Leia pedidos da Nuvemshop e compare com as vendas registradas no Bling ou Conta Azul. Confronte cobranças do Asaas e contas a receber do Omie em uma planilha ou relatório.
- **Fiscal.** Consulte no Focus NFe o status das notas ligadas a vendas e alerte a operação sobre rejeições ou pendências.
- **RH.** Acompanhe vagas e candidaturas na Gupy e cruze o status de onboarding com o diretório de BambooHR ou o cadastro de Factorial quando houver autorização.
