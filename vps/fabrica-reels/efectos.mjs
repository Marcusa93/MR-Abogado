// ---------------------------------------------------------------------------
// Efectos de edición de los reels grabados por Marco (06/12/2026, pedido de Marco: «ediciones así de impacto»).
// Guía de grabación en docs/contenidos/guia-grabacion.md: cada toma está pensada para uno de estos efectos.
//
//   palabras: la palabra fuerte de una idea, gigante, con una palabra chica arriba («te despidieron sin» CAUSA).
//     - atras: true  → va DETRÁS de Marco (recorte de su figura con recorte.py). Sin el recorte instalado, va adelante.
//     - estilo: 'liquido' (gris que se llena del azul del logo), 'azul' (el del logo, lo normal), 'cielo' (celeste),
//       'papel' o 'navy'. Desde el 07/12/2026 todo en los azules del estudio (Marco: el dorado y el mostaza se veían
//       naranja): 'mostaza' y 'dorado', los nombres viejos, salen azul.
//   etiquetas: una píldora navy con borde celeste, ícono y texto cuando nombra algo concreto (un plazo, un telegrama).
//   recursos: WhatsApp, documento, lista y visor de cámara (recursos.mjs).
//
// Todo con ffmpeg (ass, gradients, alphamerge) y, para el recorte, RobustVideoMatting en ONNX por CPU.
// Los tiempos que llegan son del video fuente; acá se pasan a tiempos del clip.
// ---------------------------------------------------------------------------

import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { leerRecursosClip, prepararRecursos } from './recursos.mjs';
import { sonidoDeEtiqueta } from './sonidos.mjs';

const RECORTE_PY = process.env.RECORTE_PY || '/opt/recorte/venv/bin/python';
const RECORTE_SCRIPT = process.env.RECORTE_SCRIPT || '/opt/fabrica-reels/recorte.py';
const RECORTE_MODELO = process.env.RECORTE_MODELO || '/opt/recorte/rvm_mobilenetv3_fp32.onnx';

export const ESTILOS = ['liquido', 'azul', 'cielo', 'papel', 'navy'];
// Azul del logo (#01101E) con luz arriba, para que se lea azul y no negro.
const AZUL = '0x3F7FCB:c1=0x1C4A86:c2=0x0A1F3D:n=3';
export const ICONOS = ['ley', 'documento', 'plazo', 'fecha', 'plata', 'casa', 'trabajo', 'familia', 'salud', 'celular', 'mensaje', 'alerta', 'auto'];

/**
 * Cómo aparece la palabra grande (se anima la máscara, así que la sombra y el relleno la siguen):
 *   golpe: crece de golpe y rebota; desenfoque: llega fuera de foco y se enfoca achicándose;
 *   letras: las letras se encienden de a una; caida: cae desde arriba con rebote; barrido: se descubre de izquierda a
 *   derecha.
 */
export const ENTRADAS = ['golpe', 'desenfoque', 'letras', 'caida', 'barrido'];

export function lineaMascara(palabra, entrada, y, dur) {
  const ini = (tags) => `Dialogue: 0,${tiempo(0)},${tiempo(dur)},P,,0,0,0,,{\\an5\\pos(540,${y})\\fad(0,180)${tags}}`;
  switch (entrada) {
    case 'desenfoque':
      return `${ini('\\blur40\\fscx135\\fscy135\\alpha&H80&\\t(0,320,0.6,\\blur0\\fscx100\\fscy100\\alpha&H00&)')}${palabra}`;
    case 'letras': {
      const letras = [...palabra];
      const paso = Math.min(90, Math.round(520 / Math.max(1, letras.length)));
      const cuerpo = letras.map((c, i) => `{\\alpha&HFF&\\blur10\\t(${i * paso},${i * paso + 160},\\alpha&H00&\\blur0)}${c}`).join('');
      return `${ini('\\fscx92\\fscy92\\t(0,600,\\fscx100\\fscy100)')}${cuerpo}`;
    }
    case 'caida':
      // Cae en 0,2 s, se aplasta al tocar y vuelve a su forma.
      return `Dialogue: 0,${tiempo(0)},${tiempo(dur)},P,,0,0,0,,{\\an5\\move(540,${y - 260},540,${y},0,200)\\fad(60,180)\\frz6\\t(0,200,\\frz0)\\t(200,260,\\fscx108\\fscy86)\\t(260,380,\\fscx100\\fscy100)}${palabra}`;
    case 'barrido':
      return `${ini('\\clip(0,0,0,1920)\\t(0,380,0.7,\\clip(0,0,1080,1920))\\fscx106\\fscy106\\t(0,500,\\fscx100\\fscy100)')}${palabra}`;
    default:
      return `${ini('\\fscx78\\fscy78\\t(0,200,\\fscx104\\fscy104)\\t(200,300,\\fscx100\\fscy100)')}${palabra}`;
  }
}

