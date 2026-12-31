# Seguridad

## Cómo reportar una vulnerabilidad

No abras un issue público. Usa el reporte privado de GitHub: pestaña **Security** del repositorio,
**Report a vulnerability**. Describe cómo reproducirla y qué permite hacer. No incluyas datos de chats reales.

## Versiones que se mantienen

Solo la última de `main`.

## Qué protege Gandalf y qué no

- El servidor escucha solo en `127.0.0.1` y el panel no tiene contraseña propia. Publícalo únicamente detrás de
  un control de acceso y [configura la validación en el servidor](docs/cloudflare.md).
- El webhook exige su secreto y la API del agente, su clave.
- Quien pueda entrar a la máquina donde corre puede leer los chats y las credenciales guardadas.

## Mensajes de terceros

Lo que escriben otros puede intentar dar instrucciones al agente. El envío del agente rechaza en código lo que tiene forma de clave, token, contraseña o ruta del equipo, pero no entiende el contenido: un dato sensible escrito con otras palabras pasaría. Quien atienda chats con otras personas debe correr con los permisos mínimos.
