# resumen-whatsapp

[![pruebas](https://github.com/jpcruz88/resumen-whatsapp/actions/workflows/pruebas.yml/badge.svg)](https://github.com/jpcruz88/resumen-whatsapp/actions/workflows/pruebas.yml)

Guarda los mensajes de tus chats de WhatsApp (vía Evolution API v2) y genera
un resumen por periodo: qué es trabajo y qué es personal, y la lista de tareas
que te pidieron. **No responde ni envía nada a WhatsApp.**

## Requisitos

Node 26 o posterior y Docker (para Evolution API y su Postgres). Sin dependencias de npm. Opcionales: `ffmpeg`
y `whisper.cpp`. Los scripts de launchd son para macOS y sus `.plist` usan `/Users/TU-USUARIO`: los comandos de instalación de abajo ponen tu carpeta.

## Uso

1. `cp .env.example .env` y llena las variables (las dos claves de Evolution y
   `SECRETO_WEBHOOK` y `EVOLUTION_DB_PASSWORD` son secretos tuyos; no se imprimen ni se registran).
2. Levanta Evolution y su Postgres: `docker compose up -d` (Evolution solo escucha en
   `127.0.0.1:8080`; Postgres no publica puertos). El compose fija estas variables para que
   Evolution no guarde el contenido de los mensajes y solo guarde chats y contactos (metadatos),
   que el panel necesita para listar los chats:
   - `DATABASE_SAVE_DATA_NEW_MESSAGE=false`, `DATABASE_SAVE_DATA_HISTORIC=false` y
     `DATABASE_SAVE_MESSAGE_UPDATE=false`: ni mensajes nuevos, ni historial, ni ediciones.
   - `DATABASE_SAVE_DATA_CHATS=true` y `DATABASE_SAVE_DATA_CONTACTS=true`: lista de chats y contactos.
   - `DATABASE_SAVE_DATA_INSTANCE=true`: la instancia sobrevive a un reinicio.
   - `DATABASE_PROVIDER=postgresql` y `DATABASE_CONNECTION_URI`: Evolution necesita Postgres para esto.
3. Crea la instancia y escanea el QR:
   ```
   curl -X POST http://127.0.0.1:8080/instance/create \
     -H "apikey: $EVOLUTION_API_KEY" -H "Content-Type: application/json" \
     -d '{"instanceName":"resumen","integration":"WHATSAPP-BAILEYS","qrcode":true}'
   ```
   Abre `http://127.0.0.1:8080/manager` para ver el QR y escanearlo desde WhatsApp.
4. Configura el webhook de la instancia (eventos `MESSAGES_UPSERT`, `MESSAGES_SET` y `CONNECTION_UPDATE` (este último mantiene las notificaciones del celular), cabecera `apikey` = `SECRETO_WEBHOOK`).
   Con `"base64":true` Evolution manda el audio o la imagen dentro del propio webhook y esta app lo
   guarda en `DATOS_DIR/media`; así Evolution no tiene que conservar el mensaje para que lo descargues:
   ```
   curl -X POST http://127.0.0.1:8080/webhook/set/resumen \
     -H "apikey: $EVOLUTION_API_KEY" -H "Content-Type: application/json" \
     -d '{"webhook":{"enabled":true,"url":"http://host.docker.internal:3100/webhook/evolution","events":["MESSAGES_UPSERT","MESSAGES_SET","CONNECTION_UPDATE"],"base64":true,"headers":{"apikey":"<SECRETO_WEBHOOK>"}}}'
   ```
5. Arranca el servidor: `npm start` (escucha solo en `127.0.0.1:PUERTO`). Desde el
   panel (`http://127.0.0.1:3100/`) eliges un chat de la lista y generas su resumen o abres su conversación.
6. Reporte por terminal:
   `node src/cli.js --chat 5215511111111@s.whatsapp.net --desde 2026-11-02 --hasta 2026-11-09`
   Imprime la URL local del reporte (`http://127.0.0.1:3100/reportes/<id>`).

## Actualizar Evolution

Una tarea de launchd (`scripts/local.resumen-evolution-update.plist`, lunes 9:00) corre `scripts/actualizar-evolution.mjs`: si hay una versión de parche nueva (2.3.7 a 2.3.8), cambia la imagen en `docker-compose.yml`, recrea Evolution y espera a que conteste; si no contesta, vuelve a la versión anterior y avisa con una notificación. Si sale una versión menor o mayor (2.4.0), solo avisa: actualízala a mano y repite `docs/prueba-manual.md`. Instalación: `sed "s#/Users/TU-USUARIO#$HOME#g" scripts/local.resumen-evolution-update.plist > ~/Library/LaunchAgents/local.resumen-evolution-update.plist && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.resumen-evolution-update.plist`. Log: `~/Library/Logs/resumen-evolution-update.log`.

## Respaldo y despliegue

- **Respaldo diario:** `scripts/local.resumen-respaldo.plist` (13:00) corre `scripts/respaldar-datos.mjs`: guarda `DATOS_DIR` comprimido en `~/Respaldos/resumen-whatsapp` (o `RESPALDO_DIR`), verifica que se pueda leer, conserva 14 copias y avisa si falla. Está en el mismo disco: para protegerte de un disco dañado, apunta `RESPALDO_DIR` a otro disco. Instalación: `sed "s#/Users/TU-USUARIO#$HOME#g" scripts/local.resumen-respaldo.plist > ~/Library/LaunchAgents/local.resumen-respaldo.plist && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.resumen-respaldo.plist`.
- **Desplegar:** el servicio corre desde `~/resumen-whatsapp`, con su propio `.env` (el real). Tras hacer commit y push desde cualquier copia, `npm run desplegar` corre las pruebas, actualiza esa copia y reinicia el servicio.

Para abrir el panel desde el celular u otro lugar, con acceso protegido por Cloudflare Access, sigue [docs/cloudflare.md](docs/cloudflare.md).

## Ver la conversación

En el panel, **Ver conversación** abre los mensajes del chat y del periodo elegido como en WhatsApp: con hora, quién escribió, imágenes que se abren y audios con reproductor (y su transcripción si ya se generó un resumen). También hay un botón en cada reporte. No usa Gemini. Los audios de WhatsApp son `.ogg`; si hay `ffmpeg` instalado se convierten a `.m4a` para que suenen en el iPhone y en Safari.

### Transcripción de audios en este equipo (opcional)

Con `whisper.cpp` y `ffmpeg` instalados (`brew install whisper-cpp ffmpeg`) los audios se transcriben en tu propio equipo: sin costo y sin mandarlos a Gemini. Descarga un modelo (por ejemplo `ggml-large-v3-turbo.bin`, de `huggingface.co/ggerganov/whisper.cpp`) y pon su ruta en `.env`:

```
WHISPER_MODEL=/ruta/al/ggml-large-v3-turbo.bin
# Opcionales: idioma (por omisión es; auto para detectarlo) y audios a la vez (por omisión 1)
WHISPER_IDIOMA=es
WHISPER_SIMULTANEOS=1
```

Si falta el programa, `ffmpeg` o el modelo, el servicio lo avisa al arrancar y usa Gemini. Si Whisper falla con un audio, ese audio se manda a Gemini. Las imágenes siempre usan Gemini. La transcripción queda guardada junto al audio (`<archivo>.txt`).

Las imágenes y los audios que llegan se descargan al llegar, de todos los chats. Los del historial importado salen con un botón **Cargar**, que se los pide a WhatsApp de uno en uno (ver `docs/importar-historial.md`).

## Historial anterior

Al vincular WhatsApp, el historial que manda de todos tus chats se guarda (ver `docs/importar-historial.md`).

El panel muestra el avance en la columna izquierda mientras llega el historial: el porcentaje que manda Evolution (`progress`, de la ronda en curso: WhatsApp manda varias rondas y el porcentaje vuelve a empezar), cuánto falta aproximadamente, cuántos mensajes se guardaron, y cuándo terminó. Si un lote no se puede guardar, si WhatsApp se desconecta a mitad o si dejan de llegar lotes antes del 100 %, lo marca en rojo con el motivo. El estado vive en `DATOS_DIR/sincronizacion.json` (solo conteos, nunca mensajes) y se consulta en `/sincronizacion`. Solo aparece cuando llega un historial nuevo, es decir, al vincular WhatsApp otra vez.

## Privacidad

- Se guardan **todos** los chats: texto y datos de descarga en `DATOS_DIR` (un `.jsonl` por chat) y audios e imágenes en `DATOS_DIR/media`, sin límite de tiempo. Los archivos ocupan disco: revisa `DATOS_DIR/media`.
- A Gemini solo llega lo del chat y el periodo cuyo resumen pides.
- Los mensajes, medios y reportes quedan en `DATOS_DIR` (en `.gitignore`). Nunca se suben al repo.
- Los textos se envían a Gemini para resumir. Revisa tu política de uso de la API.

## Estructura

| Ruta | Qué contiene |
|---|---|
| `src/servidor.js` | Servidor HTTP, rutas y arranque |
| `src/evolution.js`, `src/chats.js`, `src/nombres*.js` | Evolution API, lista de chats y nombres |
| `src/almacen.js` | Mensajes y archivos en disco |
| `src/reportar.js`, `src/resumen.js`, `src/reporte.js` | Generar un resumen, pedirlo a Gemini y pintarlo |
| `src/panel*.js`, `src/conversacion.js` | Panel web y vista de conversación |
| `src/web/` | CSS y JavaScript que van al navegador |
| `tests/`, `e2e/` | Pruebas unitarias y de navegador |

## Desarrollo

- `npm test`: pruebas con `node:test`, sin dependencias. GitHub Actions las corre en cada push.
- `npm run e2e` y `npm run e2e:conversacion`: pruebas en un navegador; necesitan Google Chrome instalado.
- Los cambios van con su prueba. En pruebas y documentos se usan solo nombres y números inventados:
  nunca datos de chats reales (`tests/privacidad.test.js` rechaza identificadores y claves).

## Licencia

[MIT](LICENSE).