export function recorteDisponible() {
  return process.env.RECORTE !== 'no' && existsSync(RECORTE_PY) && existsSync(RECORTE_SCRIPT) && existsSync(RECORTE_MODELO);
}

const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const r2 = (v) => Math.round(v * 100) / 100;
const limpiar = (t) => String(t ?? '').replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim();

// Ancho aproximado de Montserrat ExtraBold, en em (para el tamaño de la palabra y el largo de la píldora).
const ANCHO = {
  a: 0.6, b: 0.65, c: 0.56, d: 0.65, e: 0.6, f: 0.4, g: 0.65, h: 0.66, i: 0.3, j: 0.3, k: 0.62, l: 0.3, m: 1, n: 0.66,
  o: 0.63, p: 0.65, q: 0.65, r: 0.43, s: 0.52, t: 0.43, u: 0.66, v: 0.6, w: 0.9, x: 0.6, y: 0.6, z: 0.52, ' ': 0.27,
  '.': 0.28, ',': 0.28, '%': 0.9, $: 0.65,
};
// libass toma el tamaño como alto de línea (ascendente + descendente), no como em: el ancho real es ~0,8 del de la tabla.
const ESCALA_ASS = 0.8;
export function anchoEm(texto) {
  let w = 0;
  for (const ch of String(texto)) {
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    const low = base.toLowerCase();
    if (/[0-9]/.test(base)) w += 0.64;
    else if (base !== low) w += base === 'I' ? 0.34 : 'MW'.includes(base) ? 0.95 : 0.74;
    else w += ANCHO[low] ?? 0.62;
  }
  return w * ESCALA_ASS;
}

/** Tamaño de la palabra grande: lo más grande posible hasta 980 px de ancho (tope 330). */
export function tamPalabra(palabra) {
  return Math.round(Math.min(400, 980 / Math.max(0.5, anchoEm(palabra) * 1.02)));
}

/** Dónde va: detrás, arriba de la cabeza (la guía pide un tercio libre arriba); adelante, a la altura del pecho. */
export function altoPalabra(atras) {
  return atras ? 520 : 1010;
}

