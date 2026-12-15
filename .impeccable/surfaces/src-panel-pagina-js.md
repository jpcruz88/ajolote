---
version: 1
slug: "src-panel-pagina-js"
primary_target: "src/panel-pagina.js"
related_targets: ["src/estilos.js","src/conversacion.js","src/reporte.js"]
---

# Surface brief: panel de Resumen de WhatsApp (rediseño)

Mode: operate. Audience: una persona que atiende clientes por WhatsApp, entre conversaciones (celular) y al cierre del día (escritorio).
Job: elegir un chat entre ~300, pedir su resumen o leer su conversación. Constraint: un solo HTML/CSS/JS en línea, sin dependencias, claro/oscuro, móvil y escritorio.
Pinned by the user (their words): «Cambio total del aspecto», «Como WhatsApp o Telegram», y les molesta lo plano, la lista de chats, el celular y los reportes/conversación.

## Direction contract

THESIS: El panel se siente como una app de mensajería que el usuario ya sabe usar (lista de chats con avatares a la izquierda, chat a la derecha); rechaza el gris-y-negro sin carácter del prototipo actual.
OWN-WORLD: Verde esmeralda profundo como único acento (#008069 claro, #00a884 oscuro) sobre neutros fríos (#f0f2f5, blanco; #0b141a, #111b21, #202c33 en oscuro); burbujas entrantes blancas y salientes verde claro sobre un fondo de chat liso; avatares circulares grises; píldoras de filtro con selección verde suave; botones píldora.
STORY: Entra, ve sus chats ordenados por reciente, toca uno y ve arriba quién es y abajo pide el resumen o abre la conversación; el avance de sincronización y los avisos hablan en la misma voz.
FIRST VIEWPORT: Escritorio: columna de chats de 360 px (cabecera con marca, búsqueda, filtros, lista de filas de 72 px con avatar de 48 px) y panel derecho con estado vacío; chat abierto: barra superior con avatar, nombre y meta, barra de periodo con «Generar resumen» primario, y el resultado ocupa el resto. Móvil: la lista a pantalla completa; el chat con barra superior fija y flecha de regreso.
FORM: canon de la categoría (mensajería), pinned: seed: none (pinned), «Como WhatsApp o Telegram».
FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
