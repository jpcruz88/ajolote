---
name: Resumen de WhatsApp
description: Panel de mensajería para operar rápido, con un solo verde esmeralda sobre neutros fríos.
colors:
  emerald: "#008069"
  emerald-deep: "#006c58"
  on-emerald: "#ffffff"
  mint-bubble: "#d9fdd3"
  mint-ink: "#0a5c49"
  canvas: "#f0f2f5"
  chat-ground: "#e6ebee"
  surface: "#ffffff"
  hover-wash: "#f5f6f6"
  ink: "#111b21"
  ink-soft: "#54656f"
  hairline: "#e9edef"
  avatar-grey: "#dfe5e7"
  notice: "#fff3cd"
  on-notice: "#7a5b00"
  error: "#b3261e"
  error-wash: "#fde8e6"
typography:
  brand:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1.2rem"
    fontWeight: 700
    lineHeight: 1.45
    letterSpacing: "-0.01em"
  report-title:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.3
  title:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1.05rem"
    fontWeight: 600
    lineHeight: 1.25
  body:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "0.85rem"
    fontWeight: 600
    lineHeight: 1.45
  timestamp:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "0.72rem"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "tnum"
rounded:
  bubble: "12px"
  field: "10px"
  card: "12px"
  pill: "999px"
  circle: "50%"
spacing:
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "24px"
components:
  button-primary:
    backgroundColor: "{colors.emerald}"
    textColor: "{colors.on-emerald}"
    rounded: "{rounded.pill}"
    padding: "0 22px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.emerald-deep}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.emerald}"
    rounded: "{rounded.pill}"
    padding: "0 22px"
    height: "44px"
  button-secondary-hover:
    backgroundColor: "{colors.mint-bubble}"
  filter-pill:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink-soft}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "44px"
  filter-pill-selected:
    backgroundColor: "{colors.mint-bubble}"
    textColor: "{colors.mint-ink}"
  search-field:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "8px 14px 8px 42px"
    height: "44px"
  chat-row:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    padding: "10px 16px"
    height: "72px"
  chat-row-hover:
    backgroundColor: "{colors.hover-wash}"
  avatar:
    backgroundColor: "{colors.avatar-grey}"
    textColor: "{colors.ink-soft}"
    rounded: "{rounded.circle}"
    size: "48px"
  bubble-incoming:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.bubble}"
    padding: "6px 10px 5px"
  bubble-outgoing:
    backgroundColor: "{colors.mint-bubble}"
    textColor: "{colors.ink}"
    rounded: "{rounded.bubble}"
    padding: "6px 10px 5px"
  status-block:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "10px 14px"
  status-block-error:
    backgroundColor: "{colors.error-wash}"
    textColor: "{colors.error}"
  report-sheet:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "8px 20px 20px"
---

# Design System: Resumen de WhatsApp

## Overview

**Creative North Star: "La app de mensajes de siempre"**

El panel se parece a una app de mensajería que la persona ya sabe usar: lista de chats con avatares a la izquierda, chat a la derecha, burbujas sobre un fondo liso. La herramienta desaparece dentro de la tarea (modo operar): se entra, se elige un chat y se pide el resumen. El verde esmeralda es el único acento y habla siempre del mismo tipo de cosa: lo que se puede tocar o lo que es "mío" (marca, botones, selección, burbuja saliente, enlaces, foco).

La superficie es plana y fría: neutros azulados, blanco, píldoras y círculos. La profundidad es mínima; solo las burbujas, la pastilla de día y la hoja del reporte llevan una sombra casi imperceptible. Claro y oscuro siguen al sistema y comparten roles, no valores. Rechaza el gris y negro sin carácter del prototipo anterior.

**Key Characteristics:**
- Un solo acento verde; el color de estado (aviso ámbar, error rojo) aparece solo cuando hay un estado que comunicar.
- Formas redondas: píldoras para toda acción y filtro, círculos para avatares, esquinas suaves para burbujas y hojas.
- Tipografía del sistema, una sola familia, jerarquía por peso y tamaño.
- Objetivos táctiles de 44 px en móvil que bajan a 36 a 38 px en escritorio.
- Móvil: una pantalla a la vez; escritorio (desde 900 px): dos columnas, 360 px y el resto.

## Colors

Un verde esmeralda profundo sobre neutros fríos; el fondo del chat es un gris azulado liso, igual en panel, conversación y reporte.