// Íconos de trazo (24x24), dibujados para el estudio. Se pasan a PNG con librsvg de ffmpeg.
const TRAZOS = {
  ley: '<path d="M12 3v18M7 21h10M5 7h14M12 5l-7 2M12 5l7 2"/><path d="M5 7l-3 7a3.5 3.5 0 0 0 6 0z"/><path d="M19 7l-3 7a3.5 3.5 0 0 0 6 0z"/>',
  documento: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h8M9 9h3"/>',
  plazo: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>',
  fecha: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  plata: '<circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.8 0-3 .9-3 2.1 0 2.9 6 1.6 6 4.4 0 1.3-1.3 2.2-3 2.2-1.5 0-2.7-.6-3.2-1.7M12 6v2M12 16.7v1.8"/>',
  casa: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10M10 20v-6h4v6"/>',
  trabajo: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>',
  familia: '<circle cx="8" cy="7" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M2 20c0-3.5 2.7-6 6-6s6 2.5 6 6M13.5 20c0-2.8 1.6-5 3.5-5s3.5 2.2 3.5 5"/>',
  salud: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M12 8v8M8 12h8"/>',
  celular: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>',
  mensaje: '<path d="M4 4h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  alerta: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
  auto: '<path d="M3 16v-4l2-5h14l2 5v4z"/><circle cx="7.5" cy="16.5" r="1.8"/><circle cx="16.5" cy="16.5" r="1.8"/><path d="M3 12h18"/>',
};
function svgIcono(nombre, color) {
  const trazo = TRAZOS[nombre] ?? TRAZOS.alerta;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${trazo}</svg>`;
}

/** Contorno ASS de una píldora de ancho w y alto h (esquinas redondas), desde (0,0). */
export function pildora(w, h) {
  const r = h / 2;
  const k = r * 0.5523;
  const p = (v) => Math.round(v);
  return [
    `m ${p(r)} 0 l ${p(w - r)} 0`,
    `b ${p(w - r + k)} 0 ${p(w)} ${p(r - k)} ${p(w)} ${p(r)}`,
    `b ${p(w)} ${p(r + k)} ${p(w - r + k)} ${p(h)} ${p(w - r)} ${p(h)}`,
    `l ${p(r)} ${p(h)}`,
    `b ${p(r - k)} ${p(h)} 0 ${p(r + k)} 0 ${p(r)}`,
    `b 0 ${p(r - k)} ${p(r - k)} 0 ${p(r)} 0`,
  ].join(' ');
}

function tiempo(s) {
  const t = Math.max(0, s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}`;
}

const CABECERA_ASS = (estilos) => [
  '[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1080', 'PlayResY: 1920', 'WrapStyle: 2', '',
  '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  ...estilos, '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
];

/**
 * Lee y ordena los efectos del clip (tiempos del clip, 0 = inicio del corte). Descarta lo que no entra:
 * palabras de 1 a 4 (una sola detrás), etiquetas de 0 a 5 y recursos de 0 a 4, sin pisarse con las tomas de apoyo.
 */
export function leerEfectosClip(efectos, inicio, duracion, apoyos = []) {
  const ocupado = apoyos.map((a) => [a.ini, a.ini + a.dur]);
  const choca = (a, b) => ocupado.some(([x, y]) => Math.min(y, b) - Math.max(x, a) > 0.05);
  const palabras = [];
  for (const p of Array.isArray(efectos?.palabras) ? efectos.palabras : []) {
    const palabra = limpiar(p?.palabra).split(' ')[0]?.slice(0, 16);
    if (!palabra) continue;
    const ini = r2(Math.max(0, num(p.inicio, -1) - inicio));
    const fin = r2(Math.min(duracion - 0.5, num(p.fin, -1) - inicio));
    if (fin - ini < 0.8 || ini >= duracion - 1 || choca(ini, fin)) continue;
    if (palabras.some((q) => Math.min(q.fin, fin) - Math.max(q.ini, ini) > 0)) continue;
    const atras = !!p.atras && !palabras.some((q) => q.atras);
    const pedido = p.estilo === 'mostaza' || p.estilo === 'dorado' ? 'azul' : p.estilo;
    const estilo = ESTILOS.includes(pedido) ? pedido : atras ? 'liquido' : 'azul';
    // Entrada: la que pide la IA o, si no, una distinta por palabra (no se repiten seguidas).
    const entrada = ENTRADAS.includes(p.entrada) ? p.entrada : ENTRADAS[palabras.length % ENTRADAS.length];
    palabras.push({ ini, fin: Math.min(fin, ini + 4), palabra, arriba: limpiar(p.arriba).slice(0, 32), atras, estilo, entrada });
    if (palabras.length >= 4) break;
  }
  const etiquetas = [];
  for (const e of Array.isArray(efectos?.etiquetas) ? efectos.etiquetas : []) {
    const texto = limpiar(e?.texto).slice(0, 24);
    if (!texto) continue;
    const ini = r2(Math.max(0, num(e.inicio, -1) - inicio));
    const fin = r2(Math.min(duracion - 0.5, num(e.fin, -1) - inicio, ini + 3.5));
    if (fin - ini < 1 || ini >= duracion - 1) continue;
    if ([...palabras, ...etiquetas].some((q) => Math.min(q.fin, fin) - Math.max(q.ini, ini) > 0)) continue;
    if (fin - ini < 1) continue;
    etiquetas.push({ ini, fin, texto, icono: ICONOS.includes(e.icono) ? e.icono : 'alerta' });
    if (etiquetas.length >= 5) break;
  }
  // Los recursos van arriba: no se pisan con etiquetas, la palabra de atrás ni las tomas de apoyo.
  const ocupadoRec = [...etiquetas, ...palabras.filter((p) => p.atras), ...ocupado.map(([a, b]) => ({ ini: a, fin: b }))];
  const recursos = leerRecursosClip(efectos?.recursos, inicio, duracion, ocupadoRec);
  return { palabras, etiquetas, recursos };
}

