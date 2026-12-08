# Fábrica de reels

Corta clips verticales (1080×1920) de un video largo, con los subtítulos quemados (Montserrat, blanco con borde navy), un título arriba los primeros 4 segundos y un cierre con «Primera consulta gratis · 20 min / marcorossi.com.ar». Sin dependencias npm: Node 22 y ffmpeg.

MR System elige los momentos (edge function `reels-fabrica`, con la transcripción con tiempos) y le pide los cortes por HTTP. Los clips se suben a Supabase Storage con URLs firmadas y al terminar se avisa a MR System. El contrato está en el encabezado de [server.mjs](server.mjs).

## Instalación en la VPS

```bash
useradd --system --no-create-home --shell /usr/sbin/nologin fabrica-reels
mkdir -p /opt/fabrica-reels/fuentes /etc/fabrica-reels
cp server.mjs /opt/fabrica-reels/
# Montserrat ExtraBold (OFL) desde el repo oficial de la fuente
curl -fsSL -o /opt/fabrica-reels/fuentes/Montserrat-ExtraBold.ttf https://github.com/JulietaUla/Montserrat/raw/master/fonts/ttf/Montserrat-ExtraBold.ttf
# Recursos (recursos.mjs, 07/12/2026): las tarjetas son SVG que ffmpeg dibuja con librsvg, que busca la letra en
# fontconfig. Hacen falta Montserrat Medium y SemiBold además de la ExtraBold, registradas en el sistema.
curl -fsSL -o /opt/fabrica-reels/fuentes/Montserrat-Medium.ttf https://github.com/JulietaUla/Montserrat/raw/master/fonts/ttf/Montserrat-Medium.ttf
curl -fsSL -o /opt/fabrica-reels/fuentes/Montserrat-SemiBold.ttf https://github.com/JulietaUla/Montserrat/raw/master/fonts/ttf/Montserrat-SemiBold.ttf
mkdir -p /usr/local/share/fonts/montserrat && cp /opt/fabrica-reels/fuentes/*.ttf /usr/local/share/fonts/montserrat/ && fc-cache -f
# Sonidos (sonidos.mjs): /opt/fabrica-reels/sonidos/<nombre>.wav (whoosh, impacto, pop, whatsapp, camara, papel, sello,
# caja). Los que falten se sintetizan solos la primera vez; para usar uno con licencia, dejá el .wav con ese nombre.
echo "FABRICA_TOKEN=$(openssl rand -hex 32)" > /etc/fabrica-reels/env
chown root:fabrica-reels /etc/fabrica-reels/env && chmod 640 /etc/fabrica-reels/env
cp fabrica-reels.service /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now fabrica-reels
```

Caddy, dentro de `vps.marcorossi.com.ar { … }` y antes del `handle` del compresor:

```
handle_path /reels/* {
	request_body {
		max_size 4MB
	}
	reverse_proxy 127.0.0.1:8724
}
```
