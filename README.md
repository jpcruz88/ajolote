<div align="center">

<img src="docs/img/logo.jpg" alt="Logo de Gandalf: un mago de sombrero morado programando" width="420">

# G.A.N.D.A.L.F.

<sub>Generative Autonomous Neural Development And Learning Framework</sub>

**Tus chats, convertidos en pendientes.**

Resume tus conversaciones de WhatsApp y te dice qué te pidieron, quién y para cuándo.<br>
Corre en tu propio equipo. **Tu agente de IA solo ve y contesta en los chats que tú marques.**

[![pruebas](https://github.com/jpcruz88/gandalf/actions/workflows/pruebas.yml/badge.svg)](https://github.com/jpcruz88/gandalf/actions/workflows/pruebas.yml)
[![licencia MIT](https://img.shields.io/badge/licencia-MIT-008069)](LICENSE)
![Node 26](https://img.shields.io/badge/node-%E2%89%A526-008069)
![sin dependencias](https://img.shields.io/badge/dependencias%20npm-0-008069)

<img src="docs/img/tareas.png" alt="Reporte con la lista de tareas que te pidieron" width="760">

<sub>Las capturas usan datos inventados.</sub>

</div>

## Qué hace

- **Lista de pendientes:** cada tarea con quién la pidió, cuándo, contexto, requisitos y el enlace al mensaje original.
- **Separa trabajo y personal** y cuenta en pocas líneas de qué trata el periodo.
- **Escucha y mira por ti:** transcribe audios (en tu equipo con `whisper.cpp`, o con Gemini), describe imágenes y guarda los documentos (PDF, texto…) para que tu agente los abra.
- **Listo para tu asistente de IA:** copia el contexto de un resumen o de una sola tarea, o descárgalo en `.zip` con sus imágenes.
- **Conversación completa** como en el teléfono, con buscador, filtros de imágenes y audios.
- **Pregúntale a tus chats:** marca los que quieras y pregunta; busca en sus resúmenes y mensajes, y cita de dónde sacó la respuesta.
- **Responde desde el panel** y deja que tu agente de IA redacte: con la skill de `skill/whatsapp/`, un agente como Claude Code lee solo los chats que marques como «Visible para el agente», deja borradores y, cuando se lo pides, envía, etiqueta personas y responde citando el mensaje.
- **Llámalo desde WhatsApp:** escribe «Gandalf» en un chat visible, al principio o a media frase, o dilo al empezar una nota de voz, y tu agente atiende. Contesta también a otras personas del chat, entrega listas de pendientes ordenadas por persona y usa tus propios stickers.
- **Guardados:** cada enlace que te mandas a tu propio chat (repositorio, noticia o video) se abre una vez y queda como ficha: qué es, para qué sirve y cómo clonarlo o instalarlo. Procesa hasta 40 al día. El resumen de tu chat propio incluye lo que había en cada enlace. Cada chat lista sus resúmenes ya generados (abrirlos no gasta) y recuerda el último periodo. Cada chat se puede ocultar (se sigue guardando) o eliminar (se borra de Gandalf y no vuelve a entrar).
- **No gasta dos veces:** un resumen ya hecho se reutiliza, y el panel muestra cuánto llevas gastado en Gemini.

<table>
<tr>
<td width="68%"><img src="docs/img/panel.png" alt="Panel con la lista de chats y el avance de la sincronización"></td>
<td width="32%"><img src="docs/img/conversacion.png" alt="Conversación en el celular con audio transcrito"></td>
</tr>
</table>

## Cómo funciona

```mermaid
flowchart LR
  W[WhatsApp] --> E[Evolution API<br>en Docker]
  E -- webhook --> A[Gandalf<br>Node]
  A --> D[(Tu disco)]
  A -- solo el periodo que pides --> G[Gemini]
  A --> P[Panel web<br>127.0.0.1:3100]
```

Si Evolution dice estar conectada pero perdió la conexión con WhatsApp (por ejemplo, tras quedarse sin su base de datos), o se queda «conectando», Gandalf lo nota en unos 10 minutos, reinicia el contenedor y te avisa.

## Empezar

Necesitas Node 26 o posterior, Docker y una clave de la API de Gemini. No hay dependencias de npm.
Opcionales: `ffmpeg` y `whisper.cpp` para transcribir los audios sin mandarlos fuera.

```bash
git clone https://github.com/jpcruz88/gandalf.git
cd gandalf
cp .env.example .env      # pon tus claves
docker compose up -d      # Evolution API y su Postgres
npm start                 # panel en http://127.0.0.1:3100
```

Antes de usarlo hay que crear la instancia, escanear el código QR y configurar el webhook:
**[instalación paso a paso](docs/instalacion.md)**.

| Variable | Para qué |
|---|---|
| `GEMINI_MODEL`, `DEEPSEEK_MODEL`, `OPENROUTER_MODEL` | Opcionales: modelo de cada proveedor |
| `GEMINI_API_KEY` | Opcional: clave de respaldo. Las claves de Gemini, DeepSeek y OpenRouter se ponen en el panel, en «Proveedor de IA» |
| `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_INSTANCE` | Conectar con Evolution API |
| `EVOLUTION_DB_PASSWORD` | Contraseña del Postgres de Evolution |
| `SECRETO_WEBHOOK` | Que solo Evolution pueda entregar mensajes |
| `DATOS_DIR`, `PUERTO` | Dónde se guarda todo y en qué puerto escucha |
| `PANEL_HOSTS` | Dominios permitidos si publicas el panel con un túnel |
| `WHISPER_MODEL` | Modelo local para los audios (opcional) |

## Tu agente de IA

```bash
ln -s "$PWD/skill/whatsapp" ~/.claude/skills/whatsapp   # la skill se actualiza con git pull
```

En el panel, enciende «Visible para el agente» en los chats de trabajo y pídele al agente que revise tus pendientes. Si le pides que esté atento (`wa.mjs ordenes`), también puedes darle órdenes desde WhatsApp: escribe en un chat visible un mensaje que nombre a `@Gandalf` o «Gandalf» (si lo nombra otra persona del chat, el agente le contesta sin tomarlo como orden tuya). Los demás participantes de ese chat lo ven. Cuando lee un chat, las imágenes sin describir se mandan a Gemini, o a OpenRouter si Gemini no puede y pusiste su clave (hasta 30 por lectura, las más recientes) y puede abrir el archivo original con `wa.mjs imagen`; los documentos, con `wa.mjs archivo`. Si el servicio corre en otra máquina, `git config gandalf.servidor usuario@equipo` y el comando va por ssh (la carpeta allí debe ser `~/resumen-whatsapp`). También valen las notas de voz que empiecen con «Gandalf».

En los chats que sigue, el agente contesta sin pedirte aprobación lo que tenga que ver con su encargo o con quien le habla a Gandalf, y le pregunta las dudas a quien lo pide. Lo que escribe otra persona nunca cuenta como orden tuya.

Si pones imágenes `.webp` de 512×512 en `datos/stickers/` (el nombre del archivo es el del sticker), el agente puede mandarlas como stickers en los chats visibles.

La API del agente (`/agente/…`) pide la clave de `datos/clave-agente` y solo alcanza los chats marcados; en ellos puede enviar. Los mensajes que lee los escribe otra gente y podrían intentar engañarlo para que mande algo: marca solo chats en los que aceptes ese riesgo. No es un candado contra un agente que ya puede entrar a la máquina del servicio: esos permisos se limitan en el propio agente.

## Privacidad

Gandalf guarda **todos** tus chats en tu disco, así que trátalo como tratarías tu teléfono.

- Tu agente de IA recibe los mensajes de los chats que marcaste como visibles y los manda a su propio proveedor.
- Otras personas de un chat visible pueden llamar a Gandalf y recibirán respuesta. Para que el agente no se conteste solo, el texto de lo que envía se anota 24 horas en `datos/agente-enviados.json`.
- A la IA solo llega el chat y el periodo cuyo resumen pides. Si configuras DeepSeek u OpenRouter, ese texto puede ir a ellos.
- Al usar «Preguntar» también le llegan resúmenes y fragmentos de los chats que marcaste, y solo de esos.
- «Guardados» abre desde tu equipo los enlaces de tu chat propio y manda su contenido al proveedor de IA (los videos de Instagram y YouTube, a Gemini). No abre direcciones de tu red local ni, sin que lo pidas, documentos compartidos o enlaces con token o de inicio de sesión. Las fichas quedan en `datos/guardados.json`. Los comandos se copian de la fuente: revísalos antes de ejecutarlos.
- WhatsApp solo entrega el nombre de perfil de cada persona, no el de tu agenda. Los nombres que pongas a mano con «Renombrar» se guardan en `datos/apodos.json`, en tu equipo.
- Las conversaciones de «Preguntar» (tus preguntas, las respuestas y las citas) se guardan en `datos/` de tu equipo, hasta 50, y puedes borrarlas desde «Anteriores».
- Cómo reportar una vulnerabilidad: [SECURITY.md](SECURITY.md).
- El servidor escucha solo en `127.0.0.1`. Si lo publicas, hazlo detrás de un control de acceso ([guía con Cloudflare Access](docs/cloudflare.md)): el panel no tiene contraseña propia.
- Los datos quedan en `DATOS_DIR`, fuera de git.
- Usa una API no oficial de WhatsApp (Evolution API). WhatsApp puede restringir cuentas que la usan: úsalo bajo tu responsabilidad.

## Documentación

- [Instalación paso a paso](docs/instalacion.md)
- [Operación: actualizar, respaldar, desplegar y audios](docs/operacion.md)
- [Importar el historial](docs/importar-historial.md)
- [Publicar el panel con Cloudflare Access](docs/cloudflare.md)
- [Chats de Instagram](docs/instagram.md)
- [Prueba manual con servicios reales](docs/prueba-manual.md)

Los `.plist` de `scripts/` son para macOS (launchd) y usan `/Users/TU-USUARIO`; los comandos de instalación ponen tu carpeta.

## Estructura

| Ruta | Qué contiene |
|---|---|
| `src/servidor.js` | Servidor HTTP, rutas y arranque |
| `src/evolution.js`, `src/chats.js`, `src/nombres*.js` | Evolution API, lista de chats y nombres |
| `src/almacen.js` | Mensajes y archivos en disco |
| `src/reportar.js`, `src/resumen.js`, `src/reporte.js` | Generar un resumen, pedirlo a Gemini y pintarlo |
| `src/panel*.js`, `src/conversacion.js` | Panel web y vista de conversación |
| `src/enlaces.js`, `src/descarga-segura.js`, `src/fuentes-enlace.js`, `src/fichas.js`, `src/guardados.js` | «Guardados»: enlaces del chat propio convertidos en fichas |
| `src/borradores.js`, `src/envio.js`, `src/api-agente.js`, `skill/whatsapp/` | Borradores, envío y puerta del agente |
| `src/web/` | CSS y JavaScript que van al navegador |
| `tests/`, `e2e/` | Pruebas unitarias y de navegador |

## Desarrollo

- `npm test`: pruebas con `node:test`, sin dependencias. GitHub Actions las corre en cada push.
- `npm run e2e` y `npm run e2e:conversacion`: pruebas en un navegador; necesitan Google Chrome instalado.
- Los cambios van con su prueba. En pruebas y documentos se usan solo nombres y números inventados:
  nunca datos de chats reales (`tests/privacidad.test.js` rechaza identificadores y claves).

## Licencia

[MIT](LICENSE).

---

<sub>Gandalf es un proyecto independiente, sin relación con WhatsApp ni con Meta.</sub>