/**
 * Prepara los archivos de los efectos (máscaras ASS, íconos, recorte) y devuelve lo que hacerClip necesita:
 *   entradas: argumentos -i extra (en orden), cadena(desde, primerInput) → { filtros, salida },
 *   eventos ASS extra para el ASS principal (arriba de adelante y etiquetas), ventanas donde no van subtítulos
 *   y si el título se saca (una palabra en los primeros 4 s).
 */
export async function prepararEfectos({ fx, clipId, dirTrabajo, fuente, inicio, fin, encuadre, fuentes, correr }) {
  const entradas = [];
  const pasos = []; // funciones (cur, idx) → { filtros, salida }
  const eventos = [];
  const estilos = new Set();
  let assAtras = null;

  // Recorte de Marco para la palabra de atrás.
  const atras = fx.palabras.find((p) => p.atras);
  let mascara = null;
  if (atras && recorteDisponible()) {
    mascara = join(dirTrabajo, `${clipId}-mascara.mkv`);
    const ventana = `${encuadre},setsar=1,fps=30,trim=start=${atras.ini}:end=${atras.fin},setpts=PTS-STARTPTS,scale=540:960`;
    const cmd = [
      'set -o pipefail;',
      `ffmpeg -hide_banner -loglevel error -ss ${inicio.toFixed(2)} -to ${fin.toFixed(2)} -i '${fuente}' -vf '${ventana}' -f rawvideo -pix_fmt rgb24 -`,
      `| '${RECORTE_PY}' '${RECORTE_SCRIPT}' 540 960`,
      `| ffmpeg -y -hide_banner -loglevel error -f rawvideo -pix_fmt gray -s 540x960 -r 30 -i - -c:v ffv1 '${mascara}'`,
    ].join(' ');
    try {
      await correr('bash', ['-c', cmd]);
    } catch (e) {
      console.warn(`[reels] recorte de ${clipId}: ${String(e.message || e).slice(0, 200)}; la palabra va adelante`);
      mascara = null;
    }
  }
  if (atras && !mascara) atras.atras = false;

  for (const [k, p] of fx.palabras.entries()) {
    const dur = r2(p.fin - p.ini);
    const fs = tamPalabra(p.palabra);
    const y = altoPalabra(p.atras);
    // Banda de las minúsculas (altura x): ahí se ve el llenado.
    const top = Math.round(y - fs * 0.3);
    const bottom = Math.round(y + fs * 0.26);
    const alto = bottom - top;
    // Máscara: la palabra blanca sobre negro, con un golpe de escala al entrar.
    const assMascara = join(dirTrabajo, `${clipId}-palabra-${k}.ass`);
    writeFileSync(assMascara, [
      ...CABECERA_ASS([`Style: P,Montserrat ExtraBold,${fs},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,-2,0,1,0,0,5,0,0,0,1`]),
      lineaMascara(p.palabra, p.entrada, y, dur),
      '',
    ].join('\n'));
    const mascaraP = `color=c=black:s=1080x1920:r=30:d=${dur},ass=${assMascara}:fontsdir=${fuentes},format=gray`;
    // La palabra chica de arriba: blanca, alineada a la izquierda de la grande.
    if (p.arriba) {
      const x = Math.max(60, Math.round(540 - (anchoEm(p.palabra) * fs) / 2 + fs * 0.06));
      const linea = `Dialogue: 3,${tiempo(p.ini)},${tiempo(p.fin)},Arriba,,0,0,0,,{\\an1\\pos(${x},${Math.round(y - fs * 0.5)})\\fad(150,180)}${p.arriba}`;
      if (p.atras) {
        assAtras = assAtras ?? join(dirTrabajo, `${clipId}-atras.ass`);
        writeFileSync(assAtras, [...CABECERA_ASS([ESTILO_ARRIBA]), linea, ''].join('\n'));
      } else {
        estilos.add(ESTILO_ARRIBA);
        eventos.push(linea);
      }
    }
    pasos.push((desde, idx, n) => {
      let cur = desde;
      const f = [];
      const ini = p.ini.toFixed(2);
      const finS = p.fin.toFixed(2);
      const en = (etq) => `setpts=PTS-STARTPTS+${ini}/TB[${etq}]`;
      // Sombra suave debajo de la palabra para que se lea sobre cualquier fondo (pared clara, traje). Va primero, sola.
      // El navy lleva un halo claro (si no, se pierde sobre el traje o un fondo oscuro).
      {
        const claro = ['navy', 'azul'].includes(p.estilo);
        const halo = claro ? 'white' : 'black';
        const aa = claro ? 0.7 : p.estilo === 'liquido' ? 0.45 : 0.55;
        f.push(`${mascaraP},gblur=sigma=14[ms${n}]`);
        f.push(`color=c=${halo}:s=1080x1920:r=30:d=${dur},format=rgba[sn${n}]`);
        f.push(`[sn${n}][ms${n}]alphamerge,colorchannelmixer=aa=${aa},${en(`sh${n}`)}`);
        f.push(`[${cur}][sh${n}]overlay=x=0:y=${claro ? 0 : 8}:enable='between(t,${ini},${finS})':eof_action=pass[xs${n}]`);
        cur = `xs${n}`;
      }
      if (p.estilo === 'liquido') {
        // Gris translúcido que se llena del azul del logo de abajo hacia arriba (sube en 0,9 s hasta el 62 % y ondula).
        // Color opaco (gris arriba, azul abajo) y alfa = máscara × (0,72 arriba, 1 abajo).
        const nivel = `y='${bottom}-min(1\\,t/0.9)*${Math.round(alto * 0.55)}+5*sin(t*9)':eval=frame`;
        f.push(`${mascaraP}[m${n}]`);
        f.push(`color=c=0xAEB6C0:s=1080x1920:r=30:d=${dur}[g${n}]`);
        f.push(`gradients=s=1080x1920:c0=${AZUL}:x0=540:y0=${top}:x1=540:y1=${bottom}:r=30:d=${dur}:speed=0.00001[y${n}]`);
        f.push(`[g${n}][y${n}]overlay=x=0:${nivel},format=rgba[c${n}]`);
        f.push(`color=c=black:s=1080x1920:r=30:d=${dur}[rn${n}]`);
        f.push(`color=c=white:s=1080x1920:r=30:d=${dur}[rb${n}]`);
        f.push(`[rn${n}][rb${n}]overlay=x=0:${nivel},format=gray[r${n}]`);
        f.push(`[m${n}][r${n}]blend=all_expr='A*(0.72+0.28*B/255)'[a${n}]`);
        f.push(`[c${n}][a${n}]alphamerge,${en(`w${n}`)}`);
      } else {
        const quieto = `r=30:d=${dur}:speed=0.00001`;
        const tex = {
          azul: `gradients=s=1080x1920:c0=${AZUL}:x0=540:y0=${top}:x1=540:y1=${bottom}:${quieto}`,
          cielo: `gradients=s=1080x1920:c0=0xE4EFF6:c1=0x66ACCC:c2=0x2C5AA0:n=3:x0=540:y0=${top}:x1=540:y1=${bottom}:${quieto}`,
          papel: `gradients=s=1080x1920:c0=0xF7EEDB:c1=0xE6D7B8:x0=540:y0=${top}:x1=540:y1=${bottom}:${quieto},noise=alls=8`,
          navy: `gradients=s=1080x1920:c0=0x2C5AA0:c1=0x0A1929:x0=540:y0=${top}:x1=540:y1=${bottom}:${quieto}`,
        }[p.estilo];
        f.push(`${mascaraP}[m${n}a]`);
        f.push(`${tex},format=rgba[t${n}]`);
        f.push(`[t${n}][m${n}a]alphamerge,${en(`w${n}`)}`);
      }
      f.push(`[${cur}][w${n}]overlay=enable='between(t,${ini},${finS})':eof_action=pass[x${n}]`);
      return { filtros: f, salida: `x${n}`, entradasUsadas: 0, atras: p.atras };
    });
  }

  // Etiquetas: píldora con brillo, ícono celeste y texto blanco, arriba de la cabeza.
  const etiquetasPasos = [];
  for (const [k, e] of fx.etiquetas.entries()) {
    const fsT = 64;
    const anchoTexto = Math.round(anchoEm(e.texto) * fsT);
    const w = anchoTexto + 72 + 30 + 26 + 40;
    const h = 112;
    const x0 = Math.round(540 - w / 2);
    const y0 = 360;
    estilos.add(ESTILO_PILDORA);
    estilos.add(ESTILO_ETIQUETA);
    const t0 = tiempo(e.ini);
    const t1 = tiempo(e.fin);
    eventos.push(`Dialogue: 4,${t0},${t1},Pildora,,0,0,0,,{\\an7\\pos(${x0 - 8},${y0 - 8})\\fad(150,150)\\p1\\bord0\\shad0\\blur14\\1c&HCCAC66&\\1a&H50&}${pildora(w + 16, h + 16)}`);
    eventos.push(`Dialogue: 5,${t0},${t1},Pildora,,0,0,0,,{\\an7\\pos(${x0},${y0})\\fad(150,150)\\p1\\bord4\\shad0\\1c&H0029190A&\\3c&HCCAC66&}${pildora(w, h)}`);
    eventos.push(`Dialogue: 6,${t0},${t1},Etiqueta,,0,0,0,,{\\an4\\pos(${x0 + 30 + 72 + 26},${y0 + h / 2})\\fad(150,150)}${e.texto}`);
    const svg = join(dirTrabajo, `${clipId}-icono-${k}.svg`);
    writeFileSync(svg, svgIcono(e.icono, '#7FBDD8'));
    const dur = r2(e.fin - e.ini);
    entradas.push('-loop', '1', '-framerate', '30', '-t', String(dur), '-width', '72', '-height', '72', '-i', svg);
    etiquetasPasos.push((cur, idx, n) => ({
      filtros: [
        `[${idx}:v]format=rgba,fade=t=in:st=0:d=0.15:alpha=1,fade=t=out:st=${Math.max(0, dur - 0.15).toFixed(2)}:d=0.15:alpha=1,setpts=PTS-STARTPTS+${e.ini.toFixed(2)}/TB[ic${n}]`,
        `[${cur}][ic${n}]overlay=x=${x0 + 30}:y=${y0 + 20}:enable='between(t,${e.ini.toFixed(2)},${e.fin.toFixed(2)})':eof_action=pass[ix${n}]`,
      ],
      salida: `ix${n}`,
      entradasUsadas: 1,
    }));
  }
  if (mascara) entradas.push('-i', mascara);
  // Recursos (WhatsApp, documento, lista, visor): después de la máscara en las entradas, encima de todo en la cadena.
  const rec = fx.recursos?.length
    ? await prepararRecursos({ recursos: fx.recursos, clipId, dirTrabajo, correr, tiempo })
    : { entradas: [], pasos: [], eventos: [], estilos: [], sonidos: [] };
  const primerRecurso = etiquetasPasos.length + (mascara ? 1 : 0);
  entradas.push(...rec.entradas);
  eventos.push(...rec.eventos);
  rec.estilos.forEach((e) => estilos.add(e));

  /**
   * Arma la cadena: palabras de atrás → texto chico de atrás → Marco encima (recorte) → palabras de adelante.
   * Los íconos se ponen después del ASS principal (van encima de la píldora): `cadenaIconos`.
   */
  function cadena(desde, primerInput) {
    const filtros = [];
    let cur = desde;
    let n = 0;
    const iconos = etiquetasPasos.length;
    const idxMascara = primerInput + iconos;
    const atrasPasos = [];
    const adelantePasos = [];
    fx.palabras.forEach((p, i) => (p.atras ? atrasPasos : adelantePasos).push(pasos[i]));
    if (mascara && atrasPasos.length) {
      const pal = fx.palabras.find((p) => p.atras);
      filtros.push(`[${cur}]split[base0][base1]`);
      filtros.push(`[base1]trim=start=${pal.ini.toFixed(2)}:end=${pal.fin.toFixed(2)},setpts=PTS-STARTPTS,format=rgba[ven]`);
      filtros.push(`[${idxMascara}:v]scale=1080:1920,format=gray[mk]`);
      filtros.push(`[ven][mk]alphamerge,setpts=PTS-STARTPTS+${pal.ini.toFixed(2)}/TB[persona]`);
      cur = 'base0';
      for (const paso of atrasPasos) {
        const r = paso(cur, 0, n++);
        filtros.push(...r.filtros);
        cur = r.salida;
      }
      if (assAtras) {
        filtros.push(`[${cur}]ass=${assAtras}:fontsdir=${fuentes}[conarriba]`);
        cur = 'conarriba';
      }
      filtros.push(`[${cur}][persona]overlay=enable='between(t,${pal.ini.toFixed(2)},${pal.fin.toFixed(2)})':eof_action=pass[conpersona]`);
      cur = 'conpersona';
    }
    for (const paso of adelantePasos) {
      const r = paso(cur, 0, n++);
      filtros.push(...r.filtros);
      cur = r.salida;
    }
    return { filtros, salida: cur };
  }

  function cadenaIconos(desde, primerInput) {
    const filtros = [];
    let cur = desde;
    etiquetasPasos.forEach((paso, k) => {
      const r = paso(cur, primerInput + k, k);
      filtros.push(...r.filtros);
      cur = r.salida;
    });
    rec.pasos.forEach((paso, k) => {
      const r = paso(cur, primerInput + primerRecurso + k);
      filtros.push(...r.filtros);
      cur = r.salida;
    });
    return { filtros, salida: cur };
  }

  const ventanas = fx.palabras.map((p) => [p.ini, p.fin]);
  // Sonidos (sonidos.mjs): golpe en la palabra del gancho, soplido en las otras, el de cada etiqueta y los de los recursos.
  const sonidos = [
    ...fx.palabras.map((p) => ({ nombre: p.atras || p.estilo === 'liquido' ? 'impacto' : 'whoosh', t: Math.max(0, p.ini - (p.atras ? 0 : 0.12)) })),
    ...fx.etiquetas.map((e) => ({ nombre: sonidoDeEtiqueta(e.icono), t: e.ini })),
    ...rec.sonidos,
  ];
  return {
    entradas,
    cadena,
    cadenaIconos,
    estilos: [...estilos],
    eventos,
    ventanas,
    sonidos,
    sinTitulo: fx.palabras.some((p) => p.ini < 4),
  };
}

const ESTILO_ARRIBA = 'Style: Arriba,Montserrat ExtraBold,66,&H00FFFFFF,&H00FFFFFF,&H0029190A,&H64000000,-1,0,0,0,100,100,0,0,1,0,3,1,0,0,0,1';
const ESTILO_PILDORA = 'Style: Pildora,Montserrat ExtraBold,40,&H0029190A,&H0029190A,&H00CCAC66,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1';
const ESTILO_ETIQUETA = 'Style: Etiqueta,Montserrat ExtraBold,64,&H00FFFFFF,&H00FFFFFF,&H0029190A,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,4,0,0,0,1';
