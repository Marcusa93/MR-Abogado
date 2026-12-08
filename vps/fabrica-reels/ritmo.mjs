// ---------------------------------------------------------------------------
// Ritmo y acabado de los reels grabados por Marco (07/12/2026, Marco: «algo con mucho más impacto, la mejor calidad
// de edición de video y efectos»). Lo que hacen los editores de reels profesionales:
//
//   apretar:   saca los silencios entre frases (cortes secos, quedan 0,16 s) y corre todos los tiempos del pedido.
//   zoom:      cada corte cambia de plano (1,00 / 1,15 / 1,06 / 1,20, tope 1,30, siempre con la cara en el mismo lugar), golpe de
//              zoom con sacudida y destello cuando aparece una palabra grande. Nada de zoom mientras está la palabra
//              de atrás (la máscara del recorte es del cuadro sin zoom).
//   karaoke:   subtítulos de 1 a 3 palabras en mayúsculas, la palabra que se dice en una caja del azul del logo.
//   barra:     barra de progreso celeste arriba.
//   color:     contraste, sombras apenas frías y nitidez.
//
// Todo con ffmpeg y libass. RITMO_REELS=no apaga todo esto (el reel sale como antes).
// ---------------------------------------------------------------------------

import { join } from 'node:path';
import { spawn } from 'node:child_process';

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

// ── Apretar: sacar silencios ────────────────────────────────────────────────

function silenciosEntre(fuente, inicio, fin) {
  return new Promise((resolve) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-nostats', '-ss', inicio.toFixed(2), '-to', fin.toFixed(2), '-i', fuente, '-vn',
      '-af', 'highpass=f=100,silencedetect=noise=-34dB:d=0.28', '-f', 'null', '-']);
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('close', () => {
      const lista = [];
      for (const linea of err.split('\n')) {
        const a = /silence_start: (-?[\d.]+)/.exec(linea);
        const b = /silence_end: ([\d.]+)/.exec(linea);
        if (a) lista.push([Math.max(0, Number(a[1])), null]);
        if (b && lista.length) lista[lista.length - 1][1] = Number(b[1]);
      }
      resolve(lista);
    });
    p.on('error', () => resolve([]));
  });
}

/** Tramos que quedan (tiempos del clip, 0 = inicio): todo menos los silencios, con 0,08 s de aire a cada lado. */
export function tramosConVoz(silencios, duracion, aire = 0.08) {
  const tramos = [];
  let desde = 0;
  for (const [a, bRaw] of silencios) {
    const b = bRaw ?? duracion;
    const corteIni = a + aire;
    const corteFin = b - aire;
    if (corteFin - corteIni < 0.12) continue;
    if (corteIni > desde + 0.05) tramos.push([r3(desde), r3(corteIni)]);
    desde = corteFin;
  }
  if (duracion > desde + 0.05) tramos.push([r3(desde), r3(duracion)]);
  return tramos.filter(([a, b]) => b - a >= 0.12);
}

/** Pasa un tiempo del clip original al clip apretado. */
export function mapear(tramos, t) {
  let acum = 0;
  for (const [a, b] of tramos) {
    if (t < a) return r3(acum);
    if (t <= b) return r3(acum + (t - a));
    acum += b - a;
  }
  return r3(acum);
}

/** Corre todos los tiempos del pedido (fuente → clip apretado, que empieza en 0). */
export function remapearClip(clip, inicio, tramos) {
  const m = (t) => mapear(tramos, Number(t) - inicio);
  const dur = tramos.reduce((s, [a, b]) => s + (b - a), 0);
  const conTiempos = (x) => ({ ...x, inicio: m(x.inicio), fin: m(x.fin) });
  const fx = clip.efectos || {};
  return {
    ...clip,
    inicio: 0,
    fin: r3(dur),
    subtitulos: (clip.subtitulos || []).map(conTiempos),
    palabras_tiempo: (clip.palabras_tiempo || []).map(conTiempos),
    inserciones: (clip.inserciones || []).map(conTiempos),
    efectos: {
      ...fx,
      palabras: (fx.palabras || []).map(conTiempos),
      etiquetas: (fx.etiquetas || []).map(conTiempos),
      recursos: (fx.recursos || []).map((r) => ({ ...conTiempos(r), items: (r.items || []).map((it) => ({ ...it, inicio: m(it.inicio) })) })),
    },
  };
}

