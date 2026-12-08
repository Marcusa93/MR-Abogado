#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Fábrica de reels (VPS): corta clips verticales de un video largo, con
// subtítulos quemados con la estética del estudio, título al principio y cierre
// con la llamada a la consulta. Sin dependencias npm: Node + ffmpeg.
//
// La edge function `reels-fabrica` de MR System elige los momentos (con la
// transcripción con tiempos) y le pide acá los cortes. Los clips terminados se
// suben a Supabase Storage con URLs firmadas que manda MR System, y al final
// se avisa a MR System por POST.
//
// POST /clips   (Authorization: Bearer <FABRICA_TOKEN>)
//   {
//     video_url: "https://…"                  // video fuente (URL firmada)
//     clips: [{
//       id: "…",
//       inicio: 12.4, fin: 58.1,               // segundos en el video fuente
//       titulo: "¿Te despidieron?",            // opcional, arriba los primeros 4 s
//       recorte_x: 0.5,                        // 0 a 1: dónde centrar el recorte vertical
//       subtitulos: [{ inicio, fin, texto }],  // tiempos del video fuente
//       inserciones: [{ inicio, fin, video_url }],  // opcional: tomas de apoyo de stock encima (la voz sigue);
//                                              //   tiempos del video fuente, hasta 4, de bancos permitidos
//       efectos: {                             // opcional (06/12/2026, efectos.mjs), tiempos del video fuente:
//         palabras: [{ inicio, fin, palabra, arriba, estilo, atras }],   // hasta 3; una sola detrás de Marco
//         etiquetas: [{ inicio, fin, texto, icono }]                     // hasta 3, píldora con ícono
//       },
//       subir_video_a: "https://…",            // URL firmada de subida (PUT)
//       subir_portada_a: "https://…"           // opcional, JPG
//     }],
//     cierre: "Primera consulta gratis · 20 min\nmarcorossi.com.ar",  // opcional
//     avisar_a: "https://…/functions/v1/reels-fabrica",       // opcional
//     avisar_secreto: "…"                                     // header x-fabrica-secreto
//   }
//   → 202 { trabajo }
// POST /unir   (06/12/2026: reels armados por tomas, ver _shared/grabaciones.ts hojaDeRodaje)
//   { tomas: [{ id, video_url }],               // en orden; cada una se recorta a donde se habla
//     subir_a: "https://…",                     // URL firmada de subida del video unido (mp4 vertical)
//     ref: "…", avisar_a, avisar_secreto }      // aviso: { tipo: 'unido', trabajo, ref, estado, error?, duracion, tomas }
//   → 202 { trabajo }
// GET /trabajos/<id>  → estado del trabajo
// GET /health         → 200 ok
//
// Un trabajo a la vez (la VPS tiene 2 núcleos y otros servicios).
//
// Env: PORT (8724), FABRICA_TOKEN (obligatorio), DIR_TRABAJO (StateDirectory),
//      DIR_FUENTES (Montserrat .ttf), MAX_FUENTE_MB (1500), MAX_CLIPS (8)
// ---------------------------------------------------------------------------

import http from 'node:http';
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { leerEfectosClip, prepararEfectos } from './efectos.mjs';
import { asegurarSonidos, mezclaSonidos, ordenarSonidos } from './sonidos.mjs';
import { afinadoDisponible, afinarCara } from './cara.mjs';
import { apretar, barraDeProgreso, ESTILOS_KARAOKE, eventosKaraoke, luzCara, palabrasDelClip, planDeCamara } from './ritmo.mjs';

const PORT = Number(process.env.PORT || 8724);
const TOKEN = process.env.FABRICA_TOKEN || '';
const DIR = process.env.DIR_TRABAJO || process.env.STATE_DIRECTORY || '/var/lib/fabrica-reels';
const FUENTES = process.env.DIR_FUENTES || '/opt/fabrica-reels/fuentes';
const MAX_FUENTE = Number(process.env.MAX_FUENTE_MB || 1500) * 1024 * 1024;
const MAX_CLIPS = Number(process.env.MAX_CLIPS || 8);
const CIERRE_DEF = 'Primera consulta gratis · 20 min\\Nmarcorossi.com.ar';
// Tomas de apoyo: solo de los bancos de stock y del Storage de MR System.
const HOSTS_APOYO = [/^cdn\.pixabay\.com$/, /^videos\.pexels\.com$/, /^[a-z0-9]+\.supabase\.co$/];
const MAX_INSERCIONES = 4;
// Cierre con el logo animado (lo renderiza la fábrica de contenidos: vps/plantillas-video/cierre-logo). Si está, va al
// final de cada clip en lugar del cierre de texto.
const CIERRE_LOGO = process.env.CIERRE_LOGO || '/opt/fabrica-contenidos/plantillas/cierre-logo/cierre.mp4';

