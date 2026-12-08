// ---------------------------------------------------------------------------
// Recursos temáticos de los reels grabados por Marco (07/12/2026, pedido de Marco: «si nombro WhatsApp, que salgan
// cosas de WhatsApp; si nombro un documento, que aparezca»; «no uses la letra naranja»; todo en los azules del logo).
//
//   whatsapp:  chat con encabezado verde, «escribiendo…» y los mensajes que van entrando (lo que cuenta Marco).
//   documento: hoja con título, renglones y firma, que baja inclinada; un sello azul cae encima.
//   lista:     lo que Marco enumera («documentos, informes, peritos…»), cada ítem con tilde celeste cuando lo dice.
//   camara:    visor de grabación (esquinas, REC titilando, contador y viñeta) cuando habla de una cámara o un video.
//
// Cada recurso son capas en SVG (Montserrat de /usr/local/share/fonts, ver README) que ffmpeg pasa a PNG una vez y
// pone encima del video con su animación (baja, sube o entra de costado con freno, y se apaga al final).
// Van arriba del cuadro (el tercio libre sobre la cabeza de Marco), salvo el visor que enmarca todo.
// ---------------------------------------------------------------------------

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const TIPOS_RECURSO = ['whatsapp', 'documento', 'lista', 'camara'];

// Colores del estudio: el azul del logo (#01101E), navy, azules y celeste. Sin mostaza ni naranja.
export const COLOR = {
  navy: '#0A1929', navy2: '#13294B', azul: '#66ACCC', hielo: '#C7D9E5',
  logo: '#01101E', azulMedio: '#1C4A86', acento: '#66ACCC', blanco: '#FFFFFF',
};
// Los de WhatsApp son los suyos: se reconocen al instante.
const WA = { verde: '#25D366', encabezado: '#008069', fondo: '#EFEAE2', burbuja: '#FFFFFF', texto: '#111B21', gris: '#667781' };