/**
 * Saca los silencios del tramo [inicio, fin] de la fuente y devuelve { fuente, info, clip, cortes } con el clip ya
 * corrido. Si no gana al menos 0,6 s, devuelve null (queda como estaba).
 */
export async function apretar({ fuente, inicio, fin, clip, dirTrabajo, correr, probar, aSdr = '' }) {
  const duracion = fin - inicio;
  const tramos = tramosConVoz(await silenciosEntre(fuente, inicio, fin), duracion);
  const queda = tramos.reduce((s, [a, b]) => s + (b - a), 0);
  if (!tramos.length || duracion - queda < 0.6 || queda < 5) return null;
  // El video se elige cuadro por cuadro con select (sin guardar cuadros en memoria: con trim + concat, un 4K del iPhone
  // llenaba los 8 GB de la VPS) y antes se baja a 1920 de alto y, si es HDR, se pasa a SDR.
  const dentro = tramos.map(([a, b]) => `between(t,${a},${b})`).join('+');
  const f = [`[0:v]fps=30,scale=-2:'min(ih,1920)'${aSdr ? `,${aSdr}` : ''},select='${dentro}',setpts=N/30/TB[v]`];
  tramos.forEach(([a, b], k) => {
    f.push(`[0:a]atrim=start=${a}:end=${b},asetpts=PTS-STARTPTS,afade=t=in:d=0.012,afade=t=out:st=${Math.max(0, b - a - 0.015).toFixed(3)}:d=0.015[a${k}]`);
  });
  f.push(`${tramos.map((_, k) => `[a${k}]`).join('')}concat=n=${tramos.length}:v=0:a=1[a]`);
  const salida = join(dirTrabajo, `${clip.id}-apretado.mp4`);
  await correr('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-ss', inicio.toFixed(3), '-to', fin.toFixed(3), '-i', fuente,
    '-filter_complex', f.join(';'), '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-threads', '2', salida]);
  const info = await probar(salida);
  const nuevo = remapearClip(clip, inicio, tramos);
  nuevo.fin = Math.min(nuevo.fin, info.duracion);
  let acum = 0;
  const cortes = [];
  for (const [a, b] of tramos.slice(0, -1)) { acum += b - a; cortes.push(r3(acum)); }
  console.log(`[reels] ${clip.id}: silencios fuera, ${duracion.toFixed(1)} s → ${queda.toFixed(1)} s (${cortes.length} cortes)`);
  return { fuente: salida, info, clip: nuevo, cortes };
}

// ── Zoom, sacudida y destello ───────────────────────────────────────────────

const NIVELES = [1.0, 1.15, 1.06, 1.2];
const FOCO_Y = 0.3; // la cara de Marco queda a un tercio de la altura: el zoom la deja en su lugar

/**
 * Plan de cámara: un nivel por tramo (cambia en los cortes y, si un tramo es largo, en el comienzo de cada frase),
 * con al menos 1,4 s entre cambios; golpes en las palabras grandes de adelante. Devuelve los filtros de ffmpeg
 * (zoompan y eq) para poner después del encuadre, o null si no hay nada que mover.
 */
