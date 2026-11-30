# Fábrica de contenidos

Arma historias de Instagram (1080×1920, 10 s) con las plantillas de [vps/plantillas-video](../plantillas-video)
(HyperFrames: HTML → MP4) y un video de stock de fondo, recortado a vertical y suavizado. MR System
(`reels-fabrica`, action `historia`) escribe los textos y elige el video; acá se arma, se sube a Supabase Storage con
URLs firmadas y se avisa al terminar. El contrato está en el encabezado de [server.mjs](server.mjs).

Una pieza a la vez. En la VPS (2 núcleos, sin placa de video) una historia tarda alrededor de un minuto y usa
unos 420 MB. Evitar `filter: blur()` grandes en las plantillas: sin placa de video cada cuadro cuesta segundos.

## Instalación en la VPS

```bash
useradd --system --no-create-home --shell /usr/sbin/nologin fabrica-contenidos
mkdir -p /opt/fabrica-contenidos/plantillas /var/cache/fabrica-contenidos
cd /opt/fabrica-contenidos
printf '{"name":"fabrica-contenidos","private":true,"type":"module"}\n' > package.json
PATH=/opt/node22/bin:$PATH HYPERFRAMES_NO_TELEMETRY=1 npm install --no-audit --no-fund hyperframes@0.10.0
chown -R fabrica-contenidos:fabrica-contenidos /var/cache/fabrica-contenidos
sudo -u fabrica-contenidos env HOME=/var/cache/fabrica-contenidos HYPERFRAMES_CACHE_DIR=/var/cache/fabrica-contenidos \
  PATH=/opt/node22/bin:/usr/bin:/bin node_modules/.bin/hyperframes browser ensure
# desde el repo: server.mjs y las plantillas
scp vps/fabrica-contenidos/server.mjs mr-vps:/opt/fabrica-contenidos/
scp -r vps/plantillas-video/historia-dato mr-vps:/opt/fabrica-contenidos/plantillas/
cp fabrica-contenidos.service /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now fabrica-contenidos
```

Usa el mismo token que la fábrica de reels (`/etc/fabrica-reels/env`), así MR System no necesita otro secreto.

Caddy, dentro de `vps.marcorossi.com.ar { … }`, junto al bloque de `/reels/*`:

```
handle_path /contenidos/* {
	request_body {
		max_size 1MB
	}
	reverse_proxy 127.0.0.1:8725
}
```
