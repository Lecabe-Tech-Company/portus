# Plugway Design System — MASTER

> Fonte única de verdade visual, semântica e de interação para toda a interface do Plugway (baseada em `ui-ux-pro-max` · estilo **Minimalism & Swiss Warm Editorial**).

## 1. Paleta de Cores & Contraste (WCAG 2.1 AA)

| Token | Light Mode (Padrão) | Dark Mode (grafite) | Papel Semântico |
|---|---|---|---|
| `--background` | `#FAF7F2` | `#101113` | Canvas principal |
| `--surface` | `#FFFFFF` | `#191A1D` | Linhas de tabela, inputs, modais, offcanvas |
| `--surface-warm` | `#F2E6D6` | `#26272B` | **Warm Sand** — destaques suaves, chips, header de tabela |
| `--surface-muted` | `#F6F6F7` | `#222327` | Hover de linha, fundo secundário |
| `--sidebar` | `#0F3D3A` | `#121315` | **Deep Forest** — navegação lateral persistente |
| `--sidebar-active` | `rgba(244, 177, 59, 0.16)` | `rgba(244, 177, 59, 0.18)` | Item ativo na sidebar (acento **Golden Hour**) |
| `--accent` | `#0F3D3A` | `#F4B13B` | Ação primária |
| `--on-accent` | `#FAF7F2` | `#101113` | Texto sobre ação primária (contraste > 10:1) |
| `--golden` | `#F4B13B` | `#F4B13B` | **Golden Hour** — destaque visual / atenção |
| `--golden-text` | `#8A5A00` | `#F4B13B` | Texto de aviso acessível sobre fundo claro/escuro (>= 4.5:1) |
| `--terracotta` | `#E0745E` | `#E0745E` | **Terracotta Clay** — indicador / borda / dark error |
| `--danger` | `#A93E29` | `#E0745E` | Texto e ação destrutiva (>= 5.2:1 em ambos os modos) |
| `--positive` | `#166534` | `#4ADE80` | Estado saudável / sucesso |
| `--border` | `#E6DDD0` | `#1B4743` | Hairline principal entre seções e linhas |
| `--border-strong` | `#D4C6B2` | `#27615B` | Borda de foco/hover em inputs |
| `--title` | `#0D2624` | `#F6F6F7` | Títulos e texto principal |
| `--text` | `#283D3B` | `#DEDFE3` | Texto corrido |
| `--muted` | `#627370` | `#8FA8A5` | Metadados e legendas |

### Regras Críticas de Contraste
- Nunca usar `#F4B13B` (Golden Hour) como texto sobre fundo claro (`#FFFFFF` / `#FAF7F2` / `#F2E6D6`). Usar `#0F3D3A` sobre fundo `#F4B13B`, ou `--golden-text` (`#8A5A00`) para texto sobre claro.
- Nunca usar `#E0745E` como texto pequeno sobre fundo claro; usar `--danger` (`#A93E29`).

## 2. Superfícies e tipografia
- A área principal do aplicativo usa largura fluida até 2160 px, com as mesmas margens em todas as rotas. Campos de formulário e parágrafos podem ter uma medida de leitura menor.
- Indicadores e conjuntos de registros podem compartilhar uma superfície delimitada. No celular, priorizar rótulos junto aos valores e detalhes sob demanda.
- Bricolage Grotesque para a interface e Geist Mono para código.

## 3. Glossário Oficial da Interface
- **Conector** = servidor/template MCP (`Installation` / `Template`)
- **Ferramenta** = tool exposta por um Conector (`Tool`)
- **API** = serviço/app REST (`RestService`)
- **Endpoint** = rota HTTP pertencente a uma API (`RestEndpoint`)
- **Secrets & Variables** = `Secret` (confidencial, origens HTTPS) e `Variable` (não confidencial)
- **Credencial** = acesso de um agente (`Token` ou `OAuth`)

## 4. Padrões de Interação
- **DataTables**: cabeçalho suave (`--surface-muted`), linhas clicáveis com hover quente, sem borda externa pesada.
- **Offcanvas de gestão densa** (ex.: Ferramentas/Endpoints por Conector): `w-full md:w-[50vw] xl:w-[30vw] min-w-[360px]`, grid de checkboxes, busca, ações rápidas e rodapé fixo com `Salvar`.
- **Acessibilidade**: `focus-visible` obrigatório, navegação completa por teclado (`Tab`, `Esc`), `aria-current="page"`, `prefers-reduced-motion`, sem emojis como ícones (apenas SVG Lucide / marcas oficiais).
