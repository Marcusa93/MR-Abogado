#!/usr/bin/env bash
# Instala o actualiza el respaldo y el vigía en la VPS. Desde el repo: scp -r vps/respaldo-sistema mr-vps:/tmp/ && ssh mr-vps bash /tmp/respaldo-sistema/instalar.sh
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)
install -m 755 "$D/respaldar-mr-abogado.sh" /usr/local/bin/respaldar-mr-abogado
install -m 755 "$D/configurar-respaldo-mr-abogado.sh" /usr/local/bin/configurar-respaldo-mr-abogado
install -d /opt/mr-abogado-vigia && install -m 644 "$D/vigia-sistema.mjs" /opt/mr-abogado-vigia/vigia-sistema.mjs
install -m 644 "$D"/*.service "$D"/*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now respaldar-mr-abogado.timer mr-abogado-vigia.timer
echo "instalado"
