#!/bin/zsh
# Lleva lo que está en main a la copia que corre el servicio (por omisión ~/resumen-whatsapp; se cambia con DESTINO) y lo reinicia.
# Uso, desde cualquier copia del repo: npm run desplegar
set -euo pipefail
DESTINO="${DESTINO:-$HOME/resumen-whatsapp}"
cd "$(dirname "$0")/.."

[[ -z "$(git status --porcelain)" ]] || { echo "Hay cambios sin commit: haz commit y push antes de desplegar." >&2; exit 1; }
git fetch -q origin
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || { echo "Esta copia no coincide con origin/main: haz push o pull primero." >&2; exit 1; }

npm test --silent >/dev/null || { echo "Las pruebas fallan: no se despliega." >&2; exit 1; }
git -C "$DESTINO" pull --ff-only
launchctl kickstart -k "gui/$(id -u)/local.resumen-whatsapp"
echo "Desplegado $(git -C "$DESTINO" rev-parse --short HEAD) y servicio reiniciado."
