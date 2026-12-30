---
name: Plugway
description: Sistema de interface do painel de ferramentas e skills para agentes.
colors:
  graphite: "#22211F"
  copper: "#F2A17B"
  lichen: "#C4CC97"
  canvas: "#F6F3EE"
  surface: "#FFFFFF"
  tile: "#E9E3D9"
  title: "#22211F"
  text: "#3B3935"
  muted: "#5F5A52"
  border: "#DDD7CD"
typography:
  display:
    fontFamily: "Anybody, sans-serif"
    fontWeight: 750
    fontStretch: "115%"
  body:
    fontFamily: "Anybody, sans-serif"
    fontSize: "14px"
    lineHeight: "20px"
  code:
    fontFamily: "Geist Mono, monospace"
    fontSize: "12.5px"
    lineHeight: "1.6"
rounded:
  control: "8px"
  card: "12px"
  tile: "16px"
  modal: "16px"
components:
  button-primary:
    backgroundColor: "{colors.copper}"
    textColor: "{colors.graphite}"
    rounded: "{rounded.control}"
---

# Plugway

A paleta completa, as medidas e os padrões de interação estão em `design-system/plugway/MASTER.md`. Aqui fica o que ajuda a montar uma tela.

## Estrutura

- `components/shell` guarda a navegação. A lista de itens está em `navigation.ts`; a barra lateral, a segunda barra e os atalhos do celular leem dela.
- `PageHeader` é a barra da página: nome da tela, volta (`back` ou `breadcrumbs`), `search` quando a busca abre a tarefa, e ações. Descrição em texto simples fica só para leitor de tela.
- A barra lateral tem 248 px, recolhida 64 px. Abaixo de 1024 px ela dá lugar aos atalhos embaixo e ao menu em painel.

## Componentes

- `FormField` associa rótulo, ajuda e erro ao controle. `Button` bloqueia reenvio e anuncia o andamento.
- `Tabs` são sublinhadas. Use-as para trocar de conteúdo, e um grupo de botões para filtrar.
- `StatusBadge` mostra estado com ícone e texto, sem fundo. `Badge` classifica (tipo, origem).
- `KpiStrip`, `Panel` e `Table` ficam abertos na página, com linhas finas.
- `SkillPicker` serve à publicação, ao token manual e ao consentimento OAuth, e mantém a contagem global durante a busca.
- `EmptyState`, `Skeleton` e `ErrorState` distinguem coleção vazia, carregamento e falha recuperável.

## Cuidados

Permita quebra de URLs, nomes de pacote e erros longos. Mantenha a diferença entre importar um pacote, publicar uma revisão e conceder acesso à credencial. Registre limitações e data do resultado. Quando uma distribuição exigir instalador, mostre isso antes da seleção.
