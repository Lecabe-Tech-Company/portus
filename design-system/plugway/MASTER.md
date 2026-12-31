# Plugway Design System — MASTER

> Fonte única de verdade visual, semântica e de interação para toda a interface do Plugway. Os valores moram em `apps/web/app/globals.css`; este documento explica para que serve cada um.

## 1. Paleta e contraste (WCAG 2.1 AA)

Três cores de identidade sobre neutros quentes: **grafite** `#22211F` (base e texto), **cobre** `#F2A17B` (ação primária, seleção em aba, foco) e **líquen** `#C4CC97` (só ferramentas e skills).

| Token | Claro (padrão) | Escuro | Papel |
|---|---|---|---|
| `--background` | `#F6F3EE` | `#22211F` | Página |
| `--surface` | `#FFFFFF` | `#2C2A27` | Campos, menus, diálogos e painéis laterais |
| `--tile` | `#E9E3D9` | `#2F2D2A` | Peças e blocos que se separam da página pela cor |
| `--surface-hover` | `#E8E3DB` | `#3A3733` | Linha ou item sob o ponteiro |
| `--selected` | `#D0C5B4` | `#524D45` | Item escolhido numa lista |
| `--sidebar` | `#EDE8E0` | `#1B1A18` | Navegação |
| `--sidebar-active` | `#D0C5B4` | `#45423E` | Página atual na navegação |
| `--border` / `--border-field` | `#DDD7CD` / `#CEC6B9` | `#45423E` / `#575249` | Linha entre itens / contorno de campo e de aba |
| `--accent` / `--on-accent` | `#F2A17B` / `#22211F` | iguais | Ação primária e o texto sobre ela |
| `--accent-soft` | `#FCE6DB` | `#46322A` | Fundo da ação secundária, com contorno em cobre |
| `--accent-strong` | `#97451F` | `#F2A17B` | Link e texto na cor da marca |
| `--supporting` | `#C4CC97` | `#C4CC97` | Ferramentas e skills |
| `--positive`, `--warning`, `--danger` | `#4B6420`, `#7A5200`, `#A3262A` | `#C4CC97`, `#F2C14E`, `#F4A79F` | Estado, sempre com ícone e texto |
| `--title`, `--text`, `--muted` | `#22211F`, `#3B3935`, `#5F5A52` | `#F4F1EC`, `#DDD8D0`, `#B3ADA3` | Texto |

### Regras de contraste
- `#F2A17B` nunca é cor de texto no tema claro. Use `--accent-strong`.
- Sobre cobre e líquen, o texto é grafite, nos dois temas.
- A cor de estado só reforça o ícone e o rótulo.

### Troca de tema
- As cores são registradas com `@property` e mudam juntas em 0,4 s, só enquanto o tema troca. Uma cor nova que muda no escuro entra na mesma lista em `globals.css`.

## 2. Superfícies, medidas e tipografia
- Grade de 8 pontos. Use 4 só como meio passo.
- Prefira conteúdo aberto na página, separado por uma linha fina. Evite cartão branco com borda: quando um bloco precisar de contorno, use `--tile`, sem borda.
- No computador, a tela cabe na janela e só a lista rola por dentro. A área principal é fluida até 2160 px.
- Anybody para a interface: títulos com largura 115% e peso 750 (`h1`, `h2` e a classe `display`), rótulos com peso 475. Geist Mono para código e identificadores.
- Sem texto em caixa alta e sem degradê.

## 3. Glossário Oficial da Interface
- **Conector** = servidor/template MCP (`Installation` / `Template`)
- **Ferramenta** = tool exposta por um Conector (`Tool`)
- **API** = serviço/app REST (`RestService`)
- **Endpoint** = rota HTTP pertencente a uma API (`RestEndpoint`)
- **Secrets & Variables** = `Secret` (confidencial, origens HTTPS) e `Variable` (não confidencial)
- **Credencial** = acesso de um agente (`Token` ou `OAuth`)

## 4. Padrões de interação
- **Navegação**: um item por assunto. Conectores e Monitoramento abrem uma segunda barra ao lado, com as páginas do assunto. No celular, cinco atalhos ficam embaixo e o último abre o menu completo.
- **Barra da página**: `PageHeader` mostra o nome da tela, a volta e as ações, e fica presa no topo. No celular as ações viram ícones ao lado do título.
- **Botões**: um primário por tela, em cobre cheio. Os secundários usam `outline`. Enquanto trabalha, o botão fica travado e mostra o andamento.
- **Carregamento**: skeleton com o formato do conteúdo. Spinner só em ação de duração imprevisível.
- **Estados**: toda tela prevê carregando, vazio (com o próximo passo), erro (com nova tentativa) e sucesso.
- **Ação destrutiva**: a confirmação diz o que deixa de funcionar.
- **Acessibilidade**: foco visível, teclado completo (`Tab`, `Esc`, setas nas abas), `aria-current="page"`, `prefers-reduced-motion`, ícones só em SVG.