const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const r2 = (v) => Math.round(v * 100) / 100;
const limpiar = (t, max) => String(t ?? '').replace(/[<>&{}\\"]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Ancho aproximado de Montserrat (em) para cortar líneas sin pasarse.
function anchoTexto(t, fs, peso = 'medio') {
  const f = peso === 'negrita' ? 0.66 : peso === 'semi' ? 0.62 : 0.6;
  let w = 0;
  for (const ch of String(t)) w += ch === ' ' ? 0.28 : /[mwMW]/.test(ch) ? 0.9 : /[iljtfrI.,:;']/.test(ch) ? 0.34 : /[A-Z0-9]/.test(ch) ? 0.72 : f;
  return w * fs;
}
export function cortarLineas(t, maxPx, fs, peso, maxLineas) {
  const lineas = [];
  let actual = '';
  for (const p of String(t).split(' ').filter(Boolean)) {
    const prueba = actual ? `${actual} ${p}` : p;
    if (anchoTexto(prueba, fs, peso) <= maxPx || !actual) actual = prueba;
    else { lineas.push(actual); actual = p; }
  }
  if (actual) lineas.push(actual);
  if (lineas.length > maxLineas) {
    const r = lineas.slice(0, maxLineas);
    r[maxLineas - 1] = `${r[maxLineas - 1].replace(/[.,;:]?$/, '')}…`;
    return r;
  }
  return lineas;
}

const FUENTE = { negrita: 'Montserrat ExtraBold', semi: 'Montserrat SemiBold', medio: 'Montserrat Medium' };
const texto = (x, y, t, { fs, peso = 'medio', color = COLOR.blanco, ancla = 'start', extra = '' }) =>
  `<text x="${x}" y="${y}" font-family="${FUENTE[peso]}" font-size="${fs}" fill="${color}" text-anchor="${ancla}" ${extra}>${esc(t)}</text>`;
const svg = (w, h, cuerpo) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${cuerpo}</svg>`;
const sombra = (id, dy = 10, blur = 16, op = 0.35) =>
  `<defs><filter id="${id}" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="${dy}" stdDeviation="${blur}" flood-color="#000" flood-opacity="${op}"/></filter></defs>`;
const M = 40; // margen de cada lienzo para que entre la sombra

/** Ícono de WhatsApp genérico: globo verde con el tubo (sin el logo de la marca). */
function globoWa(cx, cy, r) {
  const s = r / 24;
  return `<g transform="translate(${cx - r} ${cy - r}) scale(${s})">`
    + `<path d="M24 2a22 22 0 0 0-19 33L2 46l11.4-3A22 22 0 1 0 24 2z" fill="${WA.verde}"/>`
    + '<path d="M17.5 13.5c-.6-1.3-1.2-1.3-1.8-1.3h-1.5c-.5 0-1.3.2-2 1-.7.7-2.6 2.5-2.6 6.2s2.7 7.2 3 7.7c.4.5 5.2 8.3 12.8 11.3 6.3 2.5 7.6 2 9 1.9 1.4-.1 4.4-1.8 5-3.5.6-1.7.6-3.2.4-3.5-.2-.3-.7-.5-1.4-.9l-5-2.4c-.7-.3-1.2-.4-1.7.4-.5.7-1.9 2.4-2.4 2.9-.4.5-.9.6-1.6.2-.7-.4-3.1-1.1-5.9-3.6-2.2-2-3.6-4.3-4.1-5-.4-.7 0-1.1.3-1.5l1.1-1.3c.4-.4.5-.7.7-1.2.2-.5.1-.9 0-1.3l-2.3-5.2z" fill="#fff"/>'
    + '</g>';
}

// ── Capas de cada recurso ──────────────────────────────────────────────────
// Capa: { svg, w, h, x, y, ini, fin, anim: 'baja'|'sube'|'izq'|'fundido', parpadeo? }

function capasWhatsapp(r) {
  const W = 860;
  const x = Math.round((1080 - W) / 2);
  const y = 96;
  const de = r.de || 'WhatsApp';
  const fsMsg = 42;
  const burbujas = r.mensajes.map((m) => {
    const lineas = cortarLineas(m, 640, fsMsg, 'medio', 3);
    const ancho = Math.max(220, Math.ceil(Math.max(...lineas.map((l) => anchoTexto(l, fsMsg, 'medio')))) + 130);
    return { lineas, ancho: Math.min(W - 70, ancho), alto: 44 + lineas.length * 52 + 30 };
  });
  const cabecera = 128;
  const altoCuerpo = 40 + burbujas.reduce((s, b) => s + b.alto + 22, 0);
  const capas = [];
  // Panel: encabezado verde (contacto, «en línea», globo) y el fondo del chat.
  capas.push({
    w: W + 2 * M, h: cabecera + altoCuerpo + 2 * M, x: x - M, y: y - M, ini: r.ini, fin: r.fin, anim: 'baja', sonido: 'whoosh',
    svg: svg(W + 2 * M, cabecera + altoCuerpo + 2 * M, sombra('s') + `<g filter="url(#s)" transform="translate(${M} ${M})">`
      + `<rect width="${W}" height="${cabecera + altoCuerpo}" rx="34" fill="${WA.fondo}"/>`
      + `<path d="M0 34a34 34 0 0 1 34-34h${W - 68}a34 34 0 0 1 34 34v${cabecera - 34}h-${W}z" fill="${WA.encabezado}"/>`
      + `<circle cx="78" cy="${cabecera / 2}" r="38" fill="${COLOR.hielo}"/>`
      + `<circle cx="78" cy="${cabecera / 2 - 10}" r="14" fill="${COLOR.navy2}"/><path d="M52 ${cabecera / 2 + 30}a26 22 0 0 1 52 0z" fill="${COLOR.navy2}"/>`
      + texto(136, cabecera / 2 - 4, limpiar(de, 26), { fs: 40, peso: 'semi' })
      + texto(136, cabecera / 2 + 36, 'en línea', { fs: 28, color: '#D9FDD3' })
      + globoWa(W - 70, cabecera / 2, 34)
      + '</g>'),
  });
  // Cada mensaje: antes, «escribiendo…» (tres puntos); después, la burbuja blanca con la hora.
  let yb = y + cabecera + 30;
  const paso = Math.max(0.9, Math.min(1.6, (r.fin - r.ini - 1.2) / Math.max(1, burbujas.length)));
  burbujas.forEach((b, k) => {
    const tMsg = r2(r.ini + 0.6 + k * paso);
    const tEscribe = r2(Math.max(r.ini + 0.15, tMsg - 0.6));
    capas.push({
      w: 170 + 2 * M, h: 86 + 2 * M, x: x + 26 - M, y: yb - M, ini: tEscribe, fin: tMsg, anim: 'fundido', corto: true,
      svg: svg(170 + 2 * M, 86 + 2 * M, sombra('s', 3, 4, 0.18) + `<g filter="url(#s)" transform="translate(${M} ${M})">`
        + `<rect width="170" height="86" rx="26" fill="${WA.burbuja}"/>`
        + [52, 85, 118].map((cx, i) => `<circle cx="${cx}" cy="43" r="11" fill="${WA.gris}" opacity="${0.45 + i * 0.2}"/>`).join('')
        + '</g>'),
    });
    const lineasSvg = b.lineas.map((l, i) => texto(34, 64 + i * 52, l, { fs: fsMsg, color: WA.texto })).join('');
    const hora = `10:${String(41 + k).padStart(2, '0')}`;
    capas.push({
      w: b.ancho + 2 * M, h: b.alto + 2 * M, x: x + 26 - M, y: yb - M, ini: tMsg, fin: r.fin, anim: 'sube', sonido: 'whatsapp',
      svg: svg(b.ancho + 2 * M, b.alto + 2 * M, sombra('s', 3, 4, 0.18) + `<g filter="url(#s)" transform="translate(${M} ${M})">`
        + `<path d="M26 0h${b.ancho - 52}a26 26 0 0 1 26 26v${b.alto - 52}a26 26 0 0 1-26 26h-${b.ancho - 52}a26 26 0 0 1-26-26V18L-14 0z" fill="${WA.burbuja}"/>`
        + lineasSvg
        + texto(b.ancho - 26, b.alto - 18, hora, { fs: 26, color: WA.gris, ancla: 'end' })
        + '</g>'),
    });
    yb += b.alto + 22;
  });
  return capas;
}

function capasDocumento(r) {
  const W = 420;
  const H = 540;
  const lienzo = { w: W + 160, h: H + 140 };
  const x = Math.round((1080 - lienzo.w) / 2);
  const y = 40;
  const titulo = cortarLineas(r.titulo || 'Documento', W - 90, 42, 'negrita', 3);
  const renglones = [0.92, 0.85, 0.95, 0.7, 0.9, 0.8, 0.6].slice(0, 7 - Math.max(0, titulo.length - 1) * 2);
  const yRen = 126 + titulo.length * 48;
  const hoja = `<rect width="${W}" height="${H}" rx="10" fill="#FFFFFF"/>`
    + `<rect x="45" y="44" width="70" height="8" rx="4" fill="${COLOR.azulMedio}"/>`
    + titulo.map((l, i) => texto(45, 112 + i * 48, l, { fs: 42, peso: 'negrita', color: COLOR.navy })).join('')
    + renglones.map((p, i) => `<rect x="45" y="${yRen + i * 34}" width="${Math.round((W - 90) * p)}" height="12" rx="6" fill="#D5DCE3"/>`).join('')
    + `<path d="M60 ${H - 70}c20-30 34 22 52-6s30 18 46-2 22 10 40 0" fill="none" stroke="${COLOR.navy2}" stroke-width="4" stroke-linecap="round"/>`
    + `<rect x="45" y="${H - 52}" width="170" height="3" fill="#B9C3CE"/>`;
  const capas = [{
    w: lienzo.w, h: lienzo.h, x, y, ini: r.ini, fin: r.fin, anim: 'baja', sonido: 'papel',
    svg: svg(lienzo.w, lienzo.h, sombra('s', 14, 18, 0.4)
      + `<g filter="url(#s)"><g transform="translate(95 46) rotate(5 ${W / 2} ${H / 2})"><rect width="${W}" height="${H}" rx="10" fill="${COLOR.hielo}"/></g>`
      + `<g transform="translate(70 40) rotate(-4 ${W / 2} ${H / 2})">${hoja}</g></g>`),
  }];
  if (r.sello) {
    const s = 210;
    const sello = limpiar(r.sello, 12).toUpperCase();
    const fsS = sello.length > 8 ? 26 : 34;
    capas.push({
      w: s + 2 * M, h: s + 2 * M, x: x + lienzo.w - s - 40 - M, y: y + lienzo.h - s - 30 - M, ini: r2(r.ini + 0.8), fin: r.fin, anim: 'sello', sonido: 'sello',
      svg: svg(s + 2 * M, s + 2 * M, `<g transform="translate(${M} ${M}) rotate(-14 ${s / 2} ${s / 2})" opacity="0.94">`
        + `<circle cx="${s / 2}" cy="${s / 2}" r="${s / 2 - 6}" fill="none" stroke="${COLOR.azulMedio}" stroke-width="9"/>`
        + `<circle cx="${s / 2}" cy="${s / 2}" r="${s / 2 - 24}" fill="none" stroke="${COLOR.azulMedio}" stroke-width="3"/>`
        + `<rect x="10" y="${s / 2 - 30}" width="${s - 20}" height="60" fill="${COLOR.azulMedio}"/>`
        + texto(s / 2, s / 2 + fsS * 0.36, sello, { fs: fsS, peso: 'negrita', color: COLOR.blanco, ancla: 'middle', extra: 'letter-spacing="2"' })
        + '</g>'),
    });
  }
  return capas;
}

function capasLista(r) {
  const x = 60;
  const capas = [];
  let y = 104;
  if (r.titulo) {
    const t = limpiar(r.titulo, 28).toUpperCase();
    const w = Math.ceil(anchoTexto(t, 32, 'semi') * 1.12) + 56;
    capas.push({
      w: w + 2 * M, h: 64 + 2 * M, x: x - M, y: y - M, ini: r.ini, fin: r.fin, anim: 'izq', sonido: 'whoosh',
      svg: svg(w + 2 * M, 64 + 2 * M, sombra('s', 6, 10, 0.35) + `<g filter="url(#s)" transform="translate(${M} ${M})">`
        + `<rect width="${w}" height="64" rx="12" fill="${COLOR.acento}"/>`
        + texto(28, 44, t, { fs: 32, peso: 'negrita', color: COLOR.navy, extra: 'letter-spacing="3"' }) + '</g>'),
    });
    y += 82;
  }
  const fs = 48;
  const alto = 96;
  r.items.forEach((it) => {
    const w = Math.ceil(anchoTexto(it.texto, fs, 'semi')) + 132;
    capas.push({
      w: w + 2 * M, h: alto + 2 * M, x: x - M, y: y - M, ini: it.ini, fin: r.fin, anim: 'izq', sonido: 'pop',
      svg: svg(w + 2 * M, alto + 2 * M, sombra('s', 6, 10, 0.35) + `<g filter="url(#s)" transform="translate(${M} ${M})">`
        + `<rect width="${w}" height="${alto}" rx="${alto / 2}" fill="${COLOR.navy}" fill-opacity="0.9" stroke="${COLOR.acento}" stroke-opacity="0.7" stroke-width="2"/>`
        + `<circle cx="${alto / 2}" cy="${alto / 2}" r="31" fill="${COLOR.acento}"/>`
        + `<path d="M${alto / 2 - 12} ${alto / 2 + 1}l8 8 16-17" fill="none" stroke="${COLOR.navy}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`
        + texto(alto + 18, alto / 2 + fs * 0.36, it.texto, { fs, peso: 'semi' })
        + '</g>'),
    });
    y += alto + 16;
  });
  return capas;
}

