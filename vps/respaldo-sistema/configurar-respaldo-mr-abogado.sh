#!/usr/bin/env bash
# Carga, una sola vez, lo que necesita el respaldo (/usr/local/bin/configurar-respaldo-mr-abogado).
# Pide los datos sin mostrarlos en pantalla y no los imprime nunca.
#
#   1. La cadena de conexión de la base (Supabase › Connect › Session pooler, con la contraseña de la base).
#   2. Las claves de R2 del bucket privado del respaldo (token «Object Read & Write» solo para ese bucket).
#   3. Opcional: las claves S3 de Supabase Storage, para copiar también los archivos.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Correlo como root."; exit 1; }

leer() { local v; read -r -s -p "$1: " v; echo >&2; printf '%s' "$v"; }

mkdir -p /etc/mr-abogado-respaldo; chmod 700 /etc/mr-abogado-respaldo

echo "== 1. Base de datos =="
echo "Pegá la cadena del Session pooler (postgresql://postgres.<ref>:<contraseña>@...:5432/postgres)."
URL=$(leer "Cadena de conexión")
[[ "$URL" == postgresql://* ]] || { echo "No parece una cadena postgresql://"; exit 1; }
umask 077
printf 'DATABASE_URL=%s\n' "$URL" > /etc/mr-abogado-respaldo/db.env
if psql "$URL" -Atc "select count(*) from public.expedientes" >/dev/null 2>&1; then
  echo "Conexión: OK"
else
  echo "Conexión: FALLÓ (revisá la contraseña o que sea el Session pooler, puerto 5432)"
fi

echo; echo "== 2. Cloudflare R2 =="
read -r -p "Account ID de Cloudflare (no es secreto): " CUENTA
KID=$(leer "Access Key ID del token R2")
KSEC=$(leer "Secret Access Key del token R2")
rclone config create r2-respaldo s3 provider=Cloudflare access_key_id="$KID" secret_access_key="$KSEC" \
  endpoint="https://$CUENTA.r2.cloudflarestorage.com" acl=private no_check_bucket=true >/dev/null
if rclone lsf r2-respaldo:mr-abogado-respaldo --s3-no-check-bucket >/dev/null 2>&1; then
  echo "R2: OK (bucket mr-abogado-respaldo)"
else
  echo "R2: FALLÓ (revisá que exista el bucket mr-abogado-respaldo y que el token tenga acceso)"
fi

echo; read -r -p "== 3. ¿Cargar las claves S3 de Supabase Storage? (s/N) " R
if [[ "$R" =~ ^[sS] ]]; then
  read -r -p "Endpoint S3 de Storage (https://<ref>.storage.supabase.co/storage/v1/s3): " EP
  read -r -p "Región (ej. us-west-1): " REG
  SID=$(leer "Access key ID")
  SSEC=$(leer "Secret access key")
  rclone config create supabase-storage s3 provider=Other access_key_id="$SID" secret_access_key="$SSEC" \
    endpoint="$EP" region="$REG" force_path_style=true >/dev/null
  rclone lsf supabase-storage: --dirs-only >/dev/null 2>&1 && echo "Storage: OK" || echo "Storage: FALLÓ"
fi

echo; echo "Listo. Primer respaldo ahora: systemctl start respaldar-mr-abogado && journalctl -u respaldar-mr-abogado -n 20"