function apoyoPermitido(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && HOSTS_APOYO.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

// FABRICA_SIN_HTTP=1: solo para probar hacerClip a mano en la VPS (prueba-efectos.mjs), sin levantar el servicio.
const SIN_HTTP = process.env.FABRICA_SIN_HTTP === '1';
if (!TOKEN && !SIN_HTTP) {
  console.error('Falta FABRICA_TOKEN');
  process.exit(1);
}

const trabajos = new Map(); // id → { estado, creado, clips: [{id, estado, error}] }
const cola = [];
let ocupado = false;

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

function autorizado(req) {
  const h = String(req.headers.authorization || '');
  const recibido = Buffer.from(h.replace(/^Bearer\s+/i, ''));
  const esperado = Buffer.from(TOKEN);
  return recibido.length === esperado.length && timingSafeEqual(recibido, esperado);
}

function json(res, status, cuerpo) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(cuerpo));
}

async function leerJson(req, max = 2 * 1024 * 1024) {
  let total = 0;
  const partes = [];
  for await (const p of req) {
    total += p.length;
    if (total > max) throw new Error('cuerpo demasiado grande');
    partes.push(p);
  }
  return JSON.parse(Buffer.concat(partes).toString('utf8') || '{}');
}

function correr(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => {
      err = (err + d).slice(-4000);
    });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} salió con ${code}: ${err.slice(-600)}`))));
  });
}

// Los iPhone graban en HDR (HLG). Sin convertirlo, ffmpeg lo pasa a SDR lavado y frío. Se mapea con hable (npl 160),
// sin desaturar: comparado cuadro por cuadro con el que muestra Apple (07/12/2026) es lo que más se le parece; mobius
// con npl 203 dejaba la piel blanca y rosada (Marco).
const TRANSFER_HDR = ['arib-std-b67', 'smpte2084'];
export const A_SDR = 'zscale=t=linear:npl=160,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';
const conSdr = (info, filtro) => (info.hdr ? `${filtro},${A_SDR}` : filtro);

function probar(ruta) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,color_transfer:stream_side_data=rotation', '-show_entries', 'format=duration', '-of', 'json', ruta]);
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error('ffprobe no pudo leer el video'));
      const j = JSON.parse(out);
      const v = (j.streams || []).find((s) => s.codec_type === 'video') || {};
      // Los celulares guardan el video acostado con una rotación: ffmpeg lo endereza, así que se miden de pie.
      const girado = Math.abs(Number((v.side_data_list || []).find((d) => d.rotation !== undefined)?.rotation)) === 90;
      resolve({
        ancho: girado ? v.height : v.width, alto: girado ? v.width : v.height, duracion: Number(j.format?.duration),
        audio: (j.streams || []).some((s) => s.codec_type === 'audio'),
        hdr: TRANSFER_HDR.includes(v.color_transfer),
      });
    });
  });
}

const numero = (v, def) => (Number.isFinite(Number(v)) ? Number(v) : def);
const limitar = (v, min, max) => Math.min(max, Math.max(min, v));

// ---------------------------------------------------------------------------
// Subtítulos ASS (estética del estudio: Montserrat, blanco con borde navy)
// ---------------------------------------------------------------------------

function tiempoAss(s) {
  const t = Math.max(0, s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const seg = (t % 60).toFixed(2).padStart(5, '0');
  return `${h}:${String(m).padStart(2, '0')}:${seg}`;
}

const escaparAss = (t) => String(t).replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim();

/** Parte cada subtítulo en pedazos de hasta 5 palabras, repartiendo el tiempo por palabra. */
function trocear(subtitulos, inicioClip, finClip) {
  const salida = [];
  for (const s of subtitulos) {
    const ini = Math.max(numero(s.inicio, 0), inicioClip);
    const fin = Math.min(numero(s.fin, 0), finClip);
    if (fin <= ini) continue;
    const palabras = escaparAss(s.texto).split(' ').filter(Boolean);
    if (!palabras.length) continue;
    const porPalabra = (fin - ini) / palabras.length;
    for (let i = 0; i < palabras.length; i += 5) {
      const grupo = palabras.slice(i, i + 5);
      salida.push({
        inicio: ini + i * porPalabra - inicioClip,
        fin: ini + (i + grupo.length) * porPalabra - inicioClip,
        texto: grupo.join(' '),
      });
    }
  }
  return salida;
}

function armarAss({ titulo, subtitulos, duracion, cierre, extra = null }) {
  const eventos = [];
  if (titulo && !extra?.sinTitulo) eventos.push(`Dialogue: 1,${tiempoAss(0)},${tiempoAss(Math.min(4, duracion))},Titulo,,0,0,0,,${escaparAss(titulo)}`);
  // Mientras está la palabra grande no van subtítulos: la palabra es el subtítulo de ese momento.
  const tapado = (s) => (extra?.ventanas ?? []).some(([a, b]) => Math.min(b, s.fin) - Math.max(a, s.inicio) > 0.15);
  for (const s of subtitulos) if (!tapado(s)) eventos.push(`Dialogue: 0,${tiempoAss(s.inicio)},${tiempoAss(s.fin)},Sub,,0,0,0,,${s.texto}`);
  if (extra) eventos.push(...extra.eventos);
  const iniCierre = Math.max(0, duracion - 2.5);
  if (cierre) eventos.push(`Dialogue: 2,${tiempoAss(iniCierre)},${tiempoAss(duracion)},Cierre,,0,0,0,,${cierre}`);
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    'PlayResX: 1080',
    'PlayResY: 1920',
    'WrapStyle: 0',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    // Colores ASS en &HAABBGGRR. Navy #0a1929 → &H0029190A.
    'Style: Sub,Montserrat ExtraBold,84,&H00FFFFFF,&H00FFFFFF,&H0029190A,&H64000000,-1,0,0,0,100,100,0,0,1,8,0,2,80,80,520,1',
    'Style: Titulo,Montserrat ExtraBold,66,&H00FFFFFF,&H00FFFFFF,&H0029190A,&H0029190A,-1,0,0,0,100,100,0,0,3,22,0,8,80,80,230,1',
    'Style: Cierre,Montserrat ExtraBold,76,&H00FFFFFF,&H00FFFFFF,&H0029190A,&H0029190A,-1,0,0,0,100,100,0,0,3,34,0,5,80,80,0,1',
    ...(extra?.estilos ?? []),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...eventos,
    '',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Trabajo
// ---------------------------------------------------------------------------

async function descargar(url, destino) {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`no pude bajar el video (${r.status})`);
  const largo = Number(r.headers.get('content-length') || 0);
  if (largo > MAX_FUENTE) throw new Error('el video supera el tamaño máximo');
  await pipeline(Readable.fromWeb(r.body), createWriteStream(destino));
  if (statSync(destino).size > MAX_FUENTE) throw new Error('el video supera el tamaño máximo');
}

// Portada versión B (05/12/2026, la misma cara que los videos por escenas de la fábrica de contenidos): un cuadro
// limpio del video de Marco (de la fuente, sin subtítulos), nítido, con una banda oscura abajo con el título, arriba
// «MARCO ROSSI · ABOGADO» en una píldora celeste y el logo blanco a la derecha. La grilla del perfil muestra el centro
// 3:4 (y de 240 a 1680): todo va adentro. Sin título o con PORTADA_TITULO=no, el cuadro solo, como antes.
const LOGO_PORTADA = process.env.LOGO_PORTADA || '/opt/fabrica-contenidos/plantillas/placa/assets/mr-logo-blanco.svg';
let logoBlanco = null;
async function logoParaPortada() {
  if (logoBlanco && existsSync(logoBlanco)) return logoBlanco;
  const png = join(tmpdir(), 'mr-logo-blanco-portada-reels.png');
  if (!existsSync(LOGO_PORTADA)) return null;
  await correr('ffmpeg', ['-y', '-loglevel', 'error', '-width', '330', '-i', LOGO_PORTADA, '-frames:v', '1', png]).catch(() => null);
  logoBlanco = existsSync(png) ? png : null;
  return logoBlanco;
}
const limpiarAss = (t) => String(t ?? '').replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim();

async function hacerPortadaReel({ fuente, seg, encuadre, titulo, salida, dirTrabajo, id }) {
  const limpio = limpiarAss(titulo);
  const cuadro = `${encuadre},setsar=1`;
  if (!limpio || process.env.PORTADA_TITULO === 'no') {
    await correr('ffmpeg', ['-y', '-loglevel', 'error', '-ss', seg.toFixed(2), '-i', fuente, '-frames:v', '1', '-vf', cuadro, '-q:v', '3', salida]);
    return;
  }
  const navy = '&H0029190A';
  const celeste = '&H00CCAC66';
  const blanco = '&H00FFFFFF';
  const a = join(dirTrabajo, `${id}-portada.ass`);
  writeFileSync(a, [
    '[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1080', 'PlayResY: 1920', 'WrapStyle: 0', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Pill,Montserrat ExtraBold,36,${navy},${navy},${celeste},${celeste},-1,0,0,0,100,100,4,0,3,16,0,7,70,70,0,1`,
    `Style: Banda,Montserrat ExtraBold,${limpio.length > 46 ? 76 : 88},${blanco},${blanco},&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,0,4,1,80,80,0,1`,
    '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    'Dialogue: 0,0:00:00.00,0:00:05.00,Pill,,0,0,0,,{\\an7\\pos(70,300)}MARCO ROSSI · ABOGADO',
    `Dialogue: 1,0:00:00.00,0:00:05.00,Banda,,0,0,0,,{\\an1\\pos(80,1600)}${limpio}`,
  ].join('\n'));
  const logo = await logoParaPortada();
  const base = `[0:v]${cuadro},vignette=PI/6,`
    + 'drawbox=y=1180:w=iw:h=740:color=black@0.45:t=fill,'
    + `ass=${a}:fontsdir=${FUENTES}`;
  const grafo = logo ? `${base}[b];[1:v]format=rgba[l];[b][l]overlay=x=W-w-80:y=290` : base;
  await correr('ffmpeg', [
    '-y', '-loglevel', 'error', '-ss', seg.toFixed(2), '-i', fuente, ...(logo ? ['-i', logo] : []), '-frames:v', '1',
    '-filter_complex', grafo, '-q:v', '3', salida,
  ]);
}

