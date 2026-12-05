#!/bin/bash
# Benchmark del Escenario: renderiza los cuatro lugares de Martín en Modal con un juego de variables y arma la hoja.
# Uso: correr.sh <nombre> "<A=1,B=2>" [construir.py] [CUADRO_3D]   →  /var/lib/escenas-3d/benchmark/<nombre>/
set -e
NOMBRE=$1; VARS=$2; CONSTRUIR=${3:-/opt/escenas-3d/construir.py}; MUESTREO=${4:-cada24}
B=/opt/escenas-3d/benchmark; OUT=/var/lib/escenas-3d/benchmark/$NOMBRE
set -a; . /etc/fabrica-contenidos/modal.env; set +a
rm -rf $OUT && mkdir -p $OUT
t0=$(date +%s)
for k in 1 2 3 4; do
  ( export HOME=$OUT/h$k; mkdir -p $HOME; cd $HOME; cp $B/martin-$k.json m.json
    VARIABLES_3D="CUADRO_3D=$MUESTREO${VARS:+,$VARS}" /opt/modal/bin/python /opt/escenas-3d/render_modal.py $CONSTRUIR m.json out > log.txt 2>&1 ) &
done
wait
echo "segundos: $(( $(date +%s) - t0 ))" > $OUT/tiempo.txt
i=0
for k in 1 2 3 4; do for f in $(ls $OUT/h$k/out/toma-*.mp4 2>/dev/null | sort -V); do i=$((i+1))
  ffmpeg -loglevel error -y -i $f -vf "scale=270:-1" $OUT/c-$(printf %02d $i)-%02d.png; done; done
N=$(ls $OUT/c-*.png | wc -l); FILAS=$(( (N + 9) / 10 ))
ffmpeg -loglevel error -y -pattern_type glob -i "$OUT/c-*.png" -vf "tile=10x$FILAS:color=white:padding=4" -frames:v 1 $OUT/hoja.jpg
# Medidas de exposición por toma (ffmpeg signalstats: brillo medio, bajo y alto, en 0..1)
for k in 1 2 3 4; do for f in $(ls $OUT/h$k/out/toma-*.mp4 2>/dev/null | sort -V); do
  ffprobe -v error -f lavfi -i "movie=$f,signalstats" -show_entries frame_tags=lavfi.signalstats.YAVG,lavfi.signalstats.YLOW,lavfi.signalstats.YHIGH,lavfi.signalstats.SATAVG -of csv=p=0 \
  | awk -F, -v n="$k/$(basename $f)" '{l+=$1;a+=$2;h+=$3;s+=$4;c++} END{if(c) printf "%s brillo %.2f bajo %.2f alto %.2f contraste %.2f sat %.2f\n", n, a/c/255, l/c/255, h/c/255, (h-l)/c/255, s/c/255}'; done; done > $OUT/medidas.txt
cat $OUT/tiempo.txt $OUT/medidas.txt; grep -h "CONTROL_3D" $OUT/h*/out/*.log || true