function capasCamara(r) {
  const brazo = 110;
  const g = 7;
  const [x0, y0, x1, y1] = [56, 150, 1024, 1580];
  const esquina = (x, y, dx, dy) => `<path d="M${x} ${y + dy * brazo}V${y}H${x + dx * brazo}" fill="none" stroke="#fff" stroke-width="${g}" stroke-linecap="round"/>`;
  return [
    {
      w: 1080, h: 1920, x: 0, y: 0, ini: r.ini, fin: r.fin, anim: 'fundido', sonido: 'camara',
      svg: svg(1080, 1920, '<defs><radialGradient id="v" cx="50%" cy="45%" r="75%"><stop offset="55%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="0.75"/></radialGradient></defs>'
        + '<rect width="1080" height="1920" fill="url(#v)"/>'
        + esquina(x0, y0, 1, 1) + esquina(x1, y0, -1, 1) + esquina(x0, y1, 1, -1) + esquina(x1, y1, -1, -1)
        + texto(136, y0 + 66, 'REC', { fs: 50, peso: 'negrita', extra: 'style="paint-order:stroke" stroke="#000" stroke-opacity="0.35" stroke-width="6"' })
        + `<rect x="${x1 - 120}" y="${y0 + 34}" width="72" height="34" rx="6" fill="none" stroke="#fff" stroke-width="4"/><rect x="${x1 - 46}" y="${y0 + 43}" width="7" height="16" rx="2" fill="#fff"/><rect x="${x1 - 113}" y="${y0 + 41}" width="44" height="20" rx="3" fill="#fff"/>`
        + texto(x1 - 140, y0 + 66, 'HD', { fs: 44, peso: 'negrita', ancla: 'end' })
        + `<path d="M520 960h40M540 940v40" stroke="#fff" stroke-opacity="0.7" stroke-width="4"/>`),
    },
    {
      w: 44, h: 44, x: 80, y: y0 + 30, ini: r.ini, fin: r.fin, anim: 'fundido', parpadeo: true,
      svg: svg(44, 44, '<circle cx="22" cy="22" r="17" fill="#E5484D"/>'),
    },
  ];
}

