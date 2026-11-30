# Fábrica de contenidos

Arma piezas de Instagram con las plantillas de [vps/plantillas-video](../plantillas-video) (HyperFrames) y stock de
fondo de Pixabay:

- **historia y reel** (plantilla `historia-dato`): video 1080×1920 de 10 s, o lo que dure la voz de Daniela (Piper) más
  el cierre. El reel usa las zonas seguras del reel (`formato: 'reel'`).
- **publicación y carrusel** (plantilla `placa`): imágenes fijas 1080×1350 sacadas con `hyperframes snapshot`, una placa
  por segundo de la línea de tiempo, todas con un solo Chrome. La foto de la primera placa es un cuadro del video de stock.

MR System (`reels-fabrica`, action `pieza`) escribe los textos y elige el fondo; acá se arma, se sube a Supabase Storage
con URLs firmadas y se avisa al terminar. El contrato está en el encabezado de [server.mjs](server.mjs).

Una pieza a la vez. En la VPS (2 núcleos, sin placa de video) un video tarda alrededor de un minuto y usa unos 420 MB;
un carrusel de 6 placas, unos 20 segundos. Evitar `filter: blur()` grandes en las plantillas: sin placa de video cada
cuadro cuesta segundos.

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
scp -r vps/plantillas-video/historia-dato vps/plantillas-video/placa mr-vps:/opt/fabrica-contenidos/plantillas/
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
