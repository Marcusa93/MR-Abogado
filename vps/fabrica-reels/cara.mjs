// Afinado de cara de los reels que graba Marco (07/12/2026, pedido de Marco: «como PowerDirector, adelgazar un poco la
// cara»; probó el marcado, 16 %, y se quedó con el equilibrado, 12 %: el otro a veces le deformaba la cara). afinar.py
// busca la cara con YuNet (OpenCV) y angosta mejillas y mandíbula, sin tocar ojos ni color; con la cabeza girada o
// cortada por el borde no afina. Va después de sacar los silencios, sobre el tramo del clip ya en SDR.
// AFINAR_CARA: fuerza (0 a 0,2; por defecto 0,12) o 'no'. Si falta algo o falla, el clip sigue sin afinar.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { remapearClip } from './ritmo.mjs';

const PY = process.env.AFINAR_PY || process.env.RECORTE_PY || '/opt/recorte/venv/bin/python';
const SCRIPT = process.env.AFINAR_SCRIPT || '/opt/fabrica-reels/afinar.py';
const MODELO = process.env.AFINAR_MODELO || '/opt/fabrica-reels/modelos/yunet.onnx';

export function fuerzaAfinado() {
  const v = process.env.AFINAR_CARA;
  if (v === 'no') return 0;
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v !== '' ? Math.min(0.2, Math.max(0, n)) : 0.12;
}

export function afinadoDisponible() {
  return fuerzaAfinado() > 0 && existsSync(PY) && existsSync(SCRIPT) && existsSync(MODELO);
}

/**
 * Afina la cara en el tramo [inicio, fin] de la fuente. Devuelve { fuente, info, clip } con el clip corrido al tramo
 * (o null si no está disponible). aSdr: la conversión HDR → SDR si la fuente es del iPhone sin procesar.
 */
export async function afinarCara({ fuente, info, inicio, fin, clip, dirTrabajo, correr, probar, aSdr = '' }) {
  if (!afinadoDisponible()) return null;
  const alto = Math.min(info.alto, 1920);
  const ancho = Math.round((info.ancho * alto) / info.alto / 2) * 2;
  const salida = join(dirTrabajo, `${clip.id}-afinado.mp4`);
  const decodificar = `fps=30,scale=${ancho}:${alto}${aSdr ? `,${aSdr}` : ''},scale=in_color_matrix=bt709:in_range=tv,format=rgb24`;
  const cmd = [
    'set -o pipefail;',
    `ffmpeg -hide_banner -loglevel error -ss ${inicio.toFixed(3)} -to ${fin.toFixed(3)} -i '${fuente}' -vf '${decodificar}' -f rawvideo -pix_fmt rgb24 -`,
    `| '${PY}' '${SCRIPT}' ${ancho} ${alto} '${MODELO}' ${fuerzaAfinado()}`,
    `| ffmpeg -y -hide_banner -loglevel error -f rawvideo -pix_fmt rgb24 -s ${ancho}x${alto} -r 30 -i -`,
    `-ss ${inicio.toFixed(3)} -to ${fin.toFixed(3)} -i '${fuente}' -map 0:v -map 1:a? -shortest`,
    `-vf 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p' -colorspace bt709 -color_primaries bt709 -color_trc bt709`,
    `-c:v libx264 -preset veryfast -crf 14 -c:a aac -b:a 192k -threads 2 '${salida}'`,
  ].join(' ');
  await correr('bash', ['-c', cmd]);
  const nuevaInfo = await probar(salida);
  const nuevo = remapearClip(clip, inicio, [[0, fin - inicio]]);
  nuevo.fin = Math.min(nuevo.fin, nuevaInfo.duracion);
  console.log(`[reels] ${clip.id}: cara afinada (${fuerzaAfinado()})`);
  return { fuente: salida, info: nuevaInfo, clip: nuevo };
}