/** Contador del visor (00:00:12) en el ASS principal: un evento por décima. */
function eventosCamara(r, tiempo) {
  const eventos = [];
  for (let t = r.ini; t < r.fin - 0.01; t = r2(t + 0.1)) {
    const s = 7 + (t - r.ini);
    const txt = `00:00:${String(Math.floor(s)).padStart(2, '0')}:${String(Math.floor((s % 1) * 30)).padStart(2, '0')}`;
    eventos.push(`Dialogue: 7,${tiempo(t)},${tiempo(Math.min(r.fin, t + 0.1))},Contador,,0,0,0,,{\\an4\\pos(292,${150 + 50})}${txt}`);
  }
  return eventos;
}
export const ESTILO_CONTADOR = 'Style: Contador,Montserrat SemiBold,48,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,0,0,0,0,100,100,1,0,1,0,3,4,0,0,0,1';

/**
 * Lee los recursos del pedido (tiempos del video fuente → del clip). Hasta 4, sin pisarse entre sí ni con lo ocupado
 * (etiquetas, palabra de atrás, tomas de apoyo), lejos del título (4 s) y del final (2 s).
 */
export function leerRecursosClip(lista, inicio, duracion, ocupado = []) {
  const recursos = [];
  const choca = (a, b) => [...ocupado, ...recursos].some((o) => Math.min(o.fin, b) - Math.max(o.ini, a) > 0.05);
  for (const c of Array.isArray(lista) ? lista : []) {
    if (!c || !TIPOS_RECURSO.includes(c.tipo)) continue;
    const ini = r2(Math.max(0, num(c.inicio, -1) - inicio));
    const tope = { whatsapp: 6, documento: 4.5, lista: 9, camara: 4.5 }[c.tipo];
    const fin = r2(Math.min(duracion - 1.5, num(c.fin, -1) - inicio, ini + tope));
    if (ini < 3.5 || fin - ini < 1.5 || choca(ini, fin)) continue;
    const r = { tipo: c.tipo, ini, fin };
    if (c.tipo === 'whatsapp') {
      r.de = limpiar(c.de, 26);
      r.mensajes = (Array.isArray(c.mensajes) ? c.mensajes : [c.mensaje]).map((m) => limpiar(m, 90)).filter(Boolean).slice(0, 2);
      if (!r.mensajes.length) continue;
    } else if (c.tipo === 'documento') {
      r.titulo = limpiar(c.titulo, 48);
      r.sello = limpiar(c.sello, 12);
    } else if (c.tipo === 'lista') {
      r.titulo = limpiar(c.titulo, 28);
      r.items = (Array.isArray(c.items) ? c.items : [])
        .map((it) => ({ texto: limpiar(it?.texto, 22), ini: r2(num(it?.inicio, -1) - inicio) }))
        .filter((it) => it.texto && it.ini >= ini - 0.2 && it.ini < fin - 0.5)
        .sort((a, b) => a.ini - b.ini)
        .slice(0, 5)
        .map((it) => ({ ...it, ini: Math.max(ini, it.ini) }));
      if (r.items.length < 2) continue;
    }
    recursos.push(r);
    if (recursos.length >= 4) break;
  }
  return recursos.sort((a, b) => a.ini - b.ini);
}

