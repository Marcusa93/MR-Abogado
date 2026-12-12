# Respaldo de la base y vigía del sistema

Desde el 11/12/2026. Código en `vps/respaldo-sistema/`; se instala en la VPS con `instalar.sh`.

## Respaldo

- **Qué:** `pg_dump` de `public`, `auth`, `storage` (los datos de los archivos, no los archivos), `supabase_migrations`
  y `cron`. Opcional: los archivos de Supabase Storage, si se cargan sus claves S3.
- **Cuándo:** todos los días a las 03:20 AR (timer `respaldar-mr-abogado`).
- **Dónde:** `/var/backups/mr-abogado` en la VPS (7 días) y el bucket privado `mr-abogado-respaldo` de R2 (`base/`, 90
  días; `mensual/`, el del día 1, un año). Nunca en `mr-videos`, que es público.
- **Control:** cada respaldo comprueba que el archivo se lea y que traiga expedientes, clientes, consultas, caja,
  SAE, adjuntos y perfiles. El resultado queda en `/var/lib/mr-abogado-respaldo/ultimo.json`, que lee el vigía.

### Configurarlo (una vez, lo hace Marco)

1. Cloudflare › R2: crear el bucket `mr-abogado-respaldo` (privado, sin dominio público) y un token
   «Object Read & Write» solo para ese bucket.
2. Supabase › Connect › Session pooler: copiar la cadena de conexión, con la contraseña de la base.
3. En la VPS: `configurar-respaldo-mr-abogado`, que pide todo sin mostrarlo, y después
   `systemctl start respaldar-mr-abogado && journalctl -u respaldar-mr-abogado -n 20`.

### Restaurar

Nunca sobre producción sin pensarlo dos veces: primero en una base aparte.

```bash
# bajar el respaldo de un día
rclone copy r2-respaldo:mr-abogado-respaldo/base/base-2026-12-12.dump /tmp/
# ver qué trae
pg_restore --list /tmp/base-2026-12-12.dump | less
# una tabla sola, a un archivo SQL para revisar antes de aplicar
pg_restore --data-only -t expedientes -f /tmp/expedientes.sql /tmp/base-2026-12-12.dump
# todo, sobre un proyecto de Supabase nuevo (cadena del Session pooler del proyecto nuevo)
pg_restore --no-owner --no-privileges -d "$DATABASE_URL_NUEVA" /tmp/base-2026-12-12.dump
```

## Vigía del sistema

`/opt/mr-abogado-vigia/vigia-sistema.mjs`, timer `mr-abogado-vigia`, cada hora a los :07. Avisa por Telegram con el
bot del vigía de la web (credenciales en `/etc/marcorossi-web/app.env`); a Supabase entra con el token de
administración del bot de Claude (`/home/botmrabogado/telegram-claude-bot/.env`). Revisa:

| Control | Avisa cuando |
|---|---|
| Functions | una function da 3 o más errores 5xx en 24 h (logs de Supabase) |
| Crons | un cron de pg_cron falla, o `contenido-cola` no corre hace 30 min (pg_cron parado) |
| Casillero SAE | sin un control bueno en 30 h, o los últimos 3 fallaron |
| Espacio | Storage pasa 850 MB o la base 400 MB (topes del plan gratis: 1024 y 500) |
| Gasto de IA | más de US$ 15 en 24 h |
| Publicación del frontend | la última Action de `main` terminó en rojo |
| App | app.marcorossi.com.ar no responde 200 |
| VPS | fabrica-contenidos, fabrica-reels o el bot caídos; disco arriba del 85 % |
| Respaldo | nunca corrió, falló, tiene más de 30 h o no llega a R2 |

Cada problema se avisa una vez y, si sigue, una vez por día; cuando se arregla, avisa «Se resolvió». Los lunes a las
9, si está todo bien, manda «Todo en orden». Topes por variable de entorno (`VIGIA_COSTO_DIA`, `VIGIA_STORAGE_MB`…).
Probar sin mandar nada: `node /opt/mr-abogado-vigia/vigia-sistema.mjs --sin-enviar`.
