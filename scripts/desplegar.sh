#!/bin/zsh
# Lleva lo que está en main a la copia que corre el servicio y lo reinicia.
# Uso, desde cualquier copia del repo: npm run desplegar
# - El servicio en esta máquina: copia en ~/resumen-whatsapp (se cambia con DESTINO).
# - El servicio en otra máquina: `git config gandalf.servidor usuario@equipo` (o DESPLEGAR_EN=…). Se hace por ssh;
#   ahí DESTINO es la ruta en ese equipo, por omisión resumen-whatsapp dentro de su carpeta personal.
set -euo pipefail
cd "$(dirname "$0")/.."
SERVIDOR="${DESPLEGAR_EN:-$(git config --get gandalf.servidor || true)}"
[[ "$SERVIDOR" != -* ]] || { echo "Servidor no válido: $SERVIDOR" >&2; exit 1; }

[[ -z "$(git status --porcelain)" ]] || { echo "Hay cambios sin commit: haz commit y push antes de desplegar." >&2; exit 1; }
git fetch -q origin
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || { echo "Esta copia no coincide con origin/main: haz push o pull primero." >&2; exit 1; }

SHA="$(git rev-parse HEAD)" # se despliega lo que se probó, aunque main avance mientras tanto
URL="http://127.0.0.1:${PUERTO:-3100}/"
ESPERAR=(curl -sS -o /dev/null -f --retry 15 --retry-delay 1 --retry-all-errors --max-time 5)
SIN_RESPUESTA="El servicio no responde tras reiniciar: revisa ~/Library/Logs/resumen-whatsapp.log"

npm test --silent >/dev/null || { echo "Las pruebas fallan: no se despliega." >&2; exit 1; }
if [[ -z "$SERVIDOR" ]]; then
  DESTINO="${DESTINO:-$HOME/resumen-whatsapp}"
  git -C "$DESTINO" fetch -q origin
  git -C "$DESTINO" merge -q --ff-only "$SHA"
  launchctl kickstart -k "gui/$(id -u)/local.resumen-whatsapp"
  sleep 1 # para no preguntarle al proceso que se está cerrando
  "${ESPERAR[@]}" "$URL" || { echo "$SIN_RESPUESTA" >&2; exit 1; }
  echo "Desplegado $(git -C "$DESTINO" rev-parse --short HEAD), servicio reiniciado y respondiendo."
else
  DESTINO="${DESTINO:-resumen-whatsapp}"
  # $(id -u) va sin expandir: es el usuario del otro equipo.
  ssh -o ConnectTimeout=10 "$SERVIDOR" "git -C ${(q)DESTINO} fetch -q origin && git -C ${(q)DESTINO} merge -q --ff-only $SHA && launchctl kickstart -k \"gui/\$(id -u)/local.resumen-whatsapp\" && sleep 1 && ${ESPERAR[*]} $URL && git -C ${(q)DESTINO} rev-parse --short HEAD" \
    || { echo "No se pudo desplegar en $SERVIDOR (o el servicio no responde): revisa su log." >&2; exit 1; }
  echo "Desplegado en $SERVIDOR, servicio reiniciado y respondiendo."
fi