/**
 * Pasa las capas a PNG y devuelve { entradas, eventos, estilos, sonidos, pasos(cur, idx, n) } para la cadena de ffmpeg.
 * `correr` es el de la fábrica (ffmpeg con librsvg).
 */
export async function prepararRecursos({ recursos, clipId, dirTrabajo, correr, tiempo }) {
  const entradas = [];
  const pasos = [];
  const eventos = [];
  const estilos = [];
  const sonidos = [];
  let k = 0;
  for (const r of recursos) {
    const capas = { whatsapp: capasWhatsapp, documento: capasDocumento, lista: capasLista, camara: capasCamara }[r.tipo](r);
    if (r.tipo === 'camara') { eventos.push(...eventosCamara(r, tiempo)); if (!estilos.length) estilos.push(ESTILO_CONTADOR); }
    for (const c of capas) {
      // El sello suena cuando apoya (la caída dura 0,25 s).
      if (c.sonido) sonidos.push({ nombre: c.sonido, t: c.ini + (c.anim === 'sello' ? 0.22 : 0) });
      const base = join(dirTrabajo, `${clipId}-recurso-${k}`);
      writeFileSync(`${base}.svg`, c.svg);
      await correr('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${base}.svg`, `${base}.png`]);
      const dur = r2(Math.max(0.2, c.fin - c.ini));
      entradas.push('-loop', '1', '-framerate', '30', '-t', String(dur), '-i', `${base}.png`);
      const n = k++;
      pasos.push((cur, idx) => {
        const ini = c.ini.toFixed(2);
        const finS = c.fin.toFixed(2);
        // Entrada con freno (cúbica) en 0,45 s; el sello cae rápido.
        const dt = c.anim === 'sello' ? 0.25 : 0.45;
        const p = `pow(1-clip((t-${ini})/${dt}\\,0\\,1)\\,3)`;
        const x = c.anim === 'izq' ? `${c.x}-140*${p}` : `${c.x}`;
        const y = c.anim === 'baja' ? `${c.y}-110*${p}` : c.anim === 'sube' ? `${c.y}+40*${p}` : c.anim === 'sello' ? `${c.y}-60*${p}` : `${c.y}`;
        const fadeIn = c.corto ? 0.12 : 0.25;
        const salidaFade = c.corto ? 0.1 : 0.3;
        const enable = c.parpadeo ? `between(t,${ini},${finS})*lt(mod(t-${ini},1),0.6)` : `between(t,${ini},${finS})`;
        return {
          filtros: [
            `[${idx}:v]format=rgba,fade=t=in:st=0:d=${fadeIn}:alpha=1,fade=t=out:st=${Math.max(0, dur - salidaFade).toFixed(2)}:d=${salidaFade}:alpha=1,setpts=PTS-STARTPTS+${ini}/TB[rc${n}]`,
            `[${cur}][rc${n}]overlay=x='${x}':y='${y}':eval=frame:enable='${enable}':eof_action=pass[rx${n}]`,
          ],
          salida: `rx${n}`,
        };
      });
    }
  }
  return { entradas, pasos, eventos, estilos, sonidos };
}
