// Portadas del feed (24/12/2026, Marco: «quiero un feed ordenado»). Un solo módulo para las dos fábricas: se copia igual
// a /opt/fabrica-contenidos y /opt/fabrica-reels. Dos caras que se alternan en el perfil como un tablero:
//   'imagen': el cuadro limpio arriba y un panel navy abajo con el título (Martín, Marco a cámara);
//   'azul':   navy pleno con el título grande y una palabra en celeste (reels cortos, carruseles, los demás).
// Cada reel sale con las dos (portada y portada_b) y MR System usa la que contrasta con la pieza anterior
// (supabase/functions/_shared/portadas-core.ts). La grilla muestra el centro 3:4 (y de 240 a 1680): todo va adentro. El
// logo va siempre abajo a la izquierda: arriba a la derecha Instagram pone el ícono del reel y lo tapaba.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const NAVY = '&H0029190A';
const CELESTE = '&H00CCAC66'; // #66ACCC: nada dorado ni mostaza (Marco, 07/12/2026)
const BLANCO = '&H00FFFFFF';
const CORTE = 1075; // donde termina la imagen y empieza el panel
const NO_DESTACAR = new Set(['para', 'como', 'cuando', 'donde', 'desde', 'hasta', 'sobre', 'entre', 'porque', 'pueden',
  'puede', 'tenés', 'tiene', 'cosas', 'estas', 'todos', 'todas', 'antes', 'después', 'tenes', 'queda', 'hacer', 'cuánto', 'cuanto']);

export const limpiar = (s) => String(s ?? '').replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim();

export function palabraDestacada(titulo) {
  const palabras = String(titulo ?? '').split(/\s+/).map((p) => p.replace(/[¿?¡!.,:;«»"()]/g, '')).filter(Boolean);
  // Una sigla (ART, ANSES, LCT) gana; si no, la palabra más larga que no sea de relleno (la última si empatan).
  const sigla = palabras.filter((p) => /^[A-ZÁÉÍÓÚÑ]{2,6}$/.test(p)).pop();
  if (sigla) return sigla;
  let mejor = '';
  for (const p of palabras) if (p.length >= 4 && !NO_DESTACAR.has(p.toLowerCase()) && p.length >= mejor.length) mejor = p;
  return mejor;
}

/** Tamaño de la letra para que entre el título (y su palabra más larga, sin partirse). */
export function tamano(titulo, cara) {
  const n = titulo.length;
  const base = cara === 'azul' ? (n <= 26 ? 186 : n <= 42 ? 164 : n <= 62 ? 138 : 114) : (n <= 34 ? 122 : n <= 54 ? 106 : 88);
  const larga = Math.max(...titulo.split(' ').map((p) => p.length));
  return Math.min(base, Math.floor(930 / (0.4 * larga)));
}

/** Arma la portada en `salida`. `filtro` deja el video en 1080×1920; `desde` es la fila del cuadro que va arriba de todo. */
export async function portadaEstudio({ cara, video, seg = 1, filtro, desde = 105, titulo, ante, salida, dir, correr, fuentes, logo }) {
  const t = limpiar(titulo);
  const arriba = limpiar(ante || 'MARCO ROSSI · ABOGADO').toUpperCase().slice(0, 34);
  const azul = cara === 'azul';
  const clave = azul ? palabraDestacada(t) : '';
  const k = clave ? t.indexOf(clave) : -1;
  const texto = k < 0 ? t : `${t.slice(0, k)}{\\c${CELESTE}&}${clave}{\\c${BLANCO}&}${t.slice(k + clave.length)}`;
  const guion = join(dir, `portada-${cara}.ass`);
  const estilo = (n, px, color, esp) => `Style: ${n},Montserrat ExtraBold,${px},${color},${color},${NAVY},${NAVY},-1,0,0,0,100,100,${esp},0,1,0,0,7,72,72,0,1`;
  writeFileSync(guion, [
    '[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1080', 'PlayResY: 1920', 'WrapStyle: 0', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    estilo('Ante', 54, CELESTE, 4), estilo('Titulo', tamano(t, cara), BLANCO, 0), '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    `Dialogue: 0,0:00:00.00,0:00:05.00,Ante,,0,0,0,,{\\an7\\pos(72,${azul ? 330 : CORTE + 45})}${arriba}`,
    `Dialogue: 1,0:00:00.00,0:00:05.00,Titulo,,0,0,0,,{\\an7\\pos(72,${azul ? 450 : CORTE + 118})}${texto}`,
  ].join('\n'));
  const entrada = azul ? ['-f', 'lavfi', '-i', 'color=c=0x0a1929:s=1080x1920'] : ['-ss', Number(seg).toFixed(2), '-i', video];
  const base = azul ? '[0:v]null' : `[0:v]${filtro || 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920'},setsar=1,`
    + `eq=contrast=1.05:saturation=1.1,crop=1080:${CORTE}:0:${desde},pad=1080:1920:0:0:color=0x0a1929,drawbox=y=${CORTE}:w=iw:h=10:color=0x66ACCC:t=fill`;
  const conTexto = `${base},ass=${guion}:fontsdir=${fuentes}`;
  await correr('ffmpeg', [
    '-y', '-loglevel', 'error', ...entrada, ...(logo ? ['-i', logo] : []), '-frames:v', '1',
    '-filter_complex', logo ? `${conTexto}[b];[1:v]format=rgba[l];[b][l]overlay=x=72:y=1535` : conTexto, '-q:v', '2', salida,
  ]);
  return salida;
}
