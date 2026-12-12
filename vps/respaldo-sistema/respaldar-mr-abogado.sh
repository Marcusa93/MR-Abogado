#!/usr/bin/env bash
# Respaldo diario de la base de MR Abogado System (Supabase) — /usr/local/bin/respaldar-mr-abogado
# Timer: respaldar-mr-abogado.timer (06:20 UTC, 03:20 en Argentina).
#
#   1. pg_dump de los esquemas con datos propios (public, auth, storage, supabase_migrations, cron) en
#      /var/backups/mr-abogado, 7 días para atrás. Se comprueba que el archivo se pueda leer (pg_restore --list)
#      y que traiga las tablas de siempre.
#   2. Copia a Cloudflare R2 (remoto de rclone «r2-respaldo», bucket privado), 90 días para atrás; los del día
#      1 de cada mes quedan un año.
#   3. Si existe el remoto «supabase-storage» (acceso S3 de Supabase Storage), copia también los archivos de los
#      buckets (adjuntos, documentos). Lo borrado allá se conserva 30 días en «borrados/».
#   4. Deja el resultado en /var/lib/mr-abogado-respaldo/ultimo.json, que lee el vigía del sistema.
#
# La conexión a la base y las claves de R2 se cargan una vez con /usr/local/bin/configurar-respaldo-mr-abogado
# (las pide sin mostrarlas). Restaurar: ver docs/respaldo-y-vigia.md.
set -euo pipefail

DESTINO=/var/backups/mr-abogado
ESTADO=/var/lib/mr-abogado-respaldo
CONF=/etc/mr-abogado-respaldo/db.env
REMOTO=r2-respaldo
BUCKET=${R2_BUCKET_RESPALDO:-mr-abogado-respaldo}
HOY=$(date -u +%F)
INICIO=$(date +%s)

mkdir -p "$DESTINO" "$ESTADO"
chmod 700 "$DESTINO"

anotar() { # $1 ok|error  $2 detalle  $3 json extra
  printf '{"ok":%s,"fecha":"%s","detalle":%s%s}\n' "$1" "$(date -u +%FT%TZ)" \
    "$(python3 -c 'import json,sys;print(json.dumps(sys.argv[1]))' "$2")" "${3:+,$3}" > "$ESTADO/ultimo.json.tmp"
  mv "$ESTADO/ultimo.json.tmp" "$ESTADO/ultimo.json"
}
trap 'anotar false "El respaldo se cortó en la línea $LINENO"' ERR

if [ ! -f "$CONF" ]; then
  anotar false "Falta la conexión a la base: correr configurar-respaldo-mr-abogado"
  echo "AVISO: falta $CONF"; exit 1
fi
set -a; . "$CONF"; set +a

ARCH="$DESTINO/base-$HOY.dump"
pg_dump "$DATABASE_URL" --no-owner --no-privileges --format=custom --compress=9 \
  -n public -n auth -n storage -n supabase_migrations -n cron \
  -f "$ARCH.tmp"
mv "$ARCH.tmp" "$ARCH"

# Que se pueda leer y que traiga lo importante.
LISTA=$(pg_restore --list "$ARCH")
TABLAS=$(grep -c ' TABLE DATA public ' <<<"$LISTA" || true)
for t in expedientes clientes consultas ingresos gastos sae_notificaciones adjuntos profiles; do
  grep -q " TABLE DATA public $t " <<<"$LISTA" || { anotar false "El respaldo no trae la tabla $t"; exit 1; }
done
TAM=$(stat -c %s "$ARCH")
find "$DESTINO" -name 'base-*.dump' -mtime +7 -delete
echo "base: $(du -h "$ARCH" | cut -f1), $TABLAS tablas con datos"

AFUERA=false
if rclone listremotes 2>/dev/null | grep -qx "$REMOTO:"; then
  rclone copy "$ARCH" "$REMOTO:$BUCKET/base/" --s3-no-check-bucket
  if [ "$(date -u +%d)" = "01" ]; then rclone copy "$ARCH" "$REMOTO:$BUCKET/mensual/" --s3-no-check-bucket; fi
  rclone delete "$REMOTO:$BUCKET/base/" --min-age 90d --s3-no-check-bucket || true
  rclone delete "$REMOTO:$BUCKET/mensual/" --min-age 400d --s3-no-check-bucket || true
  AFUERA=true
  echo "copia en R2: listo"
else
  echo "AVISO: sin el remoto $REMOTO, el respaldo queda solo en este disco."
fi

ARCHIVOS=false
if rclone listremotes 2>/dev/null | grep -qx "supabase-storage:" && [ "$AFUERA" = true ]; then
  for b in $(rclone lsf supabase-storage: --dirs-only | tr -d /); do
    rclone sync "supabase-storage:$b" "$REMOTO:$BUCKET/archivos/$b" \
      --backup-dir "$REMOTO:$BUCKET/borrados/$HOY/$b" --s3-no-check-bucket --transfers 4 --stats-one-line -v 2>&1 | tail -1
  done
  rclone purge "$REMOTO:$BUCKET/borrados/$(date -u -d '31 days ago' +%F)" --s3-no-check-bucket 2>/dev/null || true
  ARCHIVOS=true
fi

DUR=$(( $(date +%s) - INICIO ))
if [ "$AFUERA" = true ]; then DET="Base respaldada y copiada a R2"; else DET="Base respaldada solo en la VPS (falta R2)"; fi
anotar true "$DET" "\"bytes\":$TAM,\"tablas\":$TABLAS,\"r2\":$AFUERA,\"archivos\":$ARCHIVOS,\"segundos\":$DUR"
echo "$DET en ${DUR}s"