export function planDeCamara({ duracion, cortes = [], frases = [], palabras = [], etiquetas = [] }) {
  const atras = palabras.find((p) => p.atras);
  const quieto = atras ? [atras.ini - 0.05, atras.fin + 0.05] : null;
  const candidatos = [...new Set([...cortes, ...frases].map(r2))].filter((t) => t > 0.8 && t < duracion - 0.8).sort((a, b) => a - b);
  const cambios = [];
  let ultimo = 0;
  for (const t of candidatos) {
    if (t - ultimo < 1.4) continue;
    if (quieto && t > quieto[0] - 0.2 && t < quieto[1]) continue;
    cambios.push(t);
    ultimo = t;
  }
  // Nivel base por tramo (si arranca con la palabra de atrás, el primer tramo queda en 1,00).
  const tramos = [];
  let desde = 0;
  cambios.forEach((t, k) => { tramos.push([desde, t, NIVELES[k % NIVELES.length]]); desde = t; });
  tramos.push([desde, duracion, NIVELES[cambios.length % NIVELES.length]]);
  if (quieto) for (const tr of tramos) if (tr[0] < quieto[1] && tr[1] > quieto[0]) tr[2] = 1.0;
  const golpes = palabras.filter((p) => !p.atras).map((p) => ({ a: r2(p.ini), f: r2(p.fin) }));
  if (!cambios.length && !golpes.length) return null;

  const base = tramos.map(([a, b, z]) => `between(it,${a},${b})*${z}`).join('+');
  // Golpe: +0,14 en 0,22 s con freno, se sostiene y vuelve en 0,35 s.
  const golpe = golpes.map(({ a, f }) => `0.14*(1-pow(1-clip((it-${a})/0.22,0,1),3))*(1-clip((it-${f})/0.35,0,1))`).join('+');
  const z = `max(1,min(1.3,${base}${golpe ? `+${golpe}` : ''}))`;
  const sac = golpes.map(({ a }) => `between(it,${a},${r2(a + 0.45)})*exp(-(it-${a})*8)`).join('+');
  const sx = sac ? `14*sin(it*53)*(${sac})` : '0';
  const sy = sac ? `10*cos(it*47)*(${sac})` : '0';
  const zoompan = `zoompan=z='${z}':x='max(0,min(iw-iw/zoom,iw/2-iw/zoom/2+${sx}))':y='max(0,min(ih-ih/zoom,ih*${FOCO_Y}-ih/zoom*${FOCO_Y}+${sy}))':d=1:s=1080x1920:fps=30`;
  // Destello: un golpe de luz corto en cada palabra grande de adelante y en cada etiqueta de plata.
  const flashes = [...golpes.map((g) => g.a), ...etiquetas.filter((e) => e.icono === 'plata').map((e) => r2(e.ini))];
  const brillo = flashes.length ? flashes.map((t) => `0.16*exp(-pow((t-${t})*13,2))`).join('+') : '0';
  // El color de la cámara no se toca (Marco, 07/12/2026: «no me saques el color»): solo el destello y algo de nitidez.
  const color = flashes.length ? `eq=brightness='${brillo}':eval=frame,unsharp=5:5:0.4` : 'unsharp=5:5:0.4';
  return { filtros: `${zoompan},${color}`, cambios };
}

/**
 * Luz suave en la cara: una copia un poco más clara y nítida mezclada con un óvalo difuso donde suele estar la cara
 * (centro, a un tercio de la altura). Aclara los ojos sin cambiar el color del resto. Va antes del zoom.
 * Devuelve el trozo de filtergraph de [entrada] a [salida]. LUZ_CARA=no la apaga.
 */
export function luzCara(entrada, salida, duracion, { x = 0.5, y = FOCO_Y } = {}) {
  const ov = `exp(-(pow((X-W*${x})/(W*0.26),2)+pow((Y-H*${y})/(H*0.17),2)))`;
  return [
    `[${entrada}]split[lc0][lc1]`,
    `[lc1]eq=brightness=0.035:gamma=1.12,unsharp=7:7:0.6[lc2]`,
    `color=c=black:s=270x480:r=30:d=${duracion.toFixed(2)},format=gray,geq=lum='255*${ov}',scale=1080:1920[lcm]`,
    `[lc0][lc2][lcm]maskedmerge[${salida}]`,
  ].join(';');
}

// ── Subtítulos palabra por palabra ──────────────────────────────────────────

