# Operación

## Actualizar Evolution

Una tarea de launchd (`scripts/local.resumen-evolution-update.plist`, lunes 9:00) corre `scripts/actualizar-evolution.mjs`: si hay una versión de parche nueva (2.3.7 a 2.3.8), cambia la imagen en `docker-compose.yml`, recrea Evolution y espera a que conteste; si no contesta, vuelve a la versión anterior y avisa con una notificación. El cambio del compose se sube solo si el archivo no tenía cambios locales y la copia no tiene commits pendientes. Si sale una versión menor o mayor (2.4.0), solo avisa: actualízala a mano y repite `prueba-manual.md`. Instalación: `sed "s#/Users/TU-USUARIO#$HOME#g" scripts/local.resumen-evolution-update.plist > ~/Library/LaunchAgents/local.resumen-evolution-update.plist && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.resumen-evolution-update.plist`. Log: `~/Library/Logs/resumen-evolution-update.log`.

## Respaldo y despliegue

- **Respaldo diario:** `scripts/local.resumen-respaldo.plist` (13:00) corre `scripts/respaldar-datos.mjs`: guarda `DATOS_DIR` comprimido en `~/Respaldos/resumen-whatsapp` (o `RESPALDO_DIR`), verifica que se pueda leer, conserva 14 copias y avisa si falla. La copia no incluye la clave del agente ni las claves de IA (tampoco sus temporales): al restaurar, la primera se crea sola y las otras se ponen otra vez en el panel. Sí lleva tus chats sin cifrar: cífrala antes de sacarla de tu equipo. Está en el mismo disco: para protegerte de un disco dañado, apunta `RESPALDO_DIR` a otro disco. Instalación: `sed "s#/Users/TU-USUARIO#$HOME#g" scripts/local.resumen-respaldo.plist > ~/Library/LaunchAgents/local.resumen-respaldo.plist && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.resumen-respaldo.plist`.
- **Desplegar:** el servicio corre desde `~/resumen-whatsapp`, con su propio `.env` (el real). Tras hacer commit y push desde cualquier copia, `npm run desplegar` corre las pruebas, lleva esa copia al commit probado, reinicia el servicio y comprueba que responda. Si el servicio corre en otra máquina, indícala una vez con `git config gandalf.servidor usuario@equipo` (queda solo en tu copia) y el mismo comando lo hace por ssh.

Para abrir el panel desde el celular u otro lugar, con acceso protegido por Cloudflare Access, sigue [docs/cloudflare.md](cloudflare.md).

## Que ningún chat se quede sin contestar

`datos/agentes-chats.json` dice qué pestaña de herdr responde cada chat: `{ "<id del chat>": "<título de la pestaña>" }`. Cada minuto el servicio le escribe a esa pestaña si el último mensaje lleva 5 minutos sin nadie vigilando (`esperar`), o 30 minutos sin respuesta aunque se vigile. Un aviso por mensaje, como mucho uno cada 10 minutos por chat, y solo de las últimas 12 horas. El aviso lleva el id del chat, nunca lo que dicen los mensajes. Si la pestaña no existe, sale una notificación en la Mac. Hace falta `herdr` en `~/.local/bin` (o `HERDR_BIN`).

## Pausa al enviar

Lo que manda el agente sale tras 6 a 60 segundos de «escribiendo…», según su largo, y de uno en uno. Lo que el dueño envía desde el panel sale al momento. Reduce el riesgo de suspensión, no lo elimina: la conexión por Evolution no es oficial.

## Cuando otra persona llama a Gandalf

Le contesta el propio servicio con los proveedores de IA del panel, sin herramientas y viendo solo ese chat (como mucho 10 respuestas por chat y hora, y solo mensajes de los últimos 15 minutos). A una pestaña de herdr solo llega una tarea si `datos/tareas-permitidas.json` la permite en ese chat: `{ "<id del chat>": "<qué se permite>" }`. Lo demás se le avisa al dueño. Si alguien pregunta algo ajeno al trabajo, se le avisa y no se le contesta durante una hora, en ningún chat (`datos/silenciados.json`; borra la entrada para perdonarlo). Si la persona escribe «Gandalf, ya no» (o pide perdón), se desbloquea sola, una sola vez; si reincide dentro de las 24 horas siguientes, se le ignora 24 horas. Gastado el perdón, si insiste solo recibe, como mucho cada media hora, un sticker enojado. A los intentos de engaño Gandalf responde que no lo van a engañar. Quien ya platica con Gandalf puede seguir 5 minutos sin nombrarlo.

El dueño puede desbloquear escribiendo desde su WhatsApp «Gandalf, desbloquea a <nombre>» (o «a todos»); los mensajes de otras personas no cuentan.

A quien haya que tratar de usted, sin bromas ni silencios, anótalo en `datos/trato.json`: `{ "<id de la persona>": "<cómo llamarla>" }`.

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

Si falta el programa, `ffmpeg` o el modelo, el servicio lo avisa al arrancar y usa Gemini. Si Whisper falla con un audio, ese audio se manda a Gemini. Las imágenes usan Gemini, o OpenRouter si Gemini no puede y pusiste su clave en el panel. La transcripción queda guardada junto al audio (`<archivo>.txt`).

Las imágenes, los audios y los documentos que llegan se descargan al llegar, de todos los chats. Los documentos del historial importado quedan solo con su nombre. Los del historial importado salen con un botón **Cargar**, que se los pide a WhatsApp de uno en uno (ver `importar-historial.md`).

## Historial anterior

Al vincular WhatsApp, el historial que manda de todos tus chats se guarda (ver `importar-historial.md`).

El panel muestra el avance en la columna izquierda mientras llega el historial: el porcentaje que manda Evolution (`progress`, de la ronda en curso: WhatsApp manda varias rondas y el porcentaje vuelve a empezar), cuánto falta aproximadamente, cuántos mensajes se guardaron, y cuándo terminó. Si un lote no se puede guardar, si WhatsApp se desconecta a mitad o si dejan de llegar lotes antes del 100 %, lo marca en rojo con el motivo. El estado vive en `DATOS_DIR/sincronizacion.json` (solo conteos, nunca mensajes) y se consulta en `/sincronizacion`. Solo aparece cuando llega un historial nuevo, es decir, al vincular WhatsApp otra vez.
