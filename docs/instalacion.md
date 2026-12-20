# Instalación paso a paso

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