// Avance de Montserrat ExtraBold en em (fontTools, 07/12/2026). libass: 1 em = tamaño / 1,562 (winAscent + winDescent).
const AVANCE = {
  A: 0.786, B: 0.769, C: 0.73, D: 0.826, E: 0.672, F: 0.642, G: 0.77, H: 0.806, I: 0.339, J: 0.557, K: 0.752, L: 0.61,
  M: 0.954, N: 0.806, O: 0.846, P: 0.737, Q: 0.846, R: 0.74, S: 0.647, T: 0.635, U: 0.786, V: 0.766, W: 1.184, X: 0.737,
  Y: 0.693, Z: 0.679, Á: 0.786, É: 0.672, Í: 0.339, Ó: 0.846, Ú: 0.786, Ñ: 0.806, Ü: 0.786, 0: 0.685, 1: 0.405,
  2: 0.599, 3: 0.603, 4: 0.7, 5: 0.607, 6: 0.649, 7: 0.632, 8: 0.669, 9: 0.649, ' ': 0.291, '.': 0.283, ',': 0.283,
  ';': 0.283, ':': 0.283, '?': 0.597, '¿': 0.597, '!': 0.301, '¡': 0.301, '%': 0.897, '(': 0.369, ')': 0.369, '/': 0.415,
  '"': 0.462, "'": 0.242, '«': 0.605, '»': 0.605, '…': 0.858, '-': 0.4, $: 0.68,
};
const EM_LIBASS = 1.562;
export function anchoMayus(texto, fs) {
  let w = 0;
  for (const ch of texto) w += AVANCE[ch] ?? 0.72;
  return (w * fs) / EM_LIBASS;
}

const FS_K = 92;
const Y_K = 1390;
const MAX_ANCHO = 900;
const limpiarPalabra = (t) => String(t ?? '').replace(/[{}\\]/g, '').trim();

/** Agrupa las palabras en golpes de 1 a 3 (corta en pausas, en signos y si no entra en el ancho). */
export function agrupar(palabras) {
  const grupos = [];
  let actual = [];
  const cerrar = () => { if (actual.length) grupos.push(actual); actual = []; };
  for (const p of palabras) {
    const texto = limpiarPalabra(p.texto).toUpperCase();
    if (!texto) continue;
    const prev = actual[actual.length - 1];
    const linea = [...actual.map((x) => x.texto), texto].join(' ');
    if (prev && (actual.length >= 3 || p.ini - prev.fin > 0.3 || /[.,;:?!…]$/.test(prev.texto) || anchoMayus(linea, FS_K) > MAX_ANCHO)) cerrar();
    actual.push({ ini: p.ini, fin: p.fin, texto });
  }
  cerrar();
  return grupos;
}

/** Palabras con tiempo; si no vienen, se reparten las de cada subtítulo en su segmento (por largo de palabra). */
export function palabrasDelClip(clip, duracion) {
  const dadas = (clip.palabras_tiempo || [])
    .map((p) => ({ ini: Number(p.inicio), fin: Number(p.fin), texto: limpiarPalabra(p.texto) }))
    .filter((p) => p.texto && Number.isFinite(p.ini) && Number.isFinite(p.fin) && p.fin > p.ini && p.ini < duracion);
  if (dadas.length) return dadas.sort((a, b) => a.ini - b.ini);
  const salida = [];
  for (const s of clip.subtitulos || []) {
    const ws = String(s.texto || '').split(/\s+/).filter(Boolean);
    const total = ws.reduce((a, w) => a + w.length + 2, 0);
    let t = Number(s.inicio);
    const largo = Number(s.fin) - t;
    if (!ws.length || !(largo > 0)) continue;
    for (const w of ws) {
      const d = (largo * (w.length + 2)) / total;
      salida.push({ ini: t, fin: t + d, texto: w });
      t += d;
    }
  }
  return salida.filter((p) => p.ini < duracion);
}

/**
 * Eventos ASS del karaoke: la línea en blanco con borde navy y, detrás de la palabra que se dice, una caja del azul
 * del logo. No va mientras está una palabra grande (`tapado`) ni después de `hasta`.
 */