### Primary
- **Esmeralda de Mensajería** (#008069 claro, #00a884 oscuro): marca, botón primario, botón secundario (borde y texto), enlaces, foco, casillas, círculo de las tareas.
- **Esmeralda Profundo** (#006c58 claro, #06cf9c oscuro): solo hover del primario y de enlaces.
- **Sobre Esmeralda** (#ffffff claro, #111b21 oscuro): texto sobre el relleno verde.

### Secondary
- **Menta de Burbuja** (#d9fdd3 claro, #005c4b oscuro): burbuja saliente y fondo de hover del botón secundario.
- **Menta de Selección** (#d9fdd3 claro, #103529 oscuro) con tinta (#0a5c49 claro, #5fd9a5 oscuro): píldora de filtro elegida, avisos correctos y la sincronización terminada.

### Neutral
- **Lienzo** (#f0f2f5 claro, #0b141a oscuro): fondo de página, barras superiores, campos de búsqueda, píldoras sin elegir, bloques de estado.
- **Fondo de Chat** (#e6ebee claro, #0b141a oscuro): detrás de las burbujas y del resultado del chat.
- **Superficie** (#ffffff claro, #202c33 oscuro): burbuja entrante, hoja del reporte, campos de fecha. La columna lateral es #ffffff / #111b21.
- **Tinta** (#111b21 claro, #e9edef oscuro) y **Tinta Suave** (#54656f claro, #8696a0 oscuro): texto principal y secundario.
- **Línea Fina** (#e9edef claro, #222d34 oscuro): separadores y bordes.
- **Gris de Avatar** (#dfe5e7 claro, #3b4a54 oscuro) con tinta (#54656f / #d1d7db).
- **Aviso** (#fff3cd, tinta #7a5b00; oscuro #3b3210 y #f5d77a): citas de mensaje y avisos.
- **Error** (#b3261e sobre #fde8e6; oscuro #ff9a90 sobre #3a1c19).
- **Autores de grupo** (cinco tintas para el nombre de quien escribe, `--t0` a `--t4`): #9a3412, #1d4ed8, #7e22ce, #15803d, #be123c (oscuro #fdba74, #93c5fd, #d8b4fe, #86efac, #fda4af). Solo texto del autor en burbujas de grupo.

### Named Rules
**The One Green Rule.** El verde esmeralda es el único acento. Un segundo matiz de color solo entra como estado (aviso, error) o como identificación de autor en grupos, nunca como decoración.

**The Same Roles, Two Palettes Rule.** Cada color es un rol (`--acento`, `--barra`, `--sup`...) con un valor claro y otro oscuro definidos juntos en `src/estilos.js`. Ninguna superficie fija un valor propio.

## Typography

**Fuente única:** `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`. Sin archivos externos, por restricción del producto; la jerarquía sale del peso y el tamaño.

### Hierarchy
- **Brand** (700, 1.2rem, -0.01em): nombre del panel en la cabecera lateral.
- **Report title** (700, 1.5rem, 1.2): título del reporte.
- **Headline** (700, 1.25rem, 1.3): secciones del reporte (Tareas, Temas).
- **Title** (600, 1.05rem, 1.25): nombre del chat en la barra superior; en la conversación 1.2rem a 650.
- **Body** (400, 15px, 1.45): panel y lista. El reporte y la conversación heredan 16px a 1.6 de la base compartida.
- **Label** (600, .85rem): etiquetas de campo y encabezados de tabla.
- **Meta** (400, .85rem, color Tinta Suave): último reporte, detalle de fila, conteos.
- **Timestamp** (400, .72rem, cifras tabulares): hora dentro de la burbuja.
- Los botones y píldoras van en 600 a 650.

## Layout

Móvil primero, una pantalla a la vez (lista o chat) bajo 900 px. Desde 900 px, rejilla de dos columnas: lateral de 360 px con lista desplazable y panel derecho que ocupa el resto, con alto 100dvh. El contenido del reporte tiene máximo 44rem (68rem en la variante ancha de dos columnas desde 800 px); la conversación, 52rem.

Ritmo de espacio observado: 8, 10, 12, 14, 16, 24 px. Filas de chat de 72 px con separador que empieza bajo el texto (a 78 px). Barra superior de 60 px, pegajosa. Formularios en rejillas de dos columnas iguales para fechas.

## Elevation & Depth

Plano, con capas tonales: lienzo, superficie y fondo de chat separan por color. La sombra existe solo para despegar elementos pequeños del fondo de chat.

**Shadow Vocabulary**
- `0 1px 1px rgba(11,20,26,.13)`: burbujas y pastilla de día.
- `0 1px 2px rgba(11,20,26,.12)`: hoja del reporte.

**The Barely There Rule.** Ninguna sombra pasa de 2 px de desenfoque ni lleva desplazamiento duro. Al imprimir se quitan.

## Shapes

Todo lo accionable es píldora (999px): botones, filtros, búsqueda, campos de día en la conversación. Los avatares y el logo son círculos. Burbujas y hojas usan 12px; campos y bloques de estado, 10px; la pastilla de día y los medios dentro de burbujas, 8px. La burbuja tiene una esquina de 3px del lado de quien habla (arriba a la izquierda las entrantes, arriba a la derecha las salientes). Los separadores son líneas de 1px en Línea Fina.

## Components

### Buttons
Píldora de 44 px (38 px en escritorio), padding horizontal 22 px, peso 650. **Primario**: relleno esmeralda, texto Sobre Esmeralda; hover a Esmeralda Profundo. **Secundario**: transparente con borde y texto esmeralda; hover rellena de menta. **Enlace**: sin caja, esmeralda subrayado. Deshabilitado a 55% de opacidad. Cargando: anillo giratorio de 16 px antes del texto. Foco: contorno esmeralda de 2px con desplazamiento de 2px.

### Filter pills
Píldoras de 44 px (36 px escritorio), fondo Lienzo y texto Tinta Suave; hover Hover y Tinta. Elegida: fondo Menta de Selección y tinta de menta. Son radios ocultos con etiqueta; el foco de teclado se dibuja en la píldora.

### Search
Campo píldora de 44 px con lupa SVG de 18 px a la izquierda, fondo Lienzo y borde transparente; el borde pasa a esmeralda con foco.

### Chat row
Fila de 72 px: avatar de 48 px, nombre en 500 a 1rem (una línea), detalle en .85rem Tinta Suave con cifras tabulares. Hover en Hover; la fila activa va en Lienzo. En móvil termina con una flecha SVG.

### Chat top bar
Barra pegajosa de 60 px en Lienzo con borde inferior: flecha de regreso circular (solo móvil), avatar de 40 px, nombre y meta. Debajo, la barra de periodo sobre la columna lateral con píldoras y «Generar resumen» primario.

### Status blocks
Bloque de 10px de radio con padding 10 x 14. Neutro en Lienzo, correcto en menta, error en rojo suave. La sincronización añade una barra de progreso de 6 px con acento esmeralda.

### Message bubbles (signature)
Entrante en Superficie alineada a la izquierda; saliente en Menta de Burbuja a la derecha; máximo 86% del ancho; autor en 650 con una de las cinco tintas; hora a la derecha. Los medios ausentes son un bloque de 8px de radio con ícono SVG. Entre días, una pastilla centrada de 8px de radio.

### Report sheet and tasks
Hoja Superficie de 12px de radio con sombra tenue sobre el Lienzo. Las tareas son una tabla de filas con un círculo vacío esmeralda de 16 px antes del texto; en móvil se apilan y la tabla se desarma. Las citas son una píldora ámbar pequeña (Aviso).

## Do's and Don'ts

### Do:
- **Do** usar los roles de color de `TOKENS` (`--acento`, `--barra`, `--sup`...), sin valores sueltos, para que claro y oscuro funcionen.
- **Do** dar a toda acción forma de píldora (999px) y mínimo 44 px de alto en móvil.
- **Do** poner el verde solo en lo tocable, la marca, el foco y la burbuja saliente.
- **Do** mantener íconos como SVG de trazo de 1.75 y esquinas redondeadas, en `currentColor`.
- **Do** respetar `prefers-reduced-motion`: transiciones de .15 s y un único giro de carga.

### Don't:
- **Don't** agregar un segundo color de acento ni gradientes decorativos.
- **Don't** usar emojis ni glifos como íconos.
- **Don't** hacer tarjetas idénticas repetidas como estructura de la página; la lista es de filas con separador.
- **Don't** poner sombras con desplazamiento duro ni mayores a 2 px de desenfoque.
- **Don't** sumar fuentes o archivos externos: la página es HTML, CSS y JS en línea.
- **Don't** poner etiquetas pequeñas en mayúsculas sobre los títulos.