async function subir(url, ruta, tipo) {
  const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': tipo, 'x-upsert': 'true' }, body: readFileSync(ruta) });
  if (!r.ok) throw new Error(`no pude subir el clip (${r.status}): ${(await r.text()).slice(0, 200)}`);
}

async function hacerClip(fuente, info, clip, dirTrabajo, cierre) {
  // Ritmo (ritmo.mjs): sin silencios entre frases; los tiempos del pedido se corren al clip apretado.
  const ritmo = process.env.RITMO_REELS !== 'no';
  let cortes = [];
  if (ritmo && process.env.SIN_SILENCIOS !== 'no') {
    try {
      const ini0 = limitar(numero(clip.inicio, 0), 0, info.duracion);
      const fin0 = limitar(numero(clip.fin, ini0 + 30), ini0 + 3, Math.min(info.duracion, ini0 + 90));
      const a = await apretar({ fuente, inicio: ini0, fin: fin0, clip, dirTrabajo, correr, probar, aSdr: info.hdr ? A_SDR : '' });
      if (a) ({ fuente, info, clip, cortes } = a);
    } catch (e) {
      console.warn(`[reels] silencios de ${clip.id}: ${String(e.message || e).slice(0, 200)}; sigue con el video entero`);
    }
  }
  // Cara un poco más fina (cara.mjs). Corre sobre el tramo del clip; si falla, sigue sin afinar.
  if (afinadoDisponible()) {
    try {
      const ini1 = limitar(numero(clip.inicio, 0), 0, info.duracion);
      const fin1 = limitar(numero(clip.fin, ini1 + 30), ini1 + 3, Math.min(info.duracion, ini1 + 90));
      const a = await afinarCara({ fuente, info, inicio: ini1, fin: fin1, clip, dirTrabajo, correr, probar, aSdr: info.hdr ? A_SDR : '' });
      if (a) ({ fuente, info, clip } = a);
    } catch (e) {
      console.warn(`[reels] afinado de ${clip.id}: ${String(e.message || e).slice(0, 200)}; sigue sin afinar`);
    }
  }
  const inicio = limitar(numero(clip.inicio, 0), 0, info.duracion);
  const fin = limitar(numero(clip.fin, inicio + 30), inicio + 3, Math.min(info.duracion, inicio + 90));
  const duracion = fin - inicio;
  const ass = join(dirTrabajo, `${clip.id}.ass`);
  const conLogo = existsSync(CIERRE_LOGO);

  // Recorte vertical 9:16. Si la fuente ya es vertical, solo se escala.
  const vertical = info.alto / info.ancho >= 16 / 9 - 0.01;
  const x = limitar(numero(clip.recorte_x, 0.5), 0, 1).toFixed(3);
  const encuadre = conSdr(info, vertical
    ? 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920'
    : `crop=w=ih*9/16:h=ih:x=(iw-ih*9/16)*${x}:y=0,scale=1080:1920`);
  // Tomas de apoyo: se bajan y se ponen encima del video en sus tiempos (relativos al clip); la voz sigue.
  // Si una no baja, esa toma no va.
  const apoyos = [];
  for (const [k, ins] of (Array.isArray(clip.inserciones) ? clip.inserciones : []).slice(0, MAX_INSERCIONES).entries()) {
    const ini = limitar(numero(ins.inicio, 0), inicio, fin) - inicio;
    const dur = limitar(numero(ins.fin, 0), inicio, fin) - inicio - ini;
    if (dur < 1 || !apoyoPermitido(ins.video_url)) continue;
    const ruta = join(dirTrabajo, `${clip.id}-apoyo-${k}`);
    try {
      await descargar(ins.video_url, ruta);
      apoyos.push({ ruta, ini, dur });
    } catch (e) {
      console.warn(`[reels] toma de apoyo ${k} de ${clip.id}: ${String(e.message || e).slice(0, 120)}`);
    }
  }
  const entradasApoyo = apoyos.flatMap((a) => ['-stream_loop', '-1', '-t', a.dur.toFixed(2), '-i', a.ruta]);
  // Efectos (palabra grande detrás o adelante, etiquetas con ícono): ver efectos.mjs. Si algo falla al prepararlos,
  // el reel sale como antes.
  const fx = leerEfectosClip(clip.efectos, inicio, duracion, apoyos);
  let efectos = null;
  if (process.env.EFECTOS_REELS !== 'no' && (fx.palabras.length || fx.etiquetas.length || fx.recursos.length)) {
    try {
      efectos = await prepararEfectos({ fx, clipId: clip.id, dirTrabajo, fuente, inicio, fin, encuadre, fuentes: FUENTES, correr });
    } catch (e) {
      console.warn(`[reels] efectos de ${clip.id}: ${String(e.message || e).slice(0, 200)}; sale sin efectos`);
    }
  }
  // Subtítulos palabra por palabra (la que se dice en una caja azul) en lugar de los de siempre.
  const palabrasK = ritmo
    ? palabrasDelClip(clip, fin).map((p) => ({ ini: p.ini - inicio, fin: p.fin - inicio, texto: p.texto })).filter((p) => p.fin > 0 && p.ini < duracion)
    : [];
  let extra = efectos;
  if (palabrasK.length) {
    const karaoke = eventosKaraoke(palabrasK, { tapado: efectos?.ventanas ?? [], hasta: duracion, tiempo: tiempoAss });
    extra = { ventanas: [], sinTitulo: false, ...(efectos ?? {}), eventos: [...(efectos?.eventos ?? []), ...karaoke], estilos: [...(efectos?.estilos ?? []), ...ESTILOS_KARAOKE] };
  }
  writeFileSync(ass, armarAss({
    titulo: clip.titulo, subtitulos: palabrasK.length ? [] : trocear(clip.subtitulos || [], inicio, fin), duracion, cierre: conLogo ? null : cierre, extra,
  }));
  // Cámara (ritmo.mjs): un plano por corte, golpe de zoom con sacudida y destello en las palabras grandes, y color.
  // El color de la fuente no se toca (solo la luz de la cara, más abajo). La voz, limpia y pareja.
  let camara = null;
  if (ritmo) {
    try {
      camara = planDeCamara({
        duracion, cortes,
        frases: (clip.subtitulos || []).map((s) => numero(s.inicio, 0) - inicio),
        palabras: fx.palabras, etiquetas: fx.etiquetas,
      });
    } catch (e) {
      console.warn(`[reels] cámara de ${clip.id}: ${String(e.message || e).slice(0, 160)}`);
    }
  }
  const grado = camara ? `,${camara.filtros}` : '';
  // Luz suave en la cara (antes del zoom) y después la cámara; el color de la fuente queda como está.
  const cadena = (efectos || camara) && process.env.LUZ_CARA !== 'no'
    ? [`[0:v]${encuadre},setsar=1,fps=30[vf]`, luzCara('vf', 'vl', duracion), `[vl]null${grado}[v0]`]
    : [`[0:v]${encuadre},setsar=1,fps=30${grado}[v0]`];
  apoyos.forEach((a, k) => {
    cadena.push(`[${k + 1}:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30,setpts=PTS-STARTPTS+${a.ini.toFixed(2)}/TB[b${k}]`);
    cadena.push(`[v${k}][b${k}]overlay=enable='between(t,${a.ini.toFixed(2)},${(a.ini + a.dur).toFixed(2)})':eof_action=pass[v${k + 1}]`);
  });
  // Palabras grandes (antes de los subtítulos), el ASS y, encima de las píldoras, los íconos.
  const iFx = apoyos.length + 1;
  let actual = `v${apoyos.length}`;
  if (efectos) {
    const r = efectos.cadena(actual, iFx);
    cadena.push(...r.filtros);
    actual = r.salida;
  }
  cadena.push(`[${actual}]ass=${ass}:fontsdir=${FUENTES}[vass]`);
  actual = 'vass';
  if (efectos) {
    const r = efectos.cadenaIconos(actual, iFx);
    cadena.push(...r.filtros);
    actual = r.salida;
  }
  if (ritmo) {
    const b = barraDeProgreso(actual, duracion);
    cadena.push(...b.filtros);
    actual = b.salida;
  }
  const entradasFx = efectos?.entradas ?? [];
  const nFx = entradasFx.filter((a) => a === '-i').length;
  // Con el cierre del logo: se pega al final (video) y la voz sigue en silencio mientras dura.
  const iLogo = apoyos.length + 1 + nFx;
  const tieneAudio = info.audio !== false;
  const durLogo = conLogo ? (await probar(CIERRE_LOGO).catch(() => ({ duracion: 4.5 }))).duracion || 4.5 : 0;
  const voz = efectos || ritmo ? 'highpass=f=80,afftdn=nf=-25,loudnorm=I=-14:TP=-1.5:LRA=11,' : '';
  // Sonidos de los efectos (sonidos.mjs): un archivo por sonido usado, después del logo; si algo falla, sin sonidos.
  let entradasSon = [];
  let nombresSon = [];
  let listaSon = [];
  if (efectos?.sonidos?.length && tieneAudio && process.env.SONIDOS_REELS !== 'no') {
    try {
      const rutas = await asegurarSonidos(correr);
      listaSon = ordenarSonidos(efectos.sonidos, duracion);
      nombresSon = [...new Set(listaSon.map((x) => x.nombre))];
      entradasSon = nombresSon.flatMap((n) => ['-i', rutas[n]]);
    } catch (e) {
      console.warn(`[reels] sonidos de ${clip.id}: ${String(e.message || e).slice(0, 160)}; sale sin sonidos`);
      listaSon = [];
      nombresSon = [];
    }
  }
  const iSon = iLogo + (conLogo ? 1 : 0);
  const conSonidos = nombresSon.length > 0;
  if (conLogo) {
    cadena.push(`[${actual}]null[vsub]`);
    cadena.push(`[${iLogo}:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30[vlogo]`);
    cadena.push('[vsub][vlogo]concat=n=2:v=1:a=0[vout]');
    cadena.push(tieneAudio
      ? `[0:a]${voz}aformat=sample_rates=44100:channel_layouts=stereo,apad=whole_dur=${(duracion + durLogo).toFixed(2)}[abase]`
      : `anullsrc=r=44100:cl=stereo,atrim=duration=${(duracion + durLogo).toFixed(2)}[abase]`);
  } else {
    cadena.push(`[${actual}]null[vout]`);
    if (conSonidos) cadena.push(`[0:a]${voz}aformat=sample_rates=44100:channel_layouts=stereo[abase]`);
  }
  const conAudioPropio = conLogo || conSonidos;
  if (conAudioPropio) {
    const m = conSonidos ? mezclaSonidos('abase', listaSon, iSon, nombresSon) : { filtros: [], salida: 'abase' };
    cadena.push(...m.filtros, `[${m.salida}]anull[aout]`);
  }
  const salida = join(dirTrabajo, `${clip.id}.mp4`);
  await correr('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-ss', inicio.toFixed(2), '-to', fin.toFixed(2), '-i', fuente,
    ...entradasApoyo,
    ...entradasFx,
    ...(conLogo ? ['-i', CIERRE_LOGO] : []),
    ...entradasSon,
    '-filter_complex', cadena.join(';'), '-map', '[vout]', ...(conAudioPropio ? ['-map', '[aout]'] : ['-map', '0:a?']),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100',
    '-movflags', '+faststart', '-threads', '2',
    salida,
  ]);
  await subir(clip.subir_video_a, salida, 'video/mp4');
  if (clip.subir_portada_a) {
    const portada = join(dirTrabajo, `${clip.id}.jpg`);
    try {
      await hacerPortadaReel({
        fuente, seg: inicio + Math.min(1.5, duracion / 2), encuadre, titulo: clip.titulo, salida: portada, dirTrabajo, id: clip.id,
      });
    } catch (e) {
      // Sin portada del estudio no sale (el cuadro suelto rompía la grilla): se arma con un cuadro del reel terminado.
      console.warn(`[reels] portada de ${clip.id}: ${String(e.message || e).slice(0, 160)}; se arma con el reel terminado`);
      await hacerPortadaReel({
        fuente: salida, seg: Math.min(duracion / 2, 6), encuadre: 'scale=1080:1920', titulo: clip.titulo || 'Marco Rossi · Abogado',
        salida: portada, dirTrabajo, id: `${clip.id}-b`,
      });
    }
    await subir(clip.subir_portada_a, portada, 'image/jpeg');
  }
  return { duracion: Number(duracion.toFixed(1)) };
}