export function eventosKaraoke(palabras, { tapado = [], hasta, tiempo }) {
  const eventos = [];
  const choca = (a, b) => tapado.some(([x, y]) => Math.min(y, b) - Math.max(x, a) > 0.1);
  const grupos = agrupar(palabras);
  grupos.forEach((g, gi) => {
    const ini = g[0].ini;
    const sig = grupos[gi + 1]?.[0]?.ini ?? Infinity;
    const fin = Math.min(sig, g[g.length - 1].fin + 0.35, hasta);
    if (fin - ini < 0.08 || choca(ini, fin)) return;
    const textos = g.map((w) => w.texto);
    const espacio = anchoMayus(' ', FS_K);
    const anchos = textos.map((t) => anchoMayus(t, FS_K));
    const total = anchos.reduce((a, b) => a + b, 0) + espacio * (g.length - 1);
    const x0 = Math.round(540 - total / 2);
    const linea = textos.join(' ');
    // La línea entera, con un golpe de escala al entrar.
    eventos.push(`Dialogue: 2,${tiempo(ini)},${tiempo(fin)},Karaoke,,0,0,0,,{\\an4\\pos(${x0},${Y_K})\\fscx88\\fscy88\\t(0,90,\\fscx100\\fscy100)}${linea}`);
    // La caja detrás de cada palabra mientras la dice.
    let x = x0;
    g.forEach((w, k) => {
      const a = k === 0 ? ini : w.ini;
      const b = k === g.length - 1 ? fin : g[k + 1].ini;
      if (b - a >= 0.05) {
        const pad = 20;
        const alto = Math.round(FS_K * 0.82);
        const ancho = Math.round(anchos[k] + pad * 2);
        eventos.push(`Dialogue: 1,${tiempo(a)},${tiempo(b)},CajaK,,0,0,0,,{\\an7\\pos(${Math.round(x - pad)},${Math.round(Y_K - alto / 2 - 3)})\\p1}${pildoraRedonda(ancho, alto)}`);
      }
      x += anchos[k] + espacio;
    });
  });
  return eventos;
}

/** Rectángulo de esquinas redondeadas (radio 18) en dibujo ASS. */
function pildoraRedonda(w, h) {
  const r = 18;
  const k = r * 0.5523;
  return [
    `m ${r} 0 l ${w - r} 0`, `b ${w - r + k} 0 ${w} ${r - k} ${w} ${r}`, `l ${w} ${h - r}`,
    `b ${w} ${h - r + k} ${w - r + k} ${h} ${w - r} ${h}`, `l ${r} ${h}`, `b ${r - k} ${h} 0 ${h - r + k} 0 ${h - r}`,
    `l 0 ${r}`, `b 0 ${r - k} ${r - k} 0 ${r} 0`,
  ].map((s) => s.replace(/(\d+\.\d+)/g, (n) => String(Math.round(Number(n))))).join(' ');
}

export const ESTILOS_KARAOKE = [
  // Colores ASS &HAABBGGRR: blanco, borde navy #0A1929; caja azul #2E6FC0 (la familia del logo, con luz para que se despegue del saco navy) y borde celeste #66ACCC.
  `Style: Karaoke,Montserrat ExtraBold,${FS_K},&H00FFFFFF,&H00FFFFFF,&H0029190A,&H96000000,-1,0,0,0,100,100,0,0,1,7,3,4,0,0,0,1`,
  'Style: CajaK,Montserrat ExtraBold,40,&H00C06F2E,&H00C06F2E,&H00CCAC66,&H00000000,-1,0,0,0,100,100,0,0,1,4,0,7,0,0,0,1',
];

// ── Barra de progreso ───────────────────────────────────────────────────────

/** Filtros: una barra celeste de 10 px arriba que llega al final cuando termina el clip (sin el cierre). */
export function barraDeProgreso(desde, duracion) {
  return {
    filtros: [
      `color=c=0x66ACCC:s=1080x10:r=30:d=${duracion.toFixed(2)}[barra]`,
      `[${desde}][barra]overlay=x='-w+w*t/${duracion.toFixed(2)}':y=0:eof_action=pass[conbarra]`,
    ],
    salida: 'conbarra',
  };
}
