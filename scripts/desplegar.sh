#!/bin/zsh
# Lleva lo que está en main a la copia que corre el servicio y lo reinicia.
# Uso, desde cualquier copia del repo: npm run desplegar
# - El servicio en esta máquina: copia en ~/resumen-whatsapp (se cambia con DESTINO).
# - El servicio en otra máquina: `git config ajolote.servidor usuario@equipo` (o DESPLEGAR_EN=…). Se hace por ssh;
#   ahí DESTINO es la ruta en ese equipo, por omisión resumen-whatsapp dentro de su carpeta personal.
set -euo pipefail
cd "$(dirname "$0")/.."
SERVIDOR="${DESPLEGAR_EN:-$(git config --get ajolote.servidor || true)}"
[[ "$SERVIDOR" != -* ]] || { echo "Servidor no válido: $SERVIDOR" >&2; exit 1; }

[[ -z "$(git status --porcelain)" ]] || { echo "Hay cambios sin commit: haz commit y push antes de desplegar." >&2; exit 1; }
git fetch -q origin
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || { echo "Esta copia no coincide con origin/main: haz push o pull primero." >&2; exit 1; }

npm test --silent >/dev/null || { echo "Las pruebas fallan: no se despliega." >&2; exit 1; }
if [[ -z "$SERVIDOR" ]]; then
  DESTINO="${DESTINO:-$HOME/resumen-whatsapp}"
  git -C "$DESTINO" pull --ff-only
  launchctl kickstart -k "gui/$(id -u)/local.resumen-whatsapp"
  echo "Desplegado $(git -C "$DESTINO" rev-parse --short HEAD) y servicio reiniciado."
else
  DESTINO="${DESTINO:-resumen-whatsapp}"
  # $(id -u) va sin expandir: es el usuario del otro equipo.
  ssh -o ConnectTimeout=10 "$SERVIDOR" "git -C ${(q)DESTINO} pull --ff-only && launchctl kickstart -k \"gui/\$(id -u)/local.resumen-whatsapp\" && git -C ${(q)DESTINO} rev-parse --short HEAD"
  echo "Desplegado en $SERVIDOR y servicio reiniciado."
fi
