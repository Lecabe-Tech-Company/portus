---
name: Plugway
description: Sistema de interface do painel de ferramentas e skills para agentes.
colors:
  forest: "#0F3D3A"
  golden: "#F4B13B"
  canvas: "#FAF7F2"
  surface: "#FFFFFF"
  title: "#0D2624"
  text: "#273D3B"
  muted: "#60726F"
  border: "#E6DDD0"
typography:
  body:
    fontFamily: "Bricolage Grotesque, sans-serif"
    fontSize: "14px"
    lineHeight: "1.48"
  code:
    fontFamily: "Geist Mono, monospace"
    fontSize: "12.5px"
    lineHeight: "1.6"
rounded:
  control: "8px"
  card: "10px"
  modal: "14px"
components:
  button-primary:
    backgroundColor: "{colors.forest}"
    textColor: "{colors.canvas}"
    rounded: "{rounded.control}"
---

# Plugway

## Overview

A landing apresenta o produto e conduz à conexão. No painel, a tarefa atual determina o título e a ação principal. A autenticação mantém uma coluna de leitura com rótulos persistentes. O tema claro usa fundo areia e a navegação verde. O escuro mantém as mesmas funções e troca o acento primário por dourado.

## Colors

Use os tokens semânticos de `app/globals.css`. O texto de um controle selecionado usa `--on-accent` para acompanhar a troca de tema. Resultado, falha e limitação sempre têm rótulo textual. Reserve a cor de perigo para uma falha ou ação destrutiva. Placeholders sobre superfícies claras usam `#5E706D`.

## Typography

Use Bricolage Grotesque nos títulos, rótulos e corpo. Use Geist Mono em identificadores, caminhos e exemplos de terminal. Títulos de tela variam de 24 a 32 px. Descrições no cabeçalho chegam a 68 caracteres de largura. Permita quebra de URLs, nomes de pacote e erros longos.

## Layout

O painel usa uma barra lateral de 248 px no desktop, recolhível para 64 px. Em telas abaixo de 1024 px, o menu abre como painel lateral. Disponha ações em uma nova linha quando a largura for insuficiente. Tabelas extensas rolam dentro do próprio contêiner. A seleção de skills oferece busca e páginas de dez itens. A seleção em lote informa quantos resultados do filtro serão afetados.

## Elevation & Depth

Linhas de 1 px delimitam grupos e tabelas. A página mantém as seções no mesmo plano. Diálogos usam o token de sombra modal e uma camada de fundo para destacar a tarefa ativa.

## Shapes

Os controles usam raio de 8 px, os cartões e tabelas 10 px e os diálogos 14 px. Navegação, consentimento e autenticação compartilham cores de foco e formas de campos.

## Components

- `PageHeader` apresenta a tarefa, navegação estrutural e ações. A descrição aceita origens e nomes longos.
- `FormField` associa rótulo, ajuda e erro ao controle. `Button` bloqueia reenvio e anuncia processamento. O formulário de autenticação reutiliza o botão primário.
- `SkillPicker` serve à publicação, ao token manual e ao consentimento OAuth. Exibe a contagem global mesmo durante a busca.
- `EmptyState`, `Skeleton` e `ErrorState` distinguem coleção vazia, carregamento e falha recuperável. O texto de recuperação identifica a ação disponível.
- Transições de foco, seleção e navegação são curtas. A folha global atende `prefers-reduced-motion`. Consultas periódicas aguardam a aba ficar visível para atualizar.

## Do's and Don'ts

Mantenha a diferença entre importar um pacote, publicar uma revisão e conceder acesso à credencial. Compare os testes de Codex e Claude Code por revisão e ação. Registre limitações e data do resultado. Quando uma distribuição exigir instalador, mostre essa informação antes da seleção.