// ---------------------------------------------------------------------------
// Unir tomas
// ---------------------------------------------------------------------------

/** Silencios del audio (silencedetect): [[inicio, fin]], el último puede quedar abierto (fin = null). */
function silencios(ruta) {
  return new Promise((resolve) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-nostats', '-i', ruta, '-vn', '-af', 'silencedetect=noise=-35dB:d=0.35', '-f', 'null', '-']);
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

/** Dónde se habla en la toma: sin el silencio del principio («¡acción!») ni el del final. */
export function dondeSeHabla(silen, duracion) {
  let ini = 0;
  let fin = duracion;
  const primero = silen[0];
  if (primero && primero[0] <= 0.1 && primero[1] != null) ini = primero[1];
  const ultimo = silen[silen.length - 1];
  if (ultimo && (ultimo[1] == null || ultimo[1] >= duracion - 0.1) && ultimo[0] > ini) fin = ultimo[0];
  ini = Math.max(0, ini - 0.2);
  fin = Math.min(duracion, fin + 0.35);
  return fin - ini >= 1 ? { ini, fin } : { ini: 0, fin: duracion };
}

async function procesarUnir(id, pedido) {
  const trabajo = trabajos.get(id);
  const dirTrabajo = join(DIR, id);
  mkdirSync(dirTrabajo, { recursive: true });
  trabajo.estado = 'procesando';
  let duracion = 0;
  const recortes = [];
  try {
    const partes = [];
    for (const [k, t] of pedido.tomas.entries()) {
      const fuente = join(dirTrabajo, `toma-${k}`);
      await descargar(t.video_url, fuente);
      const info = await probar(fuente);
      const { ini, fin } = info.audio ? dondeSeHabla(await silencios(fuente), info.duracion) : { ini: 0, fin: info.duracion };
      const vertical = info.alto / info.ancho >= 16 / 9 - 0.01;
      const encuadre = conSdr(info, vertical
        ? 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920'
        : 'crop=w=ih*9/16:h=ih:x=(iw-ih*9/16)/2:y=0,scale=1080:1920');
      const parte = join(dirTrabajo, `parte-${k}.mp4`);
      await correr('ffmpeg', [
        '-y', '-hide_banner', '-loglevel', 'error', '-ss', ini.toFixed(2), '-to', fin.toFixed(2), '-i', fuente,
        ...(info.audio ? [] : ['-f', 'lavfi', '-t', (fin - ini).toFixed(2), '-i', 'anullsrc=r=44100:cl=stereo']),
        '-vf', `${encuadre},setsar=1,fps=30`, '-map', '0:v:0', '-map', info.audio ? '0:a:0' : '1:a:0',
        '-af', 'aformat=sample_rates=44100:channel_layouts=stereo',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
        '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2', '-shortest', '-threads', '2', parte,
      ]);
      partes.push(parte);
      recortes.push({ id: t.id, inicio: Number(ini.toFixed(2)), fin: Number(fin.toFixed(2)), segundos: Number((fin - ini).toFixed(2)) });
      duracion += fin - ini;
      rmSync(fuente, { force: true });
    }
    const lista = join(dirTrabajo, 'lista.txt');
    writeFileSync(lista, partes.map((p) => `file '${p}'`).join('\n'));
    const unido = join(dirTrabajo, 'unido.mp4');
    await correr('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lista, '-c', 'copy', '-movflags', '+faststart', unido]);
    await subir(pedido.subir_a, unido, 'video/mp4');
    trabajo.estado = 'listo';
  } catch (e) {
    trabajo.estado = 'error';
    trabajo.error = String(e.message || e).slice(0, 300);
  } finally {
    rmSync(dirTrabajo, { recursive: true, force: true });
    console.log(`[fabrica] unir ${id}: ${trabajo.estado} (${pedido.tomas.length} tomas, ${duracion.toFixed(1)} s)`);
  }
  if (pedido.avisar_a) {
    try {
      await fetch(pedido.avisar_a, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-fabrica-secreto': String(pedido.avisar_secreto || '') },
        body: JSON.stringify({
          tipo: 'unido', trabajo: id, ref: pedido.ref ?? null, estado: trabajo.estado, error: trabajo.error,
          duracion: Number(duracion.toFixed(2)), tomas: recortes,
        }),
      });
    } catch (e) {
      console.error(`[fabrica] no pude avisar a MR System: ${e.message}`);
    }
  }
}

function validarUnir(p) {
  if (!Array.isArray(p?.tomas) || !p.tomas.length || p.tomas.length > 12) return 'faltan tomas (de 1 a 12)';
  for (const t of p.tomas) if (!/^https:\/\//.test(t?.video_url || '')) return 'cada toma necesita video_url (https)';
  if (!/^https:\/\//.test(p.subir_a || '')) return 'falta subir_a (https)';
  if (p.avisar_a && !/^https:\/\//.test(p.avisar_a)) return 'avisar_a tiene que ser https';
  return null;
}

async function procesar(id, pedido) {
  const trabajo = trabajos.get(id);
  const dirTrabajo = join(DIR, id);
  mkdirSync(dirTrabajo, { recursive: true });
  trabajo.estado = 'procesando';
  try {
    const fuente = join(dirTrabajo, 'fuente');
    await descargar(pedido.video_url, fuente);
    const info = await probar(fuente);
    // Cada línea se limpia aparte: escaparAss colapsa los saltos de línea.
    const cierre = pedido.cierre ? String(pedido.cierre).split('\n').map(escaparAss).filter(Boolean).join('\\N') : CIERRE_DEF;
    for (const clip of trabajo.clips) {
      const datos = pedido.clips.find((c) => c.id === clip.id);
      try {
        Object.assign(clip, await hacerClip(fuente, info, datos, dirTrabajo, cierre), { estado: 'listo' });
      } catch (e) {
        Object.assign(clip, { estado: 'error', error: String(e.message || e).slice(0, 300) });
      }
    }
    trabajo.estado = trabajo.clips.every((c) => c.estado === 'error') ? 'error' : 'listo';
  } catch (e) {
    trabajo.estado = 'error';
    trabajo.error = String(e.message || e).slice(0, 300);
  } finally {
    rmSync(dirTrabajo, { recursive: true, force: true });
    console.log(`[fabrica] trabajo ${id}: ${trabajo.estado} (${trabajo.clips.filter((c) => c.estado === 'listo').length}/${trabajo.clips.length} clips)`);
  }
  if (pedido.avisar_a) {
    try {
      await fetch(pedido.avisar_a, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-fabrica-secreto': String(pedido.avisar_secreto || '') },
        body: JSON.stringify({ trabajo: id, estado: trabajo.estado, error: trabajo.error, clips: trabajo.clips }),
      });
    } catch (e) {
      console.error(`[fabrica] no pude avisar a MR System: ${e.message}`);
    }
  }
}

async function siguiente() {
  if (ocupado) return;
  const proximo = cola.shift();
  if (!proximo) return;
  ocupado = true;
  try {
    if (proximo.tipo === 'unir') await procesarUnir(proximo.id, proximo.pedido);
    else await procesar(proximo.id, proximo.pedido);
  } finally {
    ocupado = false;
    // Se olvidan los trabajos de más de un día.
    for (const [id, t] of trabajos) if (Date.now() - t.creado > 86_400_000) trabajos.delete(id);
    setImmediate(siguiente);
  }
}

function validar(p) {
  if (!/^https:\/\//.test(p?.video_url || '')) return 'falta video_url (https)';
  if (!Array.isArray(p.clips) || !p.clips.length) return 'faltan clips';
  if (p.clips.length > MAX_CLIPS) return `máximo ${MAX_CLIPS} clips por trabajo`;
  for (const c of p.clips) {
    if (!c?.id || !/^[\w-]{1,64}$/.test(String(c.id))) return 'cada clip necesita un id simple';
    if (!/^https:\/\//.test(c.subir_video_a || '')) return `al clip ${c.id} le falta subir_video_a`;
  }
  if (p.avisar_a && !/^https:\/\//.test(p.avisar_a)) return 'avisar_a tiene que ser https';
  return null;
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

export { hacerClip, probar, procesarUnir, trabajos };

if (!SIN_HTTP) mkdirSync(DIR, { recursive: true });
if (!existsSync(join(FUENTES, 'Montserrat-ExtraBold.ttf'))) console.warn(`[fabrica] falta Montserrat-ExtraBold.ttf en ${FUENTES}`);

if (!SIN_HTTP) http
  .createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true, en_cola: cola.length, ocupado });
    if (!autorizado(req)) return json(res, 401, { error: 'No autorizado' });

    if (req.method === 'POST' && url.pathname === '/clips') {
      let pedido;
      try {
        pedido = await leerJson(req);
      } catch (e) {
        return json(res, 400, { error: e.message });
      }
      const problema = validar(pedido);
      if (problema) return json(res, 400, { error: problema });
      const id = randomUUID();
      trabajos.set(id, { estado: 'en_cola', creado: Date.now(), clips: pedido.clips.map((c) => ({ id: String(c.id), estado: 'pendiente' })) });
      cola.push({ id, pedido });
      setImmediate(siguiente);
      return json(res, 202, { trabajo: id, en_cola: cola.length });
    }

    if (req.method === 'POST' && url.pathname === '/unir') {
      let pedido;
      try {
        pedido = await leerJson(req);
      } catch (e) {
        return json(res, 400, { error: e.message });
      }
      const problema = validarUnir(pedido);
      if (problema) return json(res, 400, { error: problema });
      const id = randomUUID();
      trabajos.set(id, { estado: 'en_cola', creado: Date.now(), clips: [] });
      cola.push({ id, pedido, tipo: 'unir' });
      setImmediate(siguiente);
      return json(res, 202, { trabajo: id, en_cola: cola.length });
    }

    const m = url.pathname.match(/^\/trabajos\/([\w-]+)$/);
    if (req.method === 'GET' && m) {
      const t = trabajos.get(m[1]);
      return t ? json(res, 200, { trabajo: m[1], ...t }) : json(res, 404, { error: 'No existe' });
    }
    json(res, 404, { error: 'No existe' });
  })
  .listen(PORT, '127.0.0.1', () => console.log(`[fabrica] escuchando en 127.0.0.1:${PORT}`));
