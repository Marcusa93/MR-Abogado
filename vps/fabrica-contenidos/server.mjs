#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Fábrica de contenidos (VPS): arma historias y reels (video 9:16, con voz en off si se pide) y publicaciones
// y carruseles (imágenes 4:5) a partir de plantillas HTML de HyperFrames (vps/plantillas-video), con stock de fondo,
// y las páginas de las guías para descargar (plantilla 'guia').
//
// MR System (edge function `reels-fabrica`) escribe los textos, elige el video de stock y le pide acá
// las piezas. Cada pieza terminada se sube a Supabase Storage con las URLs firmadas que manda MR
// System, y al final se le avisa por POST (mismo esquema que vps/fabrica-reels).
//
// POST /piezas   (Authorization: Bearer <FABRICA_TOKEN>, el mismo de la fábrica de reels)
//   {
//     piezas: [{
//       id: "…",                                  // id simple (el contenido en MR System)
//       plantilla: "historia-dato",               // carpeta en DIR_PLANTILLAS
//       variables: { eyebrow, titulo, cuerpo, fuente, cierre, web },   // ver la plantilla
//       fondo_url: "https://cdn.pixabay.com/…",   // opcional: video de stock (hosts permitidos abajo)
//       fondo_tipo: "imagen",                     // opcional: fondo_url es un dibujo; se anima con un acercamiento
//       voz: { texto: "…" },                      // opcional: locución; la pieza
//                                                 //   dura lo que la voz más el cierre (10 a 30 s)
//       subir_video_a: "https://…",               // URL firmada de subida (PUT)
//       subir_portada_a: "https://…"              // opcional, JPG
//     }],
//     avisar_a: "https://…/functions/v1/reels-fabrica",   // opcional
//     avisar_secreto: "…"                                 // header x-fabrica-secreto
//   }
//   Pieza de imágenes fijas (publicación 4:5 o carrusel), con tipo: 'imagenes':
//     {
//       id, tipo: 'imagenes', plantilla: "placa",
//       comunes: { eyebrow, web },                // valen para todas las placas
//       placas: [{ tipo, titulo, cuerpo, fuente, cierre, subir_a }],   // 1 a 10, en orden; subir_a: URL firmada (JPG)
//       fondo_url: "https://cdn.pixabay.com/…",   // opcional: foto de la primera placa (o un video, y se saca un cuadro)
//       fondo_tipo: "foto" | "video"              // opcional: "foto" si fondo_url es una imagen
//     }
//     Todas las placas salen de un solo Chrome (`hyperframes snapshot`, una placa por segundo de la línea de
//     tiempo). Si falla una, falla la pieza entera: un carrusel incompleto no sirve.
//   Páginas de una guía para descargar (tipo 'imagenes', plantilla 'guia'): cada placa trae `datos` (una PaginaGuia
//     de supabase/functions/_shared/guias-core.ts) en vez de titulo/cuerpo/fuente/cierre, y su subir_a:
//       placas: [{ datos: { tipo: 'portada', titulo, bajada, para_quien, publico }, subir_a }, …]   // 1 a 10
//     fondo_url (fondo_tipo 'foto') es el dibujo hecho con IA para la portada; va sin suavizar.
//   → 202 { trabajo }
//   Video por escenas (reel de 45 a 90 s), con tipo: 'escenas':
//     {
//       id, tipo: 'escenas', titulo, cierre?,              // título arriba los primeros 4 s; cierre de 3 s
//       escenas: [{ texto, visual?: { tipo: 'video' | 'imagen', url, sostener? } }],   // 2 a 10; texto = lo que dice Daniela
//                                                         // sostener: clip animado, una vez y queda el último cuadro
//       subtitulos?: 'grandes',                            // de 1 a 3 palabras, grandes y con un saltito
//       subir_video_a, subir_portada_a?
//     }
//     Voz de Daniela por escena, un fondo por escena (video en bucle o imagen con acercamiento lento sobre su propio
//     desenfoque), subtítulos ASS (Montserrat, como los reels). Solo ffmpeg.
//   Voz (historias, reels, escenas y escenario): voz_de: 'marco' | 'daniela' en cualquier pieza con locución.
//     'marco' = su voz clonada en ElevenLabs (ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID, ELEVENLABS_MODELO en el env;
//     un reintento y, si falla, la pieza da error: nunca mezcla voces). Sin voz_de o sin clave, Daniela (Piper).
//     El aviso trae por pieza voz: { de, proveedor: 'elevenlabs' | 'piper', modelo, caracteres } para el costo.
//     y, si renderizó en Modal, gpu: { proveedor: 'modal', tomas, segundos } (segundos de Blender sumados).
//   Música (historias, reels y escenas), opcional en cualquier pieza de video:
//     musica: { url: "https://…supabase.co/…", volumen: 0.2 }   // pista del banco del estudio (banco_medios 'musica')
//     Va en bucle debajo de todo, entra y sale con fundido, baja sola mientras habla la voz (sidechain) y el total
//     queda a -14 LUFS (lo que piden Instagram y TikTok). Si la mezcla falla, el video sale sin música.
//   Aviso: { tipo: 'piezas', trabajo, estado, error?, piezas: [{ id, estado, error?, duracion, segundos, placas, voz? }] }
//   Video en un mundo 3D low-poly (universo «Escenario»), con tipo: 'escenario':
//     { id, tipo: 'escenario', titulo, escenas: [{ texto }], mundo: { …Mundo3d de _shared/escenas3d-core.ts, con una
//       toma por escena }, musica?, subir_video_a, subir_portada_a? }
//     Primero la voz de cada escena (así cada toma dura lo que se dice); después Blender (vps/escenas-3d/construir.py,
//     Workbench) renderiza el mundo toma por toma y se arma como un video por escenas: subtítulos, música y cierre.
//     Sin IA: el video sale entero de Blender.
// POST /miniatura  { url, tipo: 'video'|'foto', subir_a } → { ancho, alto, duracion }  (banco del estudio; sin cola)
// GET /trabajos/<id>  → estado del trabajo
// GET /health         → 200 ok
//
// Una pieza a la vez: la VPS tiene 2 núcleos y otros servicios, y Chrome renderiza sin placa de video.
//
// Env: PORT (8725), FABRICA_TOKEN (obligatorio), DIR_TRABAJO (StateDirectory), DIR_PLANTILLAS,
//      HF_BIN (hyperframes), HYPERFRAMES_CACHE_DIR (Chrome), MAX_FONDO_MB (300), MAX_PIEZAS (6)
// ---------------------------------------------------------------------------

import http from 'node:http';
import { spawn } from 'node:child_process';
import { cpSync, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { claveTomas, claveVoz, crearReuso } from './reuso.mjs';

const PORT = Number(process.env.PORT || 8725);
const TOKEN = process.env.FABRICA_TOKEN || '';
const DIR = process.env.DIR_TRABAJO || process.env.STATE_DIRECTORY || '/var/lib/fabrica-contenidos';
const PLANTILLAS = process.env.DIR_PLANTILLAS || '/opt/fabrica-contenidos/plantillas';
const HF_BIN = process.env.HF_BIN || '/opt/fabrica-contenidos/node_modules/.bin/hyperframes';
const MAX_FONDO = Number(process.env.MAX_FONDO_MB || 300) * 1024 * 1024;
const MAX_PIEZAS = Number(process.env.MAX_PIEZAS || 6);
const MAX_PLACAS = 10; // Instagram acepta carruseles de hasta 10
// Guías para descargar: tipos de página que dibuja la plantilla 'guia' y topes para que un pedido raro no rompa nada.
const TIPOS_GUIA = ['portada', 'problema', 'pasos', 'linea_tiempo', 'ejemplo', 'checklist', 'comparativa', 'modelo', 'normas', 'cierre', 'anuncio'];
const MAX_TEXTO_GUIA = 700;
const MAX_DATOS_GUIA = 64 * 1024;
const DURACION = 10; // las plantillas de historia duran 10 s (con voz, lo que dure la locución)
const PIPER_BIN = process.env.PIPER_BIN || '/opt/piper/piper';
const PIPER_VOZ = process.env.PIPER_VOZ || '/opt/piper/voces/es_AR-daniela-high.onnx';
const VOZ_RITMO = Number(process.env.VOZ_RITMO || 1.06); // >1 = más lenta
// Voz de Marco (clonación profesional en ElevenLabs). La clave vive solo en el env del servicio.
const EL_KEY = process.env.ELEVENLABS_API_KEY || '';
const EL_VOZ = process.env.ELEVENLABS_VOICE_ID || '';
const EL_MODELO = process.env.ELEVENLABS_MODELO || 'eleven_v4';
// Ajustes de la voz de Marco (06/12/2026, Marco eligió la prueba 17: «cantadito» la llevaba a lo cordobés y el estilo
// alto la sobreactuaba; la indicación entre corchetes la entienden los modelos v3/v4).
const numEnv = (k, d) => { const n = Number(process.env[k]); return Number.isFinite(n) && process.env[k] !== '' ? n : d; };
const EL_AJUSTES = {
  stability: numEnv('ELEVENLABS_ESTABILIDAD', 0.35),
  similarity_boost: numEnv('ELEVENLABS_PARECIDO', 1.0),
  style: numEnv('ELEVENLABS_ESTILO', 0.2),
  use_speaker_boost: true,
};
const EL_INDICACION = /^eleven_v[34]/.test(EL_MODELO)
  ? (process.env.ELEVENLABS_INDICACION ?? '[acento tucumano, del norte argentino, relajado]').trim()
  : '';
// Video por escenas: subtítulos con la fuente de la fábrica de reels (Montserrat ExtraBold).
const FUENTES = process.env.DIR_FUENTES || '/opt/fabrica-reels/fuentes';
const MAX_ESCENAS = 10;
const BLENDER = process.env.BLENDER_BIN || '/opt/blender/blender';
const CONSTRUIR_3D = process.env.CONSTRUIR_3D || '/opt/escenas-3d/construir.py';
// Render con placa de video en Modal (luz real); si falla o no está configurado, Workbench en la VPS.
const RENDER_MODAL = process.env.RENDER_MODAL || '/opt/escenas-3d/render_modal.py';
const PYTHON_MODAL = process.env.PYTHON_MODAL || '/opt/modal/bin/python';
// Voces y tomas 3D guardadas para no pagarlas dos veces (reuso.mjs; REUSO=no lo apaga, vencen a los 60 días sin uso).
const REUSO = crearReuso(join(process.env.DIR_TRABAJO || process.env.STATE_DIRECTORY || '/var/lib/fabrica-contenidos', 'reuso'));
const USAR_MODAL = process.env.MODAL_ESCENARIO !== 'no' && Boolean(process.env.MODAL_TOKEN_ID) && existsSync(PYTHON_MODAL);
const MAX_OBJETOS_3D = 60;
const NAVY = '0x0a1929';
const CIERRE_ESCENAS = 'Primera consulta virtual sin cargo\\NLlevate un diagnóstico de tu caso\\Nmarcorossi.com.ar';
// Cierre con el logo animado (plantilla vps/plantillas-video/cierre-logo, renderizada una vez). Si no está, cierre de
// texto sobre el fondo de la marca.
const CIERRE_LOGO = process.env.CIERRE_LOGO || join(PLANTILLAS, 'cierre-logo', 'cierre.mp4');
// Universo stickman: el dibujante (canvas) vive al lado del servidor; npm install en esa carpeta (@napi-rs/canvas).
const ARCHIVO = process.env.DIR_ARCHIVO || join(dirname(new URL(import.meta.url).pathname), 'archivo');
const STICKMAN = process.env.DIR_STICKMAN || join(dirname(new URL(import.meta.url).pathname), 'stickman');
// Videos de fondo: solo de los bancos de stock y del Storage de MR System.
const HOSTS_FONDO = [
  /^cdn\.pixabay\.com$/, /^pixabay\.com$/, /^videos\.pexels\.com$/, /^images\.pexels\.com$/, /^[a-z0-9]+\.supabase\.co$/,
];

if (!TOKEN) {
  console.error('Falta FABRICA_TOKEN');
  process.exit(1);
}

const trabajos = new Map(); // id → { estado, creado, piezas: [{ id, estado, error }] }
const cola = [];
let ocupado = false;

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

function autorizado(req) {
  const recibido = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  const esperado = Buffer.from(TOKEN);
  return recibido.length === esperado.length && timingSafeEqual(recibido, esperado);
}

function json(res, status, cuerpo) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(cuerpo));
}

async function leerJson(req, max = 512 * 1024) {
  let total = 0;
  const partes = [];
  for await (const p of req) {
    total += p.length;
    if (total > max) throw new Error('cuerpo demasiado grande');
    partes.push(p);
  }
  return JSON.parse(Buffer.concat(partes).toString('utf8') || '{}');
}

// Portada de los reels (05/12/2026): el mismo diseño en todos para que la grilla del perfil se vea prolija. Un cuadro
// del video (sin subtítulos cuando se puede; si el cuadro ya trae texto, desenfocado), oscurecido, con el título en
// una caja navy en el centro y «MARCO ROSSI · ABOGADO» en celeste arriba. Instagram muestra en la grilla el centro
// 3:4 de la portada 9:16: todo va ahí. Sin título, el cuadro solo (como antes). PORTADA_TITULO=no lo apaga.
// Portadas del feed (05/12/2026, versión B que eligió Marco: cada formato con su cara, todas con el logo).
//   'tipografica' (reels cortos e historias): fondo navy liso, título grande con una palabra en celeste (hasta el 07/12/2026, mostaza).
//   'imagen' (videos por escenas y el Escenario 3D): el cuadro nítido, una banda oscura abajo con el título y arriba
//   «LOS CASOS DE MARTÍN · CAP. N» en la serie o «MARCO ROSSI · ABOGADO». La grilla del perfil muestra el centro 3:4
//   (y de 240 a 1680): todo lo importante va adentro.
const NO_DESTACAR = new Set(['para', 'como', 'cuando', 'donde', 'desde', 'hasta', 'sobre', 'entre', 'porque', 'pueden',
  'puede', 'tenés', 'tiene', 'cosas', 'estas', 'todos', 'todas', 'antes', 'después', 'tenes', 'queda', 'hacer', 'cuánto', 'cuanto']);
function palabraDestacada(titulo) {
  const palabras = String(titulo ?? '').split(/\s+/).map((p) => p.replace(/[¿?¡!.,:;«»"()]/g, '')).filter(Boolean);
  // Una sigla (ART, ANSES, LCT) gana; si no, la palabra más larga que no sea de relleno (la última si empatan).
  const sigla = palabras.filter((p) => /^[A-ZÁÉÍÓÚÑ]{2,6}$/.test(p)).pop();
  if (sigla) return sigla;
  let mejor = '';
  for (const p of palabras) if (p.length >= 4 && !NO_DESTACAR.has(p.toLowerCase()) && p.length >= mejor.length) mejor = p;
  return mejor;
}
let logoBlanco = null;
async function logoParaPortada() {
  if (logoBlanco && existsSync(logoBlanco)) return logoBlanco;
  const svg = join(PLANTILLAS, 'placa', 'assets', 'mr-logo-blanco.svg');
  const png = join(tmpdir(), 'mr-logo-blanco-portada.png');
  if (!existsSync(svg)) return null;
  await correr('ffmpeg', ['-y', '-loglevel', 'error', '-width', '330', '-i', svg, '-frames:v', '1', png]).catch(() => null);
  logoBlanco = existsSync(png) ? png : null;
  return logoBlanco;
}
const ass = (s) => String(s ?? '').replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim();

async function hacerPortada(video, dir, seg, titulo, { estilo = 'imagen', serie = null, capitulo = null } = {}) {
  const portada = join(dir, 'portada.jpg');
  const limpio = ass(titulo);
  if (!limpio || process.env.PORTADA_TITULO === 'no') {
    await correr('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(seg), '-i', video, '-frames:v', '1', '-q:v', '3', portada]);
    return portada;
  }
  const navy = '&H0029190A';
  const celeste = '&H00CCAC66'; // celeste del estudio (#66ACCC): nada dorado ni mostaza (Marco, 07/12/2026)
  const blanco = '&H00FFFFFF';
  const estilos = [
    `Style: Ante,Montserrat ExtraBold,34,${celeste},${celeste},&H00000000,&H00000000,-1,0,0,0,100,100,6,0,1,0,0,7,90,90,0,1`,
    `Style: Pill,Montserrat ExtraBold,36,${navy},${navy},${celeste},${celeste},-1,0,0,0,100,100,4,0,3,16,0,7,70,70,0,1`,
    `Style: Grande,Montserrat ExtraBold,${limpio.length > 46 ? 92 : 108},${blanco},${blanco},&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,4,90,90,0,1`,
    `Style: Banda,Montserrat ExtraBold,${limpio.length > 46 ? 76 : 88},${blanco},${blanco},&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,0,4,1,80,80,0,1`,
  ];
  let eventos;
  if (estilo === 'tipografica') {
    const clave = palabraDestacada(limpio);
    const k = clave ? limpio.indexOf(clave) : -1;
    const texto = k < 0 ? limpio : `${limpio.slice(0, k)}{\\c${celeste}&}${clave}{\\c${blanco}&}${limpio.slice(k + clave.length)}`;
    eventos = [['Ante', '{\\an7\\pos(90,330)}MARCO ROSSI · ABOGADO'], ['Grande', `{\\an4\\pos(90,930)}${texto}`]];
  } else {
    const ante = serie === 'martin' ? `LOS CASOS DE MARTÍN${capitulo ? ` · CAP. ${capitulo}` : ''}` : 'MARCO ROSSI · ABOGADO';
    eventos = [['Pill', `{\\an7\\pos(70,300)}${ante}`], ['Banda', `{\\an1\\pos(80,1600)}${limpio}`]];
  }
  const a = join(dir, 'portada.ass');
  writeFileSync(a, [
    '[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1080', 'PlayResY: 1920', 'WrapStyle: 0', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...estilos, '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...eventos.map(([st, tx], i) => `Dialogue: ${i},0:00:00.00,0:00:05.00,${st},,0,0,0,,${tx}`),
  ].join('\n'));
  const logo = await logoParaPortada();
  const tipografica = estilo === 'tipografica';
  const entradas = tipografica ? ['-f', 'lavfi', '-i', 'color=c=0x0a1929:s=1080x1920'] : ['-ss', String(seg), '-i', video];
  const base = tipografica ? '[0:v]null' : '[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,'
    + 'eq=contrast=1.08:saturation=1.12,vignette=PI/5,drawbox=y=1180:w=iw:h=740:color=black@0.45:t=fill';
  // El logo: abajo a la izquierda en la tipográfica, arriba a la derecha sobre la imagen.
  const pos = tipografica ? 'x=90:y=1480' : 'x=W-w-80:y=290';
  const grafo = logo
    ? `${base},ass=${a}:fontsdir=${FUENTES}[b];[1:v]format=rgba[l];[b][l]overlay=${pos}`
    : `${base},ass=${a}:fontsdir=${FUENTES}`;
  await correr('ffmpeg', [
    '-y', '-loglevel', 'error', ...entradas, ...(logo ? ['-i', logo] : []), '-frames:v', '1',
    '-filter_complex', grafo, '-q:v', '3', portada,
  ]);
  return portada;
}

function correr(cmd, args, opciones = {}, entrada = null) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: [entrada === null ? 'ignore' : 'pipe', 'pipe', 'pipe'], ...opciones });
    let log = '';
    const guardar = (d) => { log = (log + d).slice(-4000); };
    p.stdout.on('data', guardar);
    p.stderr.on('data', guardar);
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(log) : reject(new Error(`${cmd.split('/').pop()} salió con ${code}: ${log.slice(-600)}`))));
    if (entrada !== null) p.stdin.end(entrada);
  });
}

function duracionDe(ruta) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', ruta]);
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', (code) => (code === 0 && Number(out) > 0 ? resolve(Number(out)) : reject(new Error('no pude medir la locución'))));
  });
}

/**
 * Locución con Piper (voz argentina es_AR-daniela-high, local y gratis). Un poco más lenta y con más variación
 * que la configuración de fábrica, para que suene menos robótica; después, cuerpo y volumen parejo.
 */
async function locucion(texto, dir, salida = join(dir, 'assets', 'voz.wav'), pieza = null) {
  if (pieza?.voz_de === 'marco' && EL_KEY && EL_VOZ) return locucionMarco(texto, dir, salida, pieza);
  if (pieza) pieza._voz = { de: 'daniela', proveedor: 'piper', modelo: 'es_AR-daniela-high', caracteres: 0 };
  const cruda = join(dir, `voz-cruda-${randomUUID().slice(0, 8)}.wav`);
  await correr(PIPER_BIN, [
    '--model', PIPER_VOZ, '--output_file', cruda,
    '--length_scale', String(VOZ_RITMO), '--noise_scale', '0.72', '--noise_w', '0.85', '--sentence_silence', '0.3',
  ], { env: { ...process.env, LD_LIBRARY_PATH: dirname(PIPER_BIN) } }, String(texto).slice(0, 600));
  await correr('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error', '-i', cruda,
    '-af', 'highpass=f=70,acompressor=threshold=-20dB:ratio=3:attack=5:release=80,loudnorm=I=-16:TP=-1.5:LRA=11',
    '-ar', '44100', '-ac', '1', salida,
  ]);
  rmSync(cruda, { force: true });
  return duracionDe(salida);
}

/** Locución con la voz clonada de Marco (ElevenLabs). Un reintento; si vuelve a fallar, error (no se mezcla con Daniela). */
async function locucionMarco(texto, dir, salida, pieza) {
  const t = String(texto).slice(0, 1500);
  const pedido = EL_INDICACION ? `${EL_INDICACION} ${t}` : t;
  const v = pieza._voz?.proveedor === 'elevenlabs' ? pieza._voz : { de: 'marco', proveedor: 'elevenlabs', modelo: EL_MODELO, caracteres: 0 };
  pieza._voz = v;
  // La misma frase con la misma voz y los mismos ajustes ya se pagó: se reutiliza (y suena igual que la vez anterior).
  const clave = claveVoz({ proveedor: 'elevenlabs', voz: EL_VOZ, modelo: EL_MODELO, ajustes: EL_AJUSTES, texto: pedido });
  if (REUSO.traerVoz(clave, salida)) {
    v.reusadas = (v.reusadas || 0) + 1;
    return duracionDe(salida);
  }
  const cruda = join(dir, `voz-cruda-${randomUUID().slice(0, 8)}.mp3`);
  let ultimo = null;
  for (let intento = 0; intento < 2; intento++) {
    try {
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${EL_VOZ}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'xi-api-key': EL_KEY, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({ text: pedido, model_id: EL_MODELO, voice_settings: EL_AJUSTES }),
        signal: AbortSignal.timeout(120_000),
      });
      if (!r.ok) throw new Error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 200)}`);
      writeFileSync(cruda, Buffer.from(await r.arrayBuffer()));
      ultimo = null;
      break;
    } catch (e) {
      ultimo = e;
    }
  }
  if (ultimo) throw new Error(`no pude generar la voz de Marco (${String(ultimo.message || ultimo).slice(0, 220)})`);
  v.caracteres += pedido.length;
  // Ya viene limpia: solo graves y volumen parejo (igual nivel que Daniela).
  await correr('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error', '-i', cruda,
    '-af', 'highpass=f=70,loudnorm=I=-16:TP=-1.5:LRA=11',
    '-ar', '44100', '-ac', '1', salida,
  ]);
  rmSync(cruda, { force: true });
  REUSO.guardarVoz(clave, salida);
  return duracionDe(salida);
}

function hostPermitido(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && HOSTS_FONDO.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

async function descargar(url, destino) {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`no pude bajar el video de fondo (${r.status})`);
  if (Number(r.headers.get('content-length') || 0) > MAX_FONDO) throw new Error('el video de fondo supera el tamaño máximo');
  await pipeline(Readable.fromWeb(r.body), createWriteStream(destino));
  if (statSync(destino).size > MAX_FONDO) throw new Error('el video de fondo supera el tamaño máximo');
}

function tieneAudio(ruta) {
  return new Promise((resolve) => {
    const p = spawn('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', ruta]);
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', () => resolve(out.trim().length > 0));
    p.on('error', () => resolve(false));
  });
}

/**
 * Efectos de edición sobre la pista de voz (Escenario): soplido en los cortes y «pop» en los gráficos, bajos, como los
 * videos profesionales. Se generan con ffmpeg (sin archivos ni licencias). Si falla, la voz queda como estaba.
 */
async function sumarEfectos(voz, efectos, dir) {
  const lista = efectos.filter((x) => x.t >= 0).slice(0, 40);
  if (!lista.length) return;
  const whoosh = join(dir, 'fx-whoosh.wav');
  const pop = join(dir, 'fx-pop.wav');
  const caja = join(dir, 'fx-caja.wav');
  await correr('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i',
    'anoisesrc=d=0.42:c=pink:a=0.7,highpass=f=350,lowpass=f=4200,afade=t=in:d=0.2,afade=t=out:st=0.2:d=0.22', '-ar', '44100', '-ac', '1', whoosh]);
  await correr('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i',
    "aevalsrc='0.7*sin(2*PI*(500+2600*t)*t)*exp(-38*t)':d=0.14:s=44100", '-ac', '1', pop]);
  // Caja registradora («ka-ching») cuando aparece un monto: el golpe del cajón y la campanita.
  await correr('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i',
    "aevalsrc='if(lt(t,0.09),0.6*(2*random(0)-1)*exp(-25*t),0)+if(gte(t,0.08),0.42*sin(2*PI*2637*(t-0.08))*exp(-4.5*(t-0.08))+0.3*sin(2*PI*3951*(t-0.08))*exp(-5.5*(t-0.08))+0.18*sin(2*PI*5274*(t-0.08))*exp(-7*(t-0.08)),0)':d=1.2:s=44100",
    '-ac', '1', caja]);
  const salida = join(dir, 'voz-fx.wav');
  const partes = [];
  const etiquetas = [];
  // Entrada de cada sonido en ffmpeg y su volumen debajo de la voz.
  for (const [n, tipo, vol] of [[1, 'whoosh', 0.22], [2, 'pop', 0.3], [3, 'caja', 0.5]]) {
    const xs = lista.filter((x) => x.tipo === tipo);
    if (!xs.length) continue;
    partes.push(`[${n}:a]asplit=${xs.length}${xs.map((_, k) => `[${tipo}${k}]`).join('')}`);
    xs.forEach((x, k) => { partes.push(`[${tipo}${k}]adelay=${Math.round(x.t * 1000)},volume=${vol}[x${etiquetas.length}]`); etiquetas.push(`[x${etiquetas.length}]`); });
  }
  partes.push(`[0:a]${etiquetas.join('')}amix=inputs=${etiquetas.length + 1}:duration=first:normalize=0[a]`);
  await correr('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', voz, '-i', whoosh, '-i', pop, '-i', caja,
    '-filter_complex', partes.join(';'), '-map', '[a]', '-ar', '44100', '-ac', '1', salida]);
  cpSync(salida, voz);
}

/**
 * Música debajo del video terminado (sin volver a codificar la imagen): en bucle, con fundidos, más baja mientras
 * habla la voz (sidechaincompress con la voz como llave) y el total a -14 LUFS. Si algo falla, queda el video como
 * estaba: la música es un extra, no un motivo para perder la pieza.
 */
async function mezclarMusica(video, musica, dir) {
  if (!musica?.url) return false;
  const pista = join(dir, `musica-${randomUUID().slice(0, 8)}`);
  const salida = join(dir, `con-musica-${randomUUID().slice(0, 8)}.mp4`);
  try {
    await descargar(musica.url, pista);
    const dur = await duracionDe(video);
    const vol = Math.min(0.5, Math.max(0.05, Number(musica.volumen) || 0.2));
    const fadeOut = Math.max(0, dur - 2.5).toFixed(2);
    const cama = `[1:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${vol},afade=t=in:d=1.5,afade=t=out:st=${fadeOut}:d=2.5`;
    const filtro = (await tieneAudio(video))
      ? `${cama}[m];[0:a]aformat=sample_rates=44100:channel_layouts=stereo,asplit=2[v][llave];` +
        `[m][llave]sidechaincompress=threshold=0.015:ratio=10:attack=15:release=450[md];` +
        `[v][md]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[a]`
      : `${cama},volume=2.2,loudnorm=I=-16:TP=-1.5:LRA=11[a]`;
    await correr('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error', '-i', video, '-stream_loop', '-1', '-i', pista,
      '-filter_complex', filtro, '-map', '0:v', '-map', '[a]', '-t', dur.toFixed(2),
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-movflags', '+faststart', salida,
    ]);
    cpSync(salida, video);
    return true;
  } catch (e) {
    console.warn(`[contenidos] música: ${e.message}`);
    return false;
  } finally {
    rmSync(pista, { force: true });
    rmSync(salida, { force: true });
  }
}

/**
 * Los datos de una página de guía, tal cual llegan pero acotados: textos de hasta MAX_TEXTO_GUIA caracteres,
 * listas de hasta 12 elementos, claves simples y pocos niveles de profundidad (la plantilla usa tres).
 */
function limpiarDatosGuia(v, nivel = 0) {
  if (typeof v === 'string') return v.slice(0, MAX_TEXTO_GUIA);
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (!v || typeof v !== 'object' || nivel >= 4) return null;
  if (Array.isArray(v)) return v.slice(0, 12).map((x) => limpiarDatosGuia(x, nivel + 1));
  const salida = {};
  for (const [clave, valor] of Object.entries(v).slice(0, 20)) {
    if (/^[a-z][a-z_]{0,29}$/.test(clave)) salida[clave] = limpiarDatosGuia(valor, nivel + 1); // ni __proto__
  }
  return salida;
}

async function subir(url, ruta, tipo) {
  const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': tipo, 'x-upsert': 'true' }, body: readFileSync(ruta) });
  if (!r.ok) throw new Error(`no pude subir la pieza (${r.status}): ${(await r.text()).slice(0, 200)}`);
}

// ---------------------------------------------------------------------------
// Pieza
// ---------------------------------------------------------------------------

async function hacerPieza(pieza, dirTrabajo) {
  const inicio = Date.now();
  const dir = join(dirTrabajo, pieza.id);
  // Sin los restos de pruebas locales (.hyperframes/, renders/): son de otro usuario y HyperFrames los rehace.
  cpSync(join(PLANTILLAS, pieza.plantilla), dir, {
    recursive: true,
    filter: (origen) => !/[\\/](\.hyperframes|renders)([\\/]|$)/.test(origen),
  });
  const variables = { ...(pieza.variables || {}) };
  const html = join(dir, 'index.html');
  let pagina = readFileSync(html, 'utf8');

  // Con voz, la historia dura lo que la locución más el cierre (entre 10 y 30 s).
  let duracion = DURACION;
  if (pieza.voz?.texto) {
    const segVoz = await locucion(pieza.voz.texto, dir, undefined, pieza);
    duracion = Math.min(30, Math.max(DURACION, Math.ceil(segVoz + 0.5 + 3)));
    variables.con_voz = true;
    variables.duracion = duracion;
    pagina = pagina.replaceAll(`data-duration="${DURACION}"`, `data-duration="${duracion}"`);
  }
  // HyperFrames busca los medios en el HTML antes de correr la página: lo que no va se saca del todo
  // (si no, falla por el archivo que no existe aunque la plantilla lo quite después).
  if (!pieza.voz?.texto) pagina = pagina.replace(/<audio id="voz"[^>]*><\/audio>\s*/, '');
  if (!pieza.fondo_url) pagina = pagina.replace(/<video id="fondo"[^>]*><\/video>\s*/, '');
  writeFileSync(html, pagina);

  if (pieza.fondo_url && pieza.fondo_tipo === 'imagen') {
    // Fondo dibujado (estilo de dibujo): la imagen centrada sobre su desenfoque, con un acercamiento lento.
    await fondoEscena({ tipo: 'imagen', url: pieza.fondo_url }, dir, 0, duracion, join(dir, 'assets', 'fondo.mp4'));
    variables.fondo_video = true;
  } else if (pieza.fondo_url) {
    const original = join(dirTrabajo, `${pieza.id}-original`);
    await descargar(pieza.fondo_url, original);
    // Vertical 1080×1920, 10 s (en bucle si es más corto), sin sonido, suavizado para que el texto
    // no compita con el fondo. Keyframe por segundo: HyperFrames busca cuadros rápido.
    await correr('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-stream_loop', '-1', '-i', original, '-t', String(duracion),
      '-vf', 'scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,setsar=1,fps=30,gblur=sigma=5',
      '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-g', '30', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart', '-threads', '2',
      join(dir, 'assets', 'fondo.mp4'),
    ]);
    rmSync(original, { force: true });
    variables.fondo_video = true;
  }

  const salida = join(dir, 'salida.mp4');
  await correr(HF_BIN, [
    'render', dir, '--fps', '30', '--workers', '1', '--quiet',
    '--variables', JSON.stringify(variables), '-o', salida,
  ], { cwd: dir });

  const conMusica = await mezclarMusica(salida, pieza.musica, dir);
  await subir(pieza.subir_video_a, salida, 'video/mp4');
  if (pieza.subir_portada_a) {
    // Reels cortos e historias: portada tipográfica navy con el logo (el cuadro ya trae los textos de la plantilla).
    // Sin portada del estudio no sale (el cuadro suelto rompía la grilla): si falla, se reintenta una vez.
    const tituloP = pieza.variables?.titulo ?? pieza.titulo;
    const portada = await hacerPortada(salida, dir, 7, tituloP, { estilo: 'tipografica' })
      .catch(async () => hacerPortada(salida, dir, 7, tituloP, { estilo: 'tipografica' }));
    await subir(pieza.subir_portada_a, portada, 'image/jpeg');
  }
  return { duracion, segundos: Math.round((Date.now() - inicio) / 1000), musica: conMusica };
}

/**
 * Imágenes fijas (publicación o carrusel) con la plantilla de placas: los datos van escritos en la página
 * (`hyperframes snapshot` no recibe variables), cada placa ocupa un segundo y se fotografía en el medio.
 */
async function hacerImagenes(pieza, dirTrabajo) {
  const inicio = Date.now();
  const dir = join(dirTrabajo, pieza.id);
  cpSync(join(PLANTILLAS, pieza.plantilla), dir, {
    recursive: true,
    filter: (origen) => !/[\\/](\.hyperframes|renders)([\\/]|$)/.test(origen),
  });
  const n = pieza.placas.length;
  const esGuia = pieza.plantilla === 'guia';

  // Foto de fondo de la primera placa: una foto de stock (fondo_tipo 'foto') o un cuadro del video de stock,
  // recortada a 4:5 y apenas suavizada. Si no se puede, la placa sale con el fondo de la marca (no vale la pena
  // perder la pieza por la foto). En las guías es el dibujo de la portada: va sin suavizar.
  let conFoto = false;
  if (pieza.fondo_url) {
    const esFoto = pieza.fondo_tipo === 'foto';
    try {
      await correr('ffmpeg', [
        '-y', '-hide_banner', '-loglevel', 'error', '-rw_timeout', '30000000',
        ...(esFoto ? [] : ['-ss', '1.5']), '-i', pieza.fondo_url, '-frames:v', '1',
        '-vf', `scale=1080:1350:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1350,setsar=1`,
        '-q:v', '2', join(dir, 'assets', 'fondo.jpg'),
      ]);
      conFoto = existsSync(join(dir, 'assets', 'fondo.jpg'));
    } catch (e) {
      console.warn(`[contenidos] sin foto de fondo para ${pieza.id}: ${String(e.message || e).slice(0, 200)}`);
    }
  }

  const texto = (v, max) => String(v ?? '').slice(0, max);
  const datos = esGuia
    ? {
      // Guía: cada página es una PaginaGuia; total = páginas sin contar la del anuncio (para «n / total»).
      web: texto(pieza.comunes?.web || 'marcorossi.com.ar', 60),
      fondo_imagen: conFoto,
      total: pieza.placas.filter((p) => p.datos?.tipo !== 'anuncio').length,
      paginas: pieza.placas.map((p, i) => ({ ...limpiarDatosGuia(p.datos), n: i + 1 })),
    }
    : {
      eyebrow: texto(pieza.comunes?.eyebrow, 40),
      web: texto(pieza.comunes?.web || 'marcorossi.com.ar', 60),
      fondo_imagen: conFoto,
      placas: pieza.placas.map((p) => ({
        tipo: texto(p.tipo, 20), titulo: texto(p.titulo, 120), cuerpo: texto(p.cuerpo, 400),
        fuente: texto(p.fuente, 90), cierre: texto(p.cierre, 60),
      })),
    };
  if (esGuia && JSON.stringify(datos).length > MAX_DATOS_GUIA) throw new Error('la guía supera el tamaño máximo');
  const html = join(dir, 'index.html');
  let pagina = readFileSync(html, 'utf8')
    .replace('/*DATOS*/', `window.__DATOS = ${JSON.stringify(datos).replace(/</g, '\\u003c')};`)
    // Solo el escenario (el comentario de la plantilla también nombra estos atributos).
    .replace(/(<div id="stage"[^>]*?data-duration=")1(")/, `$1${n}$2`);
  if (!conFoto) pagina = pagina.replace(/<img id="fondo-img" class="fondo-img"[^>]*>\s*/, '');
  console.log(`[contenidos] pieza ${pieza.id}: ${n} placa(s), ${conFoto ? 'con' : 'sin'} foto`);
  writeFileSync(html, pagina);

  const fotos = join(dir, 'fotos');
  const tiempos = pieza.placas.map((_, i) => `${i}.5`);
  await correr(HF_BIN, ['snapshot', dir, '--at', tiempos.join(','), '--no-end', '--keep', '-o', fotos], { cwd: dir });

  for (let i = 0; i < n; i++) {
    const png = join(fotos, `at-${i}.5s.png`);
    if (!existsSync(png)) throw new Error(`no salió la placa ${i + 1}`);
    const jpg = join(dir, `placa-${i + 1}.jpg`);
    await correr('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-q:v', '2', jpg]);
    await subir(pieza.placas[i].subir_a, jpg, 'image/jpeg');
  }
  return { placas: n, segundos: Math.round((Date.now() - inicio) / 1000) };
}

// ---------------------------------------------------------------------------
// Video por escenas (tipo 'escenas'): voz de Daniela por escena, un fondo por escena (video o imagen),
// subtítulos ASS con la estética de los reels, título los primeros 4 s y cierre de 3 s. Solo ffmpeg: un video de
// 60 a 90 s en HyperFrames tardaría demasiado en esta VPS.
// ---------------------------------------------------------------------------

function tiempoAss(s) {
  const t = Math.max(0, s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const seg = (t % 60).toFixed(2).padStart(5, '0');
  return `${h}:${String(m).padStart(2, '0')}:${seg}`;
}

const escaparAss = (t) => String(t).replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim();

/** Parte el texto en pedazos de hasta 5 palabras repartidos en [inicio, fin], según el largo de cada palabra. */
function trozosTexto(texto, inicio, fin) {
  const palabras = escaparAss(texto).split(' ').filter(Boolean);
  if (!palabras.length || fin <= inicio) return [];
  const pesos = palabras.map((p) => p.length + 2);
  const total = pesos.reduce((a, b) => a + b, 0);
  const salida = [];
  let t = inicio;
  for (let i = 0; i < palabras.length; i += 5) {
    const grupo = palabras.slice(i, i + 5);
    const peso = pesos.slice(i, i + 5).reduce((a, b) => a + b, 0);
    const dur = ((fin - inicio) * peso) / total;
    salida.push({ inicio: t, fin: t + dur, texto: grupo.join(' ') });
    t += dur;
  }
  return salida;
}

/**
 * Subtítulos grandes, como los reels que se ven en todos lados: de 1 a 3 palabras (hasta 16 letras), cortando en la
 * puntuación, con el tiempo repartido por largo de palabra más una pausa después de cada signo.
 */
function trozosGrandes(texto, inicio, fin) {
  const palabras = escaparAss(texto).split(' ').filter(Boolean);
  if (!palabras.length || fin <= inicio) return [];
  const peso = (p) => p.length + 1 + (/[.?!]$/.test(p) ? 6 : /[,;:]$/.test(p) ? 3 : 0);
  const total = palabras.reduce((a, p) => a + peso(p), 0);
  const grupos = [];
  let actual = [];
  for (const p of palabras) {
    const largo = actual.join(' ').length;
    if (actual.length && (actual.length >= 3 || largo + 1 + p.length > 16)) { grupos.push(actual); actual = []; }
    actual.push(p);
    if (/[.?!,;:]$/.test(p)) { grupos.push(actual); actual = []; }
  }
  if (actual.length) grupos.push(actual);
  const salida = [];
  let t = inicio;
  for (const g of grupos) {
    const dur = ((fin - inicio) * g.reduce((a, p) => a + peso(p), 0)) / total;
    // Sin el punto final (se ve más limpio); las cifras, en el color de la marca.
    const texto = g.join(' ').replace(/[.]$/, '').replace(/(\d[\d.,]*\s*%?)/g, '{\\c&H00CCAC66&}$1{\\c&H00FFFFFF&}');
    salida.push({ inicio: t, fin: t + dur, texto });
    t += dur;
  }
  return salida;
}

/**
 * Gráficos de una escena (Escenario), como los explicativos profesionales: titular arriba en caja navy con la palabra
 * clave en celeste, cifra grande con su aclaración y la fuente abajo a la izquierda. Ya vienen validados de MR System
 * (cifras dichas por la voz, fuente de las normas encontradas).
 */
/**
 * El mensaje que cuenta la voz (06/12/2026, capítulo del alquiler: el WhatsApp de la inmobiliaria no se veía), como una
 * notificación del celular que baja desde arriba: quién escribe en verde y el texto en navy, en una tarjeta blanca.
 */
function eventosMensaje(m, inicio, fin, conTitular) {
  if (!m?.texto) return [];
  const t0 = Math.min(fin - 1, inicio + Math.max(0, Number(m.en) || 0));
  const t1 = Math.min(fin, t0 + 3.4);
  const y = conTitular ? 380 : 250;
  const de = escaparAss(String(m.de || 'Mensaje'));
  const texto = escaparAss(String(m.texto));
  return [
    `Dialogue: 6,${tiempoAss(t0)},${tiempoAss(t1)},Mensaje,,0,0,0,,{\\an8\\move(540,${y - 120},540,${y},0,220)\\fad(120,200)}{\\c&H0066D325&\\fs40}WhatsApp · ${de}\\N{\\c&H0029190A&\\fs52}${texto}`,
  ];
}

function eventosGrafico(g, inicio, fin) {
  if (!g || fin - inicio < 1) return [];
  const mensaje = eventosMensaje(g.mensaje, inicio, fin, !!g.titular);
  if (!g.titular && !g.cifra) return mensaje;
  if (g.visual === 'plata' && g.cifra) return [...eventosPlata(g, inicio, fin), ...mensaje];
  const ev = [...mensaje];
  const CELESTE = '&H00CCAC66&';
  const linea = (capa, desde, estilo, texto) => ev.push(`Dialogue: ${capa},${tiempoAss(desde)},${tiempoAss(fin)},${estilo},,0,0,0,,${texto}`);
  if (g.titular) {
    let t = escaparAss(g.titular);
    const d = g.destacar ? escaparAss(g.destacar) : '';
    const k = d ? t.toLowerCase().indexOf(d.toLowerCase()) : -1;
    if (k >= 0) t = `${t.slice(0, k)}{\\c${CELESTE}}${t.slice(k, k + d.length)}{\\c&H00FFFFFF&}${t.slice(k + d.length)}`;
    linea(3, inicio, 'Titular', `{\\fad(200,150)\\move(540,190,540,230,0,260)}${t}`);
  }
  if (g.cifra) {
    const desde = Math.min(fin - 0.6, inicio + 0.35);
    // Arriba, debajo del titular: en el medio tapaba la cara en los primeros planos.
    const y = g.titular ? 345 : 230;
    linea(3, desde, 'Cifra', `{\\pos(540,${y})\\fad(0,150)\\fscx60\\fscy60\\t(0,140,\\fscx110\\fscy110)\\t(140,240,\\fscx100\\fscy100)}${escaparAss(g.cifra)}`);
    if (g.detalle) linea(3, desde + 0.15, 'Detalle', `{\\pos(540,${y + 185})\\fad(200,150)}${escaparAss(g.detalle)}`);
  }
  if (g.fuente) linea(3, inicio + 0.3, 'Fuente', `{\\fad(250,150)}Fuente: ${escaparAss(g.fuente)}`);
  if (g.visual === 'contador' && g.cifra) ev.splice(0, ev.length, ...ev.filter((x) => !x.includes(',Cifra,')), ...contador(g, inicio, fin));
  if ((g.visual === 'billetes' || g.visual === 'calendarios') && g.cantidad) ev.push(...iconosCifra(g.visual, g.cantidad, inicio, fin));
  return ev;
}

/** Segundos desde el inicio de la escena hasta que el monto termina de subir (ahí suena la caja). */
const PLATA_LISTA = 1.75;

/**
 * Un monto del ejemplo, para que se vea la plata: el titular arriba, la cuenta en una o dos líneas que entran de a
 * una, el total ENORME en celeste que sube desde cero y cierra con un golpe, y billetes que caen por la pantalla.
 */
function eventosPlata(g, inicio, fin) {
  const ev = [];
  const CELESTE = '&H00CCAC66&';
  const hasta = tiempoAss(fin);
  if (g.titular) {
    let t = escaparAss(g.titular);
    const d = g.destacar ? escaparAss(g.destacar) : '';
    const k = d ? t.toLowerCase().indexOf(d.toLowerCase()) : -1;
    if (k >= 0) t = `${t.slice(0, k)}{\\c${CELESTE}}${t.slice(k, k + d.length)}{\\c&H00FFFFFF&}${t.slice(k + d.length)}`;
    ev.push(`Dialogue: 3,${tiempoAss(inicio)},${hasta},Titular,,0,0,0,,{\\fad(200,150)\\move(540,190,540,230,0,260)}${t}`);
  }
  let y = g.titular ? 345 : 240;
  (g.cuenta || []).slice(0, 2).forEach((linea, i) => {
    const desde = Math.min(fin - 0.6, inicio + 0.2 + i * 0.45);
    ev.push(`Dialogue: 3,${tiempoAss(desde)},${hasta},Cuenta,,0,0,0,,{\\pos(540,${y})\\fad(150,150)\\fscx85\\fscy85\\t(0,150,\\fscx100\\fscy100)}${escaparAss(linea)}`);
    y += 92;
  });
  // El total sube desde cero (14 pasos) y al llegar da un golpe de escala.
  const m = g.cifra.match(/\d[\d.]*/);
  const n = m ? Number(m[0].replace(/\./g, '')) : NaN;
  const desde = Math.min(fin - 0.8, inicio + 0.55 + (g.cuenta?.length || 0) * 0.3);
  const pasos = 14;
  const dur = Math.max(0.4, Math.min(1.2, inicio + PLATA_LISTA - desde));
  if (Number.isFinite(n) && n >= 2) {
    for (let k = 1; k <= pasos; k++) {
      const t0 = desde + ((k - 1) * dur) / pasos;
      const t1 = k === pasos ? fin : desde + (k * dur) / pasos;
      // Los pasos, redondeados (de a mil o de a cien mil): un $428.571 en el medio distrae.
      const r = n >= 1_000_000 ? 100_000 : n >= 10_000 ? 1000 : 1;
      const v = k === pasos ? n : Math.round((n * k) / pasos / r) * r;
      const texto = g.cifra.replace(m[0], v.toLocaleString('es-AR'));
      const golpe = k === pasos ? '\\fscx125\\fscy125\\t(0,180,\\fscx100\\fscy100)' : '';
      ev.push(`Dialogue: 4,${tiempoAss(t0)},${tiempoAss(t1)},Plata,,0,0,0,,{\\pos(540,${y + 10})${golpe}}${escaparAss(texto)}`);
    }
  } else {
    ev.push(`Dialogue: 4,${tiempoAss(desde)},${hasta},Plata,,0,0,0,,{\\pos(540,${y + 10})\\fad(0,150)}${escaparAss(g.cifra)}`);
  }
  if (g.detalle) ev.push(`Dialogue: 3,${tiempoAss(desde + 0.2)},${hasta},Detalle,,0,0,0,,{\\pos(540,${y + 250})\\fad(200,150)}${escaparAss(g.detalle)}`);
  // Billetes que caen girando, repartidos a lo ancho (siempre los mismos lugares: sin azar, el render se repite igual).
  const caida = Math.min(1.8, fin - desde);
  for (let k = 0; k < 16; k++) {
    const x = 70 + ((k * 397) % 940);
    const t0 = desde + (k % 8) * 0.09;
    const giro = ((k * 53) % 70) - 35;
    const vuelta = giro + (k % 2 ? 160 : -160);
    const mov = `\\move(${x},${-120 - (k % 3) * 60},${x + ((k * 31) % 120) - 60},2050,0,${Math.round(caida * 1000)})`;
    ev.push(`Dialogue: 2,${tiempoAss(t0)},${tiempoAss(t0 + caida)},Icono,,0,0,0,,{\\an5${mov}\\frz${giro}\\t(\\frz${vuelta})\\1c&H4F9A2E&\\3c&H1E3A12&\\bord4\\p1}m 0 0 l 130 0 130 66 0 66{\\p0}`);
    ev.push(`Dialogue: 2,${tiempoAss(t0)},${tiempoAss(t0 + caida)},IconoTexto,,0,0,0,,{\\an5${mov}\\frz${giro}\\t(\\frz${vuelta})}$`);
  }
  return ev;
}

/** La cifra sube desde 0 hasta su número en un segundo (el resto del texto queda igual: «30 días»). */
function contador(g, inicio, fin) {
  const m = g.cifra.match(/\d[\d.]*/);
  const n = m ? Number(m[0].replace(/\./g, '')) : NaN;
  const y = g.titular ? 345 : 230;
  const desde = Math.min(fin - 0.6, inicio + 0.35);
  if (!Number.isFinite(n) || n < 2) return [`Dialogue: 3,${tiempoAss(desde)},${tiempoAss(fin)},Cifra,,0,0,0,,{\\pos(540,${y})}${escaparAss(g.cifra)}`];
  const ev = [];
  const pasos = 14;
  const conPuntos = (v) => (m[0].includes('.') ? v.toLocaleString('es-AR') : String(v));
  for (let k = 1; k <= pasos; k++) {
    const t0 = desde + (k - 1) * 0.07;
    const t1 = k === pasos ? fin : desde + k * 0.07;
    const v = Math.round((n * k) / pasos);
    const texto = g.cifra.replace(m[0], conPuntos(v));
    const pop = k === pasos ? '\\fscx118\\fscy118\\t(0,160,\\fscx100\\fscy100)' : '';
    ev.push(`Dialogue: 3,${tiempoAss(t0)},${tiempoAss(t1)},Cifra,,0,0,0,,{\\pos(540,${y})${pop}}${escaparAss(texto)}`);
  }
  return ev;
}

/**
 * La cifra se ve: billetes o calendarios que aparecen de a uno a la altura del pecho (uno por cada año, mes o sueldo
 * que dice la voz), hasta 12 en dos filas. Dibujos vectoriales de ASS, sin imágenes.
 */
function iconosCifra(visual, cantidad, inicio, fin) {
  const n = Math.max(1, Math.min(12, Math.round(cantidad)));
  const porFila = n <= 6 ? n : Math.ceil(n / 2);
  const filas = Math.ceil(n / porFila);
  const paso = 150;
  const ev = [];
  const desde = Math.min(fin - 0.8, inicio + 0.6);
  const intervalo = Math.min(0.28, Math.max(0.12, (fin - desde - 0.8) / n));
  for (let k = 0; k < n; k++) {
    const fila = Math.floor(k / porFila);
    const col = k % porFila;
    const enFila = fila === filas - 1 ? n - fila * porFila : porFila;
    const x = 540 - ((enFila - 1) * paso) / 2 + col * paso;
    const y = 1030 - (filas - 1) * 60 + fila * 125;
    const t = desde + k * intervalo;
    const pop = `\\fscx40\\fscy40\\t(0,120,\\fscx112\\fscy112)\\t(120,200,\\fscx100\\fscy100)\\fad(60,150)`;
    if (visual === 'billetes') {
      // Billete verde con borde oscuro y el signo $ en el medio.
      ev.push(`Dialogue: 4,${tiempoAss(t)},${tiempoAss(fin)},Icono,,0,0,0,,{\\an5\\pos(${x},${y})${pop}\\1c&H4F9A2E&\\3c&H1E3A12&\\bord5\\p1}m 0 0 l 120 0 120 64 0 64{\\p0}`);
      ev.push(`Dialogue: 5,${tiempoAss(t)},${tiempoAss(fin)},IconoTexto,,0,0,0,,{\\an5\\pos(${x},${y})${pop}}$`);
    } else {
      // Hoja de calendario: blanca con la franja de arriba en rojo y el número de orden.
      ev.push(`Dialogue: 4,${tiempoAss(t)},${tiempoAss(fin)},Icono,,0,0,0,,{\\an5\\pos(${x},${y})${pop}\\1c&HFFFFFF&\\3c&H0029190A&\\bord5\\p1}m 0 0 l 100 0 100 100 0 100{\\p0}`);
      ev.push(`Dialogue: 5,${tiempoAss(t)},${tiempoAss(fin)},Icono,,0,0,0,,{\\an5\\pos(${x},${y - 38})${pop}\\1c&H2B2BD8&\\bord0\\p1}m 0 0 l 100 0 100 26 0 26{\\p0}`);
      ev.push(`Dialogue: 6,${tiempoAss(t)},${tiempoAss(fin)},IconoNumero,,0,0,0,,{\\an5\\pos(${x},${y + 12})${pop}}${k + 1}`);
    }
  }
  return ev;
}

/** Globo de diálogo (lo que dice un personaje en el momento fuerte): caja blanca con letra navy y su colita. */
function eventosGlobos(globos, inicio, fin) {
  const ev = [];
  for (const gl of (globos || []).slice(0, 1)) {
    const t0 = Math.min(fin - 0.8, inicio + Math.max(0, Number(gl.en) || 0) + 0.15);
    const t1 = Math.min(fin, t0 + 2.4);
    const pop = '\\fscx50\\fscy50\\t(0,110,\\fscx108\\fscy108)\\t(110,190,\\fscx100\\fscy100)\\fad(0,150)';
    ev.push(`Dialogue: 5,${tiempoAss(t0)},${tiempoAss(t1)},Globo,,0,0,0,,{\\an2\\pos(540,760)${pop}}${escaparAss(gl.texto)}`);
    ev.push(`Dialogue: 4,${tiempoAss(t0)},${tiempoAss(t1)},Icono,,0,0,0,,{\\an7\\pos(520,778)\\1c&HFFFFFF&\\bord0\\fad(0,150)\\p1}m 0 0 l 46 0 8 54{\\p0}`);
  }
  return ev;
}

/** Etiquetas de la escena como carteles en pantalla (caja blanca, letra navy), cuando la voz las dice. */
function eventosEtiquetas(etiquetas, grafico, inicio, fin) {
  const ev = [];
  // A la altura del pecho, encima de los subtítulos: arriba tapaban la cara en los primeros planos. Con una cifra en
  // pantalla, una sola (no se amontona texto).
  // Con billetes o calendarios en pantalla, ninguna: ocupan ese lugar.
  const max = grafico?.cantidad || grafico?.visual === 'plata' ? 0 : grafico?.cifra ? 1 : 2;
  let y = 1070;
  for (const et of (etiquetas || []).slice(0, max)) {
    const desde = Math.min(fin - 0.8, inicio + Math.max(0, Number(et.en) || 0));
    ev.push(`Dialogue: 3,${tiempoAss(desde)},${tiempoAss(fin)},Pildora,,0,0,0,,{\\pos(540,${y})\\fad(150,120)\\fscx80\\fscy80\\t(0,120,\\fscx100\\fscy100)}${escaparAss(et.texto).toUpperCase()}`);
    y -= 110;
  }
  return ev;
}

function assEscenas({ titulo, subtitulos, duracion, cierre, grandes = false, graficos = [] }) {
  const eventos = [];
  for (const x of graficos) eventos.push(...eventosGrafico(x.grafico, x.inicio, x.fin), ...eventosEtiquetas(x.etiquetas, x.grafico, x.inicio, x.fin), ...eventosGlobos(x.globos, x.inicio, x.fin));
  if (titulo) eventos.push(`Dialogue: 1,${tiempoAss(0)},${tiempoAss(Math.min(4, duracion))},Titulo,,0,0,0,,${escaparAss(titulo)}`);
  // Grandes: aparecen con un saltito (escala de 70 a 105 y vuelve a 100).
  const efecto = grandes ? '{\\fscx70\\fscy70\\t(0,90,\\fscx105\\fscy105)\\t(90,160,\\fscx100\\fscy100)}' : '';
  for (const s of subtitulos) eventos.push(`Dialogue: 0,${tiempoAss(s.inicio)},${tiempoAss(s.fin)},${grandes ? 'Grande' : 'Sub'},,0,0,0,,${efecto}${s.texto}`);
  if (cierre) eventos.push(`Dialogue: 2,${tiempoAss(Math.max(0, duracion - 3))},${tiempoAss(duracion)},Cierre,,0,0,0,,${cierre}`);
  return [
    '[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1080', 'PlayResY: 1920', 'WrapStyle: 0', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    // Igual que los reels: blanco con borde navy (#0a1929 → &H0029190A); el título y el cierre, en caja navy.
    'Style: Sub,Montserrat ExtraBold,80,&H00FFFFFF,&H00FFFFFF,&H0029190A,&H64000000,-1,0,0,0,100,100,0,0,1,8,0,2,80,80,520,1',
    'Style: Grande,Montserrat ExtraBold,118,&H00FFFFFF,&H00FFFFFF,&H0029190A,&H96000000,-1,0,0,0,100,100,0,0,1,11,4,2,70,70,600,1',
    'Style: Titulo,Montserrat ExtraBold,66,&H00FFFFFF,&H00FFFFFF,&H0029190A,&H0029190A,-1,0,0,0,100,100,0,0,3,22,0,8,80,80,230,1',
    'Style: Cierre,Montserrat ExtraBold,76,&H00FFFFFF,&H00FFFFFF,&H0029190A,&H0029190A,-1,0,0,0,100,100,0,0,3,34,0,5,80,80,0,1',
    // Gráficos del Escenario: titular en caja navy, cifra celeste enorme con borde navy, aclaración y fuente chica.
    'Style: Titular,Montserrat ExtraBold,70,&H00FFFFFF,&H00FFFFFF,&H0029190A,&H0029190A,-1,0,0,0,100,100,0,0,3,26,0,8,90,90,0,1',
    // Montos del ejemplo (visual plata): la cuenta en blanco y el total enorme en celeste.
    'Style: Cuenta,Montserrat ExtraBold,72,&H00FFFFFF,&H00FFFFFF,&H0029190A,&H96000000,-1,0,0,0,100,100,0,0,1,9,4,8,60,60,0,1',
    'Style: Plata,Montserrat ExtraBold,215,&H00CCAC66,&H00CCAC66,&H0029190A,&H96000000,-1,0,0,0,100,100,-3,0,1,14,8,8,30,30,0,1',
    'Style: Cifra,Montserrat ExtraBold,170,&H00CCAC66,&H00CCAC66,&H0029190A,&H96000000,-1,0,0,0,100,100,-2,0,1,12,6,8,60,60,0,1',
    'Style: Detalle,Montserrat ExtraBold,66,&H00FFFFFF,&H00FFFFFF,&H0029190A,&H96000000,-1,0,0,0,100,100,0,0,1,7,3,8,80,80,0,1',
    'Style: Pildora,Montserrat ExtraBold,52,&H0029190A,&H0029190A,&H00FFFFFF,&H00FFFFFF,-1,0,0,0,100,100,1,0,3,20,0,8,80,80,0,1',
    'Style: Icono,Montserrat ExtraBold,40,&H00FFFFFF,&H00FFFFFF,&H0029190A,&H00000000,-1,0,0,0,100,100,0,0,1,5,0,5,0,0,0,1',
    'Style: IconoTexto,Montserrat ExtraBold,54,&H00FFFFFF,&H00FFFFFF,&H001E3A12,&H00000000,-1,0,0,0,100,100,0,0,1,3,0,5,0,0,0,1',
    'Style: IconoNumero,Montserrat ExtraBold,46,&H0029190A,&H0029190A,&H00FFFFFF,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1',
    // La notificación de un mensaje (WhatsApp): tarjeta blanca, ancho fijo, texto navy.
    'Style: Mensaje,Montserrat ExtraBold,52,&H0029190A,&H0029190A,&H00FFFFFF,&H50000000,-1,0,0,0,100,100,0,0,3,30,0,8,110,110,0,1',
    'Style: Globo,Montserrat ExtraBold,62,&H0029190A,&H0029190A,&H00FFFFFF,&H00FFFFFF,-1,0,0,0,100,100,0,0,3,24,0,2,80,80,0,1',
    'Style: Fuente,Montserrat ExtraBold,32,&H00FFFFFF,&H00FFFFFF,&H00000000,&H8C000000,-1,0,0,0,100,100,0,0,3,12,0,1,60,60,140,1',
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text', ...eventos, '',
  ].join('\n');
}

// -g 30: un cuadro clave por segundo (HyperFrames busca cuadros rápido cuando el fondo va en una plantilla).
const X264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-r', '30', '-g', '30', '-threads', '2'];

/** El fondo de una escena, como video mudo de `dur` segundos en 1080×1920. Si falla, fondo navy. */
async function fondoEscena(visual, dir, i, dur, salida) {
  const navy = () => correr('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${NAVY}:s=1080x1920:r=30`, '-t', dur.toFixed(2), ...X264, salida,
  ]);
  if (!visual?.url && !visual?.ruta) return navy();
  // ruta: un clip hecho acá mismo (las tomas de Blender del Escenario); nunca viene de afuera (validar).
  const original = visual.ruta || join(dir, `fondo-${i}-original`);
  try {
    if (!visual.ruta) await descargar(visual.url, original);
    if (visual.tipo === 'video' && visual.sostener) {
      // Clip animado con IA: se ve una vez y, si la voz de la escena dura más, queda el último cuadro.
      await correr('ffmpeg', [
        '-y', '-hide_banner', '-loglevel', 'error', '-i', original, '-t', dur.toFixed(2),
        '-vf', `scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,setsar=1,fps=30,tpad=stop_mode=clone:stop_duration=${dur.toFixed(2)}`,
        '-an', ...X264, salida,
      ]);
    } else if (visual.tipo === 'video') {
      // En bucle si es más corto; un poco más oscuro para que se lean los subtítulos.
      await correr('ffmpeg', [
        '-y', '-hide_banner', '-loglevel', 'error', '-stream_loop', '-1', '-i', original, '-t', dur.toFixed(2),
        '-vf', 'scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,setsar=1,fps=30,eq=brightness=-0.06',
        '-an', ...X264, salida,
      ]);
    } else {
      // Imagen: centrada sobre la misma imagen desenfocada (sirve para cuadradas y verticales) y un acercamiento
      // lento, alternando el sentido entre escenas.
      const comp = join(dir, `fondo-${i}.png`);
      await correr('ffmpeg', [
        '-y', '-hide_banner', '-loglevel', 'error', '-i', original, '-filter_complex',
        '[0]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,gblur=sigma=40,eq=brightness=-0.12[bg];' +
        '[0]scale=1080:1920:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2',
        '-frames:v', '1', comp,
      ]);
      const cuadros = Math.max(1, Math.round(dur * 30));
      const z = i % 2 === 0 ? `min(1+0.10*on/${cuadros},1.10)` : `max(1.10-0.10*on/${cuadros},1)`;
      await correr('ffmpeg', [
        '-y', '-hide_banner', '-loglevel', 'error', '-loop', '1', '-framerate', '30', '-i', comp, '-t', dur.toFixed(2),
        '-vf', `scale=1620:2880,zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x1920:fps=30,setsar=1`,
        ...X264, salida,
      ]);
    }
  } catch (e) {
    console.warn(`[contenidos] escena ${i}: sin fondo (${String(e.message || e).slice(0, 160)})`);
    await navy();
  } finally {
    if (!visual.ruta) rmSync(original, { force: true });
  }
}

/** El cierre del logo con los mismos parámetros que las escenas (para concatenar sin recodificar todo). */
async function cierreLogoListo() {
  if (!existsSync(CIERRE_LOGO)) return null;
  const listo = join(DIR, 'cierre-logo-x264.mp4');
  if (!existsSync(listo) || statSync(listo).mtimeMs < statSync(CIERRE_LOGO).mtimeMs) {
    await correr('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error', '-i', CIERRE_LOGO,
      '-vf', 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30', '-an', ...X264, listo,
    ]);
  }
  return { ruta: listo, duracion: await duracionDe(listo) };
}

async function hacerEscenas(pieza, dirTrabajo) {
  const inicio = Date.now();
  const dir = join(dirTrabajo, pieza.id);
  mkdirSync(dir, { recursive: true });
  const segmentos = [];
  const voces = [];
  const subtitulos = [];
  const graficos = [];
  const efectos = [];
  let t = 0;
  for (const [i, e] of pieza.escenas.entries()) {
    // Escenario: la voz ya está hecha (con ella se midió cada toma de Blender).
    const voz = e.voz_lista?.ruta || join(dir, `voz-${i}.wav`);
    const segVoz = e.voz_lista ? e.voz_lista.seg : await locucion(e.texto, dir, voz, pieza);
    const dur = Math.max(2.5, segVoz + 0.35); // un respiro entre escenas
    const conPausa = join(dir, `voz-${i}-p.wav`);
    await correr('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', voz, '-af', 'apad', '-t', dur.toFixed(2), '-ar', '44100', '-ac', '1', conPausa]);
    voces.push(conPausa);
    const seg = join(dir, `seg-${i}.mp4`);
    await fondoEscena(e.visual, dir, i, dur, seg);
    segmentos.push(seg);
    // 'no': el fondo ya trae sus propios subtítulos (stickman).
    if (pieza.subtitulos !== 'no') subtitulos.push(...(pieza.subtitulos === 'grandes' ? trozosGrandes(e.texto, t, t + segVoz) : trozosTexto(e.texto, t, t + segVoz)));
    if (e.grafico || e.etiquetas?.length || e.globos?.length) graficos.push({ grafico: e.grafico, etiquetas: e.etiquetas, globos: e.globos, inicio: t, fin: t + dur });
    // Sonido de edición: un soplido en cada corte de cámara y un «pop» cuando entra un gráfico o un globo.
    if (i > 0 && e.cortes) efectos.push({ tipo: 'whoosh', t: t - 0.15 });
    for (const c of e.cortes || []) if (c > 0.5 && c < dur - 0.5) efectos.push({ tipo: 'whoosh', t: t + c - 0.15 });
    if (e.grafico?.titular) efectos.push({ tipo: 'pop', t: t + 0.05 });
    if (e.grafico?.visual === 'plata' && e.grafico?.cifra) efectos.push({ tipo: 'caja', t: t + PLATA_LISTA - 0.08 });
    else if (e.grafico?.cifra) efectos.push({ tipo: 'pop', t: t + 0.35 });
    for (const gl of e.globos || []) efectos.push({ tipo: 'pop', t: t + (Number(gl.en) || 0) + 0.15 });
    t += dur;
  }
  // Cierre: el logo animado; si no está, texto sobre el fondo de la marca.
  const logo = await cierreLogoListo().catch((e) => { console.warn(`[contenidos] cierre con logo: ${e.message}`); return null; });
  let durCierre = 3;
  if (logo) {
    segmentos.push(logo.ruta);
    durCierre = logo.duracion;
  } else {
    const cierre = join(dir, 'seg-cierre.mp4');
    await fondoEscena(null, dir, 'cierre', durCierre, cierre);
    segmentos.push(cierre);
  }
  const total = t + durCierre;

  const listaV = join(dir, 'video.txt');
  writeFileSync(listaV, segmentos.map((x) => `file '${x}'`).join('\n'));
  const listaA = join(dir, 'voz.txt');
  writeFileSync(listaA, voces.map((x) => `file '${x}'`).join('\n'));
  const mudo = join(dir, 'mudo.mp4');
  const vozTotal = join(dir, 'voz-total.wav');
  await correr('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listaV, '-c', 'copy', mudo]);
  await correr('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listaA, '-c', 'copy', vozTotal]);
  await sumarEfectos(vozTotal, efectos, dir).catch((e) => console.warn(`[contenidos] efectos de sonido: ${e.message}`));

  const ass = join(dir, 'subtitulos.ass');
  writeFileSync(ass, assEscenas({
    // Si la primera escena trae su titular, ese es el título (no se pisan).
    titulo: pieza.escenas[0]?.grafico?.titular || pieza.subtitulos === 'no' ? null : pieza.titulo, subtitulos, duracion: total,
    grandes: pieza.subtitulos === 'grandes', graficos,
    cierre: logo ? null : (pieza.cierre ? escaparAss(pieza.cierre) : CIERRE_ESCENAS),
  }));
  const salida = join(dir, 'salida.mp4');
  await correr('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error', '-i', mudo, '-i', vozTotal,
    '-filter_complex', `[0:v]ass=${ass}:fontsdir=${FUENTES}[v];[1:a]apad[a]`,
    '-map', '[v]', '-map', '[a]', '-t', total.toFixed(2),
    ...X264, '-profile:v', 'high', '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-movflags', '+faststart',
    salida,
  ]);

  const conMusica = await mezclarMusica(salida, pieza.musica, dir);
  await subir(pieza.subir_video_a, salida, 'video/mp4');
  if (pieza.subir_portada_a) {
    // Del video sin subtítulos (mudo), en la mitad de la primera escena: el 3D o el dibujo, limpio, bajo el título.
    const seg = Math.max(0.8, Math.min(4, (pieza.escenas?.[0]?.duracion ?? 3) / 2));
    // Si la portada con imagen falla, la tipográfica (no depende del cuadro); nunca el cuadro suelto sin título.
    // portada_de: un clip limpio aparte (stickman: el cuadro de la escena trae su subtítulo dibujado).
    const portada = await hacerPortada(pieza.portada_de || mudo, dir, pieza.portada_de ? 1.2 : seg, pieza.titulo, { estilo: 'imagen', serie: pieza.serie, capitulo: pieza.capitulo })
      .catch(async () => hacerPortada(salida, dir, 1.2, pieza.titulo, { estilo: 'tipografica' }));
    await subir(pieza.subir_portada_a, portada, 'image/jpeg');
  }
  return { duracion: Number(total.toFixed(1)), segundos: Math.round((Date.now() - inicio) / 1000), escenas: pieza.escenas.length, musica: conMusica };
}

// ---------------------------------------------------------------------------
// Escena 3D de guía (Blender)
// ---------------------------------------------------------------------------

/** Solo las claves conocidas del gráfico, como texto corto. */
function graficoSeguro(g) {
  if (!g || typeof g !== 'object') return null;
  const x = {};
  for (const [k, max] of [['titular', 42], ['destacar', 24], ['cifra', 16], ['detalle', 34], ['fuente', 60]]) {
    if (typeof g[k] === 'string' && g[k].trim()) x[k] = g[k].trim().slice(0, max);
  }
  if (x.cifra && ['billetes', 'calendarios', 'contador', 'plata'].includes(g.visual)) {
    x.visual = g.visual;
    const n = Math.round(Number(g.cantidad));
    if (g.visual !== 'contador' && g.visual !== 'plata') { if (n >= 1 && n <= 12) x.cantidad = n; else delete x.visual; }
  }
  if (x.visual === 'plata' && Array.isArray(g.cuenta)) {
    const cuenta = g.cuenta.filter((c) => typeof c === 'string' && c.trim()).slice(0, 2).map((c) => c.trim().slice(0, 28));
    if (cuenta.length) x.cuenta = cuenta;
  }
  // La notificación de WhatsApp (06/12/2026): quién escribe, qué dice y en qué segundo de la escena.
  const m = g.mensaje;
  if (m && typeof m === 'object' && typeof m.texto === 'string' && m.texto.trim()) {
    x.mensaje = { de: String(m.de || 'Mensaje').trim().slice(0, 24), texto: m.texto.trim().slice(0, 70), en: Math.max(0, Number(m.en) || 0) };
  }
  return x.titular || x.cifra || x.mensaje ? x : null;
}

async function hacerEscenario(pieza, dirTrabajo) {
  const inicio = Date.now();
  const dir = join(dirTrabajo, pieza.id);
  mkdirSync(dir, { recursive: true });
  // 1. La voz de cada escena: cada toma dura lo que se dice en ella (más un respiro, como en hacerEscenas).
  const voces = [];
  for (const [i, e] of pieza.escenas.entries()) {
    const ruta = join(dir, `voz-${i}.wav`);
    voces.push({ ruta, seg: await locucion(e.texto, dir, ruta, pieza) });
  }
  // 2. Blender: una toma por escena. Con varios lugares (mundo.partes: la empresa, el estudio…), cada lugar es un mundo
  //    aparte con sus tomas, en orden (lo que manda MR System ya viene validado; construir.py solo lee claves conocidas).
  const partes = Array.isArray(pieza.mundo.partes) && pieza.mundo.partes.length > 1 ? pieza.mundo.partes : [pieza.mundo];
  let desde = 0;
  const mundos = partes.map((p) => {
    const m = { ...p, tomas: p.tomas.map((t, j) => ({ ...t, segundos: Math.max(2.5, (voces[desde + j]?.seg ?? 3) + 0.35) })) };
    delete m.partes;
    desde += p.tomas.length;
    return m;
  });
  if (desde !== pieza.escenas.length) throw new Error(`los lugares tienen ${desde} tomas y hay ${pieza.escenas.length} escenas`);
  const specs = mundos.map((m, k) => {
    const ruta = join(dir, `mundo-${k + 1}.json`);
    writeFileSync(ruta, JSON.stringify(m));
    return ruta;
  });
  try { writeFileSync(join(DIR, 'ultimo-mundo.json'), JSON.stringify(mundos.length > 1 ? { partes: mundos } : mundos[0])); } catch { /* solo para revisar */ }
  const t3d = Date.now();
  const clips = [];
  let motor = 'workbench';
  if (USAR_MODAL) {
    // 2a. Modal: cada toma en paralelo en una placa de video; vuelven los clips toma-N.mp4 ya armados.
    try {
      const script = readFileSync(CONSTRUIR_3D);
      const variables = {
        MOTOR_3D: 'EEVEE', REUSO_VERSION: process.env.REUSO_VERSION || '1',
        ...Object.fromEntries(String(process.env.VARIABLES_3D || '').split(',').filter((kv) => kv.includes('=')).map((kv) => kv.split(/=(.*)/s).slice(0, 2))),
      };
      const porParte = await Promise.all(specs.map(async (spec, k) => {
        const clipsModal = join(dir, `modal-${k + 1}`);
        const n = mundos[k].tomas.length;
        // El mismo lugar con las mismas tomas ya se renderizó: no se paga la placa de nuevo.
        const clave = claveTomas({ mundo: mundos[k], script, variables });
        if (REUSO.traerTomas(clave, n, clipsModal)) {
          pieza._tomas_reusadas = (pieza._tomas_reusadas || 0) + n;
          console.log(`[contenidos] escenario ${pieza.id}: lugar ${k + 1} reutilizado (${n} tomas)`);
          return mundos[k].tomas.map((_, j) => join(clipsModal, `toma-${j + 1}.mp4`));
        }
        const salida = await correr(PYTHON_MODAL, [RENDER_MODAL, CONSTRUIR_3D, spec, clipsModal], {
          env: { ...process.env, HOME: dir }, timeout: 40 * 60_000,
        });
        // Para el costo: segundos de placa de cada toma (MODAL_LISTO {"tomas": {k: {segundos}}}).
        const listo = String(salida || '').split('\n').find((l) => l.startsWith('MODAL_LISTO '));
        if (listo) {
          try {
            const r = JSON.parse(listo.slice(12));
            const seg = Object.values(r.tomas || {}).reduce((t, x) => t + (Number(x.segundos) || 0), 0);
            pieza._gpu = { proveedor: 'modal', tomas: (pieza._gpu?.tomas || 0) + Object.keys(r.tomas || {}).length, segundos: (pieza._gpu?.segundos || 0) + seg };
          } catch { /* sin dato de costo */ }
        }
        REUSO.guardarTomas(clave, n, clipsModal);
        return mundos[k].tomas.map((_, j) => join(clipsModal, `toma-${j + 1}.mp4`));
      }));
      clips.push(...porParte.flat());
      if (!clips.every((c) => existsSync(c))) throw new Error('Modal no devolvió todas las tomas');
      motor = 'eevee';
    } catch (e) {
      console.warn(`[contenidos] Modal falló, sigo con Workbench en la VPS: ${String(e.message || e).slice(0, 300)}`);
      clips.length = 0;
    }
  }
  // 3. Workbench en la VPS: cada lugar a cuadros y cada toma a un clip (24 cuadros por segundo; el armado lo pasa a 30).
  for (let k = 0; k < specs.length && motor === 'workbench'; k++) {
    const cuadros = join(dir, `cuadros-${k + 1}`);
    await correr(BLENDER, ['-b', '--factory-startup', '-noaudio', '-t', '2', '-P', CONSTRUIR_3D, '--', specs[k], cuadros], {
      env: { ...process.env, HOME: dir }, timeout: 45 * 60_000,
    });
    for (let j = 1; j <= mundos[k].tomas.length; j++) {
      const carpeta = join(cuadros, `toma-${j}`);
      if (!existsSync(carpeta)) throw new Error(`Blender no sacó la toma ${j} del lugar ${k + 1}`);
      const clip = join(dir, `toma-${k + 1}-${j}.mp4`);
      await correr('ffmpeg', [
        '-y', '-hide_banner', '-loglevel', 'error', '-framerate', '24', '-pattern_type', 'glob', '-i', join(carpeta, '*.png'),
        ...X264, clip,
      ]);
      rmSync(carpeta, { recursive: true, force: true });
      clips.push(clip);
    }
  }
  const segundos3d = Math.round((Date.now() - t3d) / 1000);
  const tomasTodas = mundos.flatMap((m) => m.tomas);
  // Quality Gate 2 (docs/contenidos/protocolos-escenario.md, P06): construir.py deja en el log de cada toma lo que
  // midió (cámara tapada o adentro de algo, objetos flotantes). Va con la pieza para el expediente.
  const control3d = motor === 'eevee' ? specs.map((_, k) => {
    try {
      const log = readFileSync(join(dir, `modal-${k + 1}`, 'toma-1.log'), 'utf8');
      const linea = log.split('\n').find((l) => l.startsWith('CONTROL_3D '));
      return linea ? JSON.parse(linea.slice(11)) : null;
    } catch { return null; }
  }) : null;
  const fallas3d = (control3d || []).flatMap((c, k) => c ? [
    ...c.camara.filter((x) => x.inicio !== 'ok' && !String(x.inicio).startsWith('girada')).map((x) => `lugar ${k + 1}, toma ${x.toma}: cámara ${x.inicio}`),
    ...c.flotantes.map((x) => `lugar ${k + 1}: ${x.id} flota ${x.hueco_m} m`),
  ] : []);
  if (fallas3d.length) console.warn(`[contenidos] control del Escenario: ${fallas3d.join('; ')}`);
  // 3b. Cuadros para el banco (06/12/2026, Marco: «las creaciones van quedando como banco»): un cuadro limpio (sin
  //     subtítulos ni gráficos) del medio de algunas tomas, repartidas en el video, para los fondos de las historias y
  //     las placas. Si algo falla, el video sigue igual.
  const cuadros = [];
  const pedidos = Array.isArray(pieza.cuadros_banco) ? pieza.cuadros_banco.slice(0, 4) : [];
  for (const [k, c] of pedidos.entries()) {
    try {
      if (!/^https:\/\//.test(c.subir_a || '') || !/^https:\/\//.test(c.subir_mini_a || '')) continue;
      const i = Math.min(clips.length - 1, Math.floor(((k + 0.5) * clips.length) / pedidos.length));
      const seg = Math.max(0.1, (await duracionDe(clips[i])) / 2);
      const jpg = join(dir, `banco-${k}.jpg`);
      const mini = join(dir, `banco-${k}-mini.jpg`);
      await correr('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-ss', String(seg), '-i', clips[i], '-frames:v', '1',
        '-vf', 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920', '-q:v', '2', jpg]);
      await correr('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', jpg, '-vf', 'scale=640:-2', '-q:v', '3', mini]);
      await subir(c.subir_a, jpg, 'image/jpeg');
      await subir(c.subir_mini_a, mini, 'image/jpeg');
      cuadros.push({ ruta: c.ruta, miniatura: c.miniatura, toma: i + 1 });
    } catch (e) {
      console.warn(`[contenidos] cuadro para el banco ${k + 1}: ${String(e.message || e).slice(0, 200)}`);
    }
  }
  // 4. Armado de siempre, con las voces ya hechas y los clips de Blender como fondo.
  const hecho = await hacerEscenas({
    ...pieza,
    tipo: 'escenas',
    subtitulos: pieza.subtitulos || 'grandes',
    escenas: pieza.escenas.map((e, i) => ({
      texto: e.texto, voz_lista: voces[i], visual: { tipo: 'video', ruta: clips[i], sostener: true }, grafico: graficoSeguro(e.grafico),
      etiquetas: (Array.isArray(e.etiquetas) ? e.etiquetas : []).filter((x) => typeof x?.texto === 'string' && x.texto.trim())
        .slice(0, 2).map((x) => ({ texto: x.texto.trim().slice(0, 26), en: Math.max(0, Math.min(30, Number(x.en) || 0)) })),
      cortes: (tomasTodas[i]?.camara?.cortes || []).map((c) => Number(c.en)).filter((x) => Number.isFinite(x)),
      globos: (Array.isArray(e.globos) ? e.globos : []).filter((x) => typeof x?.texto === 'string' && x.texto.trim())
        .slice(0, 1).map((x) => ({ texto: x.texto.trim().slice(0, 30), en: Math.max(0, Math.min(30, Number(x.en) || 0)) })),
    })),
  }, dirTrabajo);
  return {
    ...hecho, segundos: Math.round((Date.now() - inicio) / 1000), segundos_3d: segundos3d, motor_3d: motor, control_3d: control3d,
    fallas_3d: fallas3d, cuadros, reusado: { tomas: pieza._tomas_reusadas || 0, voces: pieza._voz?.reusadas || 0 },
  };
}

// ---------------------------------------------------------------------------
// Archivo (tipo 'archivo', 08/12/2026): collage de época. MR System manda una toma por escena con los recortes ya
// dibujados con IA (links firmados del bucket); acá se lee la voz de cada escena, se arma el tablero en HTML con GSAP
// (archivo/motor.mjs), Chrome lo graba cuadro por cuadro (archivo/render.mjs), se corta en un clip por escena y el resto
// (voz, música, cierre del logo, portada, subida) es el armado de siempre con subtitulos: 'no' (las tiras de papel son
// los subtítulos).
// ---------------------------------------------------------------------------

async function hacerArchivo(pieza, dirTrabajo) {
  const inicio = Date.now();
  const dir = join(dirTrabajo, pieza.id);
  mkdirSync(dir, { recursive: true });
  const render = join(ARCHIVO, 'render.mjs');
  if (!existsSync(render)) throw new Error('falta el motor del universo Archivo en la VPS');
  const { armarHtml } = await import(pathToFileURL(join(ARCHIVO, 'motor.mjs')).href);
  const tablero = join(dir, 'tablero');
  mkdirSync(tablero, { recursive: true });
  cpSync(join(ARCHIVO, 'fuentes'), join(tablero, 'fuentes'), { recursive: true });
  cpSync(join(ARCHIVO, 'gsap.min.js'), join(tablero, 'gsap.min.js'));
  const { tomas } = pieza.archivo;
  // 1. Voces (una por escena) y recortes.
  const voces = [];
  for (const [i, e] of pieza.escenas.entries()) {
    const ruta = join(dir, `voz-${i}.wav`);
    voces.push({ ruta, seg: await locucion(e.texto, dir, ruta, pieza) });
  }
  let t = 0;
  const escenas = [];
  for (const [i, x] of tomas.entries()) {
    const piezas = [];
    for (const [k, p] of (x.piezas || []).entries()) {
      const ext = (/\.(png|jpe?g|webp)(\?|$)/i.exec(p.url) || [, 'jpg'])[1].toLowerCase();
      const archivo = `r${i}-${k}.${ext}`;
      try { await descargar(p.url, join(tablero, archivo)); piezas.push({ src: archivo, forma: p.forma }); } catch (e) {
        console.warn(`[contenidos] archivo ${pieza.id}: recorte ${i}-${k} sin bajar (${String(e.message || e).slice(0, 120)})`);
      }
    }
    const seg = voces[i].seg;
    const dur = Math.max(2.5, seg + 0.35); // igual que hacerEscenas: cada clip dura lo que su escena
    escenas.push({ ...x, piezas, texto: pieza.escenas[i].texto, seg, inicio: t, fin: t + dur });
    t += dur;
  }
  const html = join(tablero, 'index.html');
  writeFileSync(html, armarHtml({ escenas, duracion: t }));
  // 2. Chrome lo graba (unos 9 minutos por minuto de video con dos núcleos).
  const mudo = join(dir, 'tablero.mp4');
  await correr(process.execPath, [render, html, mudo], { timeout: 45 * 60_000 });
  // 3. Un clip por escena.
  const conVoz = [];
  for (const [i, e] of escenas.entries()) {
    const clip = join(dir, `archivo-${i}.mp4`);
    await correr('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-ss', e.inicio.toFixed(3), '-i', mudo,
      '-t', (e.fin - e.inicio).toFixed(3), '-an', ...X264, clip]);
    conVoz.push({ texto: e.texto, voz_lista: voces[i], visual: { tipo: 'video', ruta: clip, sostener: true } });
  }
  // 4. Portada: el primer grupo con sus recortes, sin las tiras (el título lo pone la portada del estudio).
  let portadaDe = null;
  try {
    const primero = escenas.findLast((e) => !e.final && e.grupo === escenas[0].grupo) || escenas[0];
    const jpg = join(dir, 'portada-archivo.jpg');
    await correr(process.execPath, [render, html, '--portada', String(Math.max(0.5, primero.fin - 0.4)), jpg], { timeout: 2 * 60_000 });
    portadaDe = join(dir, 'portada-archivo.mp4');
    await correr('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-loop', '1', '-i', jpg, '-t', '2', '-vf', 'scale=1080:1920,setsar=1,fps=30', ...X264, portadaDe]);
  } catch (e) {
    console.warn(`[contenidos] archivo ${pieza.id}: portada con el cuadro de siempre (${String(e.message || e).slice(0, 160)})`);
    portadaDe = null;
  }
  const hecho = await hacerEscenas({ ...pieza, tipo: 'escenas', subtitulos: 'no', escenas: conVoz, portada_de: portadaDe }, dirTrabajo);
  return { ...hecho, segundos: Math.round((Date.now() - inicio) / 1000), reusado: { voces: pieza._voz?.reusadas || 0 } };
}

// ---------------------------------------------------------------------------
// Stickman «¿Es legal si…?» (tipo 'stickman', 08/12/2026): una toma dibujada por escena con canvas (stickman/), sin IA
// de imagen ni placa. Cada toma dura lo que su voz; el subtítulo lo dibuja el propio estilo (Archivo Black) y el resto
// (voz, música, cierre del logo, portada, subida) es el armado de siempre con subtitulos: 'no'.
// ---------------------------------------------------------------------------

/** La frase de la escena en uno o dos subtítulos, repartidos según las palabras, dentro de lo que dura la voz. */
function subtitulosStick(texto, seg) {
  const t = String(texto).trim();
  const palabras = t.split(/\s+/);
  if (palabras.length <= 9) return [[0, seg, t]];
  const corte = t.slice(0, Math.floor(t.length * 0.65)).search(/[,.;:?!]\s[^,.;:?!]*$/);
  let a, b;
  if (corte > t.length * 0.25) { a = t.slice(0, corte + 1).trim(); b = t.slice(corte + 1).trim(); }
  else { const m = Math.ceil(palabras.length / 2); a = palabras.slice(0, m).join(' '); b = palabras.slice(m).join(' '); }
  const k = a.split(/\s+/).length / palabras.length;
  return [[0, seg * k, a], [seg * k + 0.02, seg, b]];
}

async function hacerStickman(pieza, dirTrabajo) {
  const inicio = Date.now();
  const dir = join(dirTrabajo, pieza.id);
  mkdirSync(dir, { recursive: true });
  const render = join(STICKMAN, 'render.mjs');
  if (!existsSync(render)) throw new Error('falta el dibujante stickman en la VPS');
  const { franja, tomas } = pieza.stickman;
  const escenas = [];
  for (const [i, e] of pieza.escenas.entries()) {
    const voz = join(dir, `voz-${i}.wav`);
    const seg = await locucion(e.texto, dir, voz, pieza);
    const dur = Math.max(2.5, seg + 0.35);
    const spec = join(dir, `stick-${i}.json`);
    writeFileSync(spec, JSON.stringify({
      franja, subtitulos: subtitulosStick(e.texto, seg),
      tomas: [{ ...tomas[i], desde: 0, hasta: dur, destello: i > 0 }],
    }));
    const clip = join(dir, `stick-${i}.mp4`);
    await correr(process.execPath, [render, spec, clip], { timeout: 5 * 60_000 });
    escenas.push({ texto: e.texto, voz_lista: { ruta: voz, seg }, visual: { tipo: 'video', ruta: clip, sostener: true } });
  }
  // La portada sale de la primera toma sin subtítulo ni franja (el título lo pone la portada del estudio).
  let portadaDe = null;
  try {
    const spec = join(dir, 'stick-portada.json');
    // Sin títulos, carteles ni etiquetas amarillas: la portada va a la grilla y pasa el control estético del estudio.
    const objetos = (tomas[0].objetos || []).filter((o) => !['precio', 'versus', 'signos', 'exclamacion', 'sello'].includes(o.tipo));
    writeFileSync(spec, JSON.stringify({ subtitulos: [], tomas: [{ ...tomas[0], desde: 0, hasta: 2, titulo: undefined, carteles: [], globo: undefined, objetos }] }));
    portadaDe = join(dir, 'stick-portada.mp4');
    await correr(process.execPath, [render, spec, portadaDe], { timeout: 60_000 });
  } catch (e) {
    console.warn(`[contenidos] stickman ${pieza.id}: portada con el cuadro de siempre (${String(e.message || e).slice(0, 160)})`);
    portadaDe = null;
  }
  const hecho = await hacerEscenas({ ...pieza, tipo: 'escenas', subtitulos: 'no', escenas, portada_de: portadaDe }, dirTrabajo);
  return { ...hecho, segundos: Math.round((Date.now() - inicio) / 1000), reusado: { voces: pieza._voz?.reusadas || 0 } };
}

// ---------------------------------------------------------------------------
// Storyboard (tipo 'storyboard', 06/12/2026): antes de producir un video del Escenario, un cuadro real del medio de
// cada plano (Blender con CUADRO_3D=planos, Eevee a mitad de resolución en la VPS, sin voz ni Modal: gratis) y las
// páginas con el formato de la hoja de Marco (plantilla storyboard: Escena, Plano, Duración, cuadro, Acción, Diálogo
// y Audio, seis por página). MR System manda los textos de cada plano (_shared/storyboard-core.ts); acá se sacan los
// planos que Blender descarta (cámara tapada) y su diálogo pasa al anterior.
// ---------------------------------------------------------------------------

const STORYBOARD_PORCENTAJE = process.env.STORYBOARD_PORCENTAJE || '50';
const STORYBOARD_MUESTRAS = process.env.STORYBOARD_MUESTRAS || '8';

async function hacerStoryboard(pieza, dirTrabajo) {
  const inicio = Date.now();
  const dir = join(dirTrabajo, pieza.id);
  mkdirSync(dir, { recursive: true });
  const partes = Array.isArray(pieza.mundo.partes) && pieza.mundo.partes.length > 1 ? pieza.mundo.partes : [pieza.mundo];
  let desde = 0;
  const mundos = partes.map((p) => {
    const m = { ...p, tomas: p.tomas.map((t, j) => ({ ...t, segundos: Math.max(2.5, Number(pieza.segundos?.[desde + j]) || 4) })) };
    delete m.partes;
    m._desde = desde;
    desde += p.tomas.length;
    return m;
  });
  const hoja = join(dir, 'hoja');
  cpSync(join(PLANTILLAS, 'storyboard'), hoja, { recursive: true, filter: (o) => !/[\\/](\.hyperframes|renders)([\\/]|$)/.test(o) });
  mkdirSync(join(hoja, 'assets', 'cuadros'), { recursive: true });

  // 1. Blender: un cuadro por plano. Eevee (como el video final); si falla, Workbench.
  const reales = [];
  let motor = 'eevee';
  for (const [k, m] of mundos.entries()) {
    const spec = join(dir, `mundo-${k + 1}.json`);
    const { _desde, ...limpio } = m;
    writeFileSync(spec, JSON.stringify(limpio));
    const cuadros = join(dir, `cuadros-${k + 1}`);
    const correrBlender = (eevee) => correr(BLENDER, ['-b', '--factory-startup', '-noaudio', '-t', '2', '-P', CONSTRUIR_3D, '--', spec, cuadros], {
      env: { ...process.env, HOME: dir, CUADRO_3D: 'planos', PORCENTAJE_3D: STORYBOARD_PORCENTAJE, MUESTRAS_3D: STORYBOARD_MUESTRAS, ...(eevee ? { MOTOR_3D: 'EEVEE' } : {}) },
      timeout: 30 * 60_000,
    });
    let salida;
    try {
      salida = await correrBlender(motor === 'eevee');
    } catch (e) {
      if (motor !== 'eevee') throw e;
      console.warn(`[contenidos] storyboard ${pieza.id}: Eevee falló, sigo con Workbench: ${String(e.message || e).slice(0, 200)}`);
      motor = 'workbench';
      rmSync(cuadros, { recursive: true, force: true });
      salida = await correrBlender(false);
    }
    const linea = String(salida || '').split('\n').find((l) => l.startsWith('PLANOS_3D '));
    const planos = linea ? JSON.parse(linea.slice(10)) : [];
    for (const p of planos) {
      const png = join(cuadros, `toma-${p.toma}`, `plano-${p.plano}.png`);
      if (!existsSync(png)) continue;
      const escena = _desde + p.toma;
      const jpg = join(hoja, 'assets', 'cuadros', `e${escena}-p${p.plano}.jpg`);
      await correr('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-vf', 'scale=540:960:force_original_aspect_ratio=increase,crop=540:960', '-q:v', '3', jpg]);
      reales.push({ escena, plano: p.plano, desde: p.desde, hasta: p.hasta, img: `assets/cuadros/e${escena}-p${p.plano}.jpg` });
    }
    rmSync(cuadros, { recursive: true, force: true });
  }
  if (!reales.length) throw new Error('Blender no sacó ningún cuadro del storyboard');

  // 2. Los textos de MR System, solo para los planos que quedaron (el diálogo de uno descartado pasa al anterior).
  const clave = (e, p) => `${e}.${p}`;
  const mapa = new Map(reales.map((r) => [clave(r.escena, r.plano), r]));
  const finales = [];
  for (const c of pieza.cuadros) {
    const r = mapa.get(clave(c.escena, c.plano));
    if (r) {
      finales.push({ ...c, desde: r.desde, hasta: r.hasta, img: r.img, duracion: `${Math.max(1, Math.round(r.hasta - r.desde))} s` });
    } else if (finales.length && finales[finales.length - 1].escena === c.escena) {
      finales[finales.length - 1].dialogo = `${finales[finales.length - 1].dialogo} ${c.dialogo || ''}`.trim();
    }
  }
  const texto = (v, max) => String(v ?? '').slice(0, max);
  const paginas = [];
  for (let i = 0; i < finales.length; i += 6) {
    paginas.push({ cuadros: finales.slice(i, i + 6).map((c) => ({
      escena: c.escena, plano: c.plano, duracion: c.duracion, img: c.img,
      accion: texto(c.accion, 300), dialogo: texto(c.dialogo, 300), audio: texto(c.audio, 120),
    })) });
  }
  if (paginas.length > (pieza.subir_paginas_a || []).length) throw new Error(`el storyboard tiene ${paginas.length} páginas y llegaron ${pieza.subir_paginas_a.length} lugares para subirlas`);

  // 3. Las páginas (una por segundo de la línea de tiempo, fotografiadas en el medio).
  const datos = { proyecto: texto(pieza.titulo, 90), fecha: texto(pieza.fecha, 12), version: Number(pieza.version) || 1, paginas };
  const html = join(hoja, 'index.html');
  writeFileSync(html, readFileSync(html, 'utf8')
    .replace('/*DATOS*/', `window.__DATOS = ${JSON.stringify(datos).replace(/</g, '\\u003c')};`)
    .replace(/(<div id="stage"[^>]*?data-duration=")1(")/, `$1${paginas.length}$2`));
  const fotos = join(hoja, 'fotos');
  await correr(HF_BIN, ['snapshot', hoja, '--at', paginas.map((_, i) => `${i}.5`).join(','), '--no-end', '--keep', '-o', fotos], { cwd: hoja });
  for (let i = 0; i < paginas.length; i++) {
    const png = join(fotos, `at-${i}.5s.png`);
    if (!existsSync(png)) throw new Error(`no salió la página ${i + 1} del storyboard`);
    const jpg = join(dir, `pagina-${i + 1}.jpg`);
    await correr('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-q:v', '3', jpg]);
    await subir(pieza.subir_paginas_a[i], jpg, 'image/jpeg');
  }
  console.log(`[contenidos] storyboard ${pieza.id}: ${finales.length} planos, ${paginas.length} páginas (${motor}, ${Math.round((Date.now() - inicio) / 1000)} s)`);
  return {
    paginas: paginas.length, motor_3d: motor, segundos: Math.round((Date.now() - inicio) / 1000),
    planos: finales.map((c) => ({ escena: c.escena, plano: c.plano, desde: c.desde, hasta: c.hasta })),
  };
}

async function procesar(id, pedido) {
  const trabajo = trabajos.get(id);
  const dirTrabajo = join(DIR, id);
  mkdirSync(dirTrabajo, { recursive: true });
  trabajo.estado = 'procesando';
  try {
    for (const estado of trabajo.piezas) {
      const pieza = pedido.piezas.find((p) => String(p.id) === estado.id);
      estado.estado = 'procesando';
      try {
        const hecho = pieza.tipo === 'escenario' ? await hacerEscenario(pieza, dirTrabajo)
          : pieza.tipo === 'stickman' ? await hacerStickman(pieza, dirTrabajo)
          : pieza.tipo === 'archivo' ? await hacerArchivo(pieza, dirTrabajo)
          : pieza.tipo === 'storyboard' ? await hacerStoryboard(pieza, dirTrabajo)
          : pieza.tipo === 'imagenes' ? await hacerImagenes(pieza, dirTrabajo)
          : pieza.tipo === 'escenas' ? await hacerEscenas(pieza, dirTrabajo)
            : await hacerPieza(pieza, dirTrabajo);
        Object.assign(estado, hecho, { estado: 'listo' });
      } catch (e) {
        Object.assign(estado, { estado: 'error', error: String(e.message || e).slice(0, 300) });
      }
      if (pieza?._voz) estado.voz = pieza._voz; // también si falló después: la voz ya se cobró
      if (pieza?._gpu) estado.gpu = pieza._gpu; // segundos de placa en Modal, para el costo
    }
    trabajo.estado = trabajo.piezas.every((p) => p.estado === 'error') ? 'error' : 'listo';
  } catch (e) {
    trabajo.estado = 'error';
    trabajo.error = String(e.message || e).slice(0, 300);
  } finally {
    rmSync(dirTrabajo, { recursive: true, force: true });
    console.log(`[contenidos] trabajo ${id}: ${trabajo.estado} (${trabajo.piezas.filter((p) => p.estado === 'listo').length}/${trabajo.piezas.length} piezas)`);
  }
  if (pedido.avisar_a) {
    try {
      await fetch(pedido.avisar_a, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-fabrica-secreto': String(pedido.avisar_secreto || '') },
        body: JSON.stringify({ tipo: 'piezas', trabajo: id, estado: trabajo.estado, error: trabajo.error, piezas: trabajo.piezas }),
      });
    } catch (e) {
      console.error(`[contenidos] no pude avisar a MR System: ${e.message}`);
    }
  }
}

async function siguiente() {
  if (ocupado) return;
  const proximo = cola.shift();
  if (!proximo) return;
  ocupado = true;
  try {
    await procesar(proximo.id, proximo.pedido);
  } finally {
    ocupado = false;
    for (const [id, t] of trabajos) if (Date.now() - t.creado > 86_400_000) trabajos.delete(id);
    setImmediate(siguiente);
  }
}

function partesValidas(partes, escenas) {
  return Array.isArray(partes) && partes.length <= 4
    && partes.every((pt) => pt && typeof pt.lugar === 'string' && Array.isArray(pt.objetos) && pt.objetos.length <= MAX_OBJETOS_3D
      && Array.isArray(pt.tomas) && pt.tomas.length > 0)
    && partes.reduce((n, pt) => n + pt.tomas.length, 0) === escenas;
}

function validar(p) {
  if (!Array.isArray(p?.piezas) || !p.piezas.length) return 'faltan piezas';
  if (p.piezas.length > MAX_PIEZAS) return `máximo ${MAX_PIEZAS} piezas por trabajo`;
  for (const x of p.piezas) {
    if (!x?.id || !/^[\w-]{1,64}$/.test(String(x.id))) return 'cada pieza necesita un id simple';
    if (x.portada_de) return `la portada de ${x.id} la elige la fábrica`;
    if (x.tipo === 'escenario') {
      if (!Array.isArray(x.escenas) || x.escenas.length < 2 || x.escenas.length > MAX_ESCENAS) return `la pieza ${x.id} necesita de 2 a ${MAX_ESCENAS} escenas`;
      if (x.escenas.some((e) => !e || typeof e.texto !== 'string' || !e.texto.trim() || e.texto.length > 400 || e.visual || e.voz_lista)) {
        return `cada escena de ${x.id} necesita solo un texto de hasta 400 caracteres`;
      }
      const m = x.mundo;
      if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.lugar !== 'string' || !Array.isArray(m.objetos)
        || m.objetos.length > MAX_OBJETOS_3D || !Array.isArray(m.tomas) || m.tomas.length !== x.escenas.length
        || (m.partes != null && !partesValidas(m.partes, x.escenas.length))) {
        return `el mundo 3D de ${x.id} no es válido (una toma por escena)`;
      }
      if (!/^https:\/\//.test(x.subir_video_a || '')) return `a la pieza ${x.id} le falta subir_video_a`;
      if (x.musica && !hostPermitido(x.musica.url || '')) return `la música de ${x.id} no viene del banco`;
      continue;
    }
    if (x.tipo === 'archivo') {
      if (!Array.isArray(x.escenas) || x.escenas.length < 4 || x.escenas.length > MAX_ESCENAS) return `la pieza ${x.id} necesita de 4 a ${MAX_ESCENAS} escenas`;
      if (x.escenas.some((e) => !e || typeof e.texto !== 'string' || !e.texto.trim() || e.texto.length > 400 || e.visual || e.voz_lista)) {
        return `cada escena de ${x.id} necesita solo un texto de hasta 400 caracteres`;
      }
      const ar = x.archivo;
      if (!ar || typeof ar !== 'object' || !Array.isArray(ar.tomas) || ar.tomas.length !== x.escenas.length
        || ar.tomas.some((t) => !t || typeof t !== 'object' || Array.isArray(t) || !Array.isArray(t.piezas) || t.piezas.length > 3
          || t.piezas.some((p) => !p || !hostPermitido(p.url || '')))) return `el tablero de ${x.id} no es válido (una toma por escena, recortes del bucket)`;
      if (!/^https:\/\//.test(x.subir_video_a || '')) return `a la pieza ${x.id} le falta subir_video_a`;
      if (x.musica && !hostPermitido(x.musica.url || '')) return `la música de ${x.id} no viene del banco`;
      continue;
    }
    if (x.tipo === 'stickman') {
      if (!Array.isArray(x.escenas) || x.escenas.length < 2 || x.escenas.length > MAX_ESCENAS) return `la pieza ${x.id} necesita de 2 a ${MAX_ESCENAS} escenas`;
      if (x.escenas.some((e) => !e || typeof e.texto !== 'string' || !e.texto.trim() || e.texto.length > 400 || e.visual || e.voz_lista)) {
        return `cada escena de ${x.id} necesita solo un texto de hasta 400 caracteres`;
      }
      const st = x.stickman;
      if (!st || typeof st !== 'object' || !Array.isArray(st.tomas) || st.tomas.length !== x.escenas.length
        || st.tomas.some((t) => !t || typeof t !== 'object' || Array.isArray(t))) return `las tomas stickman de ${x.id} no son válidas (una por escena)`;
      if (!/^https:\/\//.test(x.subir_video_a || '')) return `a la pieza ${x.id} le falta subir_video_a`;
      if (x.musica && !hostPermitido(x.musica.url || '')) return `la música de ${x.id} no viene del banco`;
      continue;
    }
    if (x.tipo === 'storyboard') {
      if (!Array.isArray(x.escenas) || x.escenas.length < 2 || x.escenas.length > MAX_ESCENAS) return `la pieza ${x.id} necesita de 2 a ${MAX_ESCENAS} escenas`;
      const m = x.mundo;
      if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.lugar !== 'string' || !Array.isArray(m.objetos)
        || m.objetos.length > MAX_OBJETOS_3D || !Array.isArray(m.tomas) || m.tomas.length !== x.escenas.length
        || (m.partes != null && !partesValidas(m.partes, x.escenas.length))) {
        return `el mundo 3D de ${x.id} no es válido (una toma por escena)`;
      }
      if (!Array.isArray(x.cuadros) || !x.cuadros.length || x.cuadros.length > 60) return `el storyboard de ${x.id} necesita de 1 a 60 cuadros`;
      if (!Array.isArray(x.subir_paginas_a) || !x.subir_paginas_a.length || x.subir_paginas_a.length > 10
        || x.subir_paginas_a.some((u) => !/^https:\/\//.test(u || ''))) return `al storyboard de ${x.id} le faltan las subidas de las páginas`;
      continue;
    }
    if (x.tipo === 'escenas') {
      if (!Array.isArray(x.escenas) || x.escenas.length < 2 || x.escenas.length > MAX_ESCENAS) return `la pieza ${x.id} necesita de 2 a ${MAX_ESCENAS} escenas`;
      for (const e of x.escenas) {
        if (!e || typeof e.texto !== 'string' || !e.texto.trim() || e.texto.length > 400) return `una escena de ${x.id} necesita un texto de hasta 400 caracteres`;
        if (e.visual && (!['video', 'imagen'].includes(e.visual.tipo) || !hostPermitido(e.visual.url || '') || e.visual.ruta)) return `el fondo de una escena de ${x.id} no viene de un banco permitido`;
        if (e.voz_lista) return `la voz de una escena de ${x.id} la hace la fábrica`;
      }
      if (!/^https:\/\//.test(x.subir_video_a || '')) return `a la pieza ${x.id} le falta subir_video_a`;
      if (x.musica && !hostPermitido(x.musica.url || '')) return `la música de ${x.id} no viene del banco`;
      continue;
    }
    if (!/^[a-z0-9-]{1,40}$/.test(String(x.plantilla || '')) || !existsSync(join(PLANTILLAS, x.plantilla, 'index.html'))) {
      return `la pieza ${x.id} pide una plantilla que no existe`;
    }
    if (x.fondo_url && !hostPermitido(x.fondo_url)) return `el fondo de ${x.id} no viene de un banco permitido`;
    if (x.plantilla === 'guia' && x.tipo !== 'imagenes') return `la plantilla guia es de imágenes (pieza ${x.id})`;
    if (x.tipo === 'imagenes') {
      if (!Array.isArray(x.placas) || !x.placas.length || x.placas.length > MAX_PLACAS) return `la pieza ${x.id} necesita de 1 a ${MAX_PLACAS} placas`;
      if (x.placas.some((pl) => !pl || typeof pl !== 'object' || !/^https:\/\//.test(pl.subir_a || ''))) return `a una placa de ${x.id} le falta subir_a`;
      if (x.comunes && (typeof x.comunes !== 'object' || Array.isArray(x.comunes))) return `comunes inválidos en ${x.id}`;
      if (x.plantilla === 'guia' && x.placas.some((pl) => !pl.datos || typeof pl.datos !== 'object' || Array.isArray(pl.datos) || !TIPOS_GUIA.includes(pl.datos.tipo))) {
        return `cada página de la guía ${x.id} necesita datos con un tipo conocido`;
      }
      continue;
    }
    if (x.variables && (typeof x.variables !== 'object' || Array.isArray(x.variables))) return `variables inválidas en ${x.id}`;
    if (x.musica && (!hostPermitido(x.musica.url || '') || (x.musica.volumen != null && !Number.isFinite(Number(x.musica.volumen))))) return `la música de ${x.id} no viene del banco`;
    if (x.voz && (typeof x.voz.texto !== 'string' || !x.voz.texto.trim() || x.voz.texto.length > 600)) return `la voz de ${x.id} necesita un texto de hasta 600 caracteres`;
    if (!/^https:\/\//.test(x.subir_video_a || '')) return `a la pieza ${x.id} le falta subir_video_a`;
  }
  if (p.avisar_a && !/^https:\/\//.test(p.avisar_a)) return 'avisar_a tiene que ser https';
  return null;
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

mkdirSync(DIR, { recursive: true });

http
  .createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true, en_cola: cola.length, ocupado });
    if (!autorizado(req)) return json(res, 401, { error: 'No autorizado' });

    if (req.method === 'POST' && url.pathname === '/piezas') {
      let pedido;
      try {
        pedido = await leerJson(req);
      } catch (e) {
        return json(res, 400, { error: e.message });
      }
      const problema = validar(pedido);
      if (problema) return json(res, 400, { error: problema });
      const id = randomUUID();
      trabajos.set(id, { estado: 'en_cola', creado: Date.now(), piezas: pedido.piezas.map((p) => ({ id: String(p.id), estado: 'pendiente' })) });
      cola.push({ id, pedido });
      setImmediate(siguiente);
      return json(res, 202, { trabajo: id, en_cola: cola.length });
    }

    // Versión para YouTube Shorts sin el cierre del logo (07/12/2026; rápido, sin cola): baja el video, compara el
    // último cuadro con el del cierre (SSIM) y, si es el cierre, lo corta sin recodificar y sube el resultado.
    // { url, subir_a } → { recortado, duracion }. Si no termina con el cierre, { recortado: false } y no sube nada.
    if (req.method === 'POST' && url.pathname === '/sin-cierre') {
      let pedido;
      try {
        pedido = await leerJson(req);
      } catch (e) {
        return json(res, 400, { error: e.message });
      }
      if (!hostPermitido(pedido.url || '') || !/^https:\/\//.test(pedido.subir_a || '')) return json(res, 400, { error: 'faltan url o subir_a' });
      if (!existsSync(CIERRE_LOGO)) return json(res, 200, { recortado: false, motivo: 'sin cierre en la fábrica' });
      const dir = join(DIR, `sincierre-${randomUUID()}`);
      mkdirSync(dir, { recursive: true });
      try {
        const original = join(dir, 'original.mp4');
        await descargar(pedido.url, original);
        const dur = await duracionDe(original);
        const durCierre = await duracionDe(CIERRE_LOGO);
        if (!dur || !durCierre || dur < durCierre + 5) return json(res, 200, { recortado: false, motivo: 'video corto' });
        // Mismo momento del cierre en los dos: casi al final.
        const cuadro = (de, t, a) => correr('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-ss', t.toFixed(2), '-i', de,
          '-frames:v', '1', '-vf', 'scale=270:480:force_original_aspect_ratio=increase,crop=270:480,format=gray', a]);
        await cuadro(original, dur - 0.6, join(dir, 'a.png'));
        await cuadro(CIERRE_LOGO, durCierre - 0.6, join(dir, 'b.png'));
        const salida = await correr('ffmpeg', ['-hide_banner', '-i', join(dir, 'a.png'), '-i', join(dir, 'b.png'), '-lavfi', 'ssim', '-f', 'null', '-']).catch((e) => String(e.message || e));
        const ssim = Number((String(salida).match(/All:([0-9.]+)/) || [])[1] || 0);
        if (ssim < 0.8) return json(res, 200, { recortado: false, ssim, motivo: 'no termina con el cierre' });
        const corto = join(dir, 'sin-cierre.mp4');
        const hasta = Math.max(3, dur - durCierre);
        await correr('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', original, '-t', hasta.toFixed(2), '-c', 'copy', '-movflags', '+faststart', corto]);
        await subir(pedido.subir_a, corto, 'video/mp4');
        console.log(`[contenidos] sin cierre: ${dur.toFixed(1)} s → ${hasta.toFixed(1)} s (ssim ${ssim.toFixed(2)})`);
        return json(res, 200, { recortado: true, duracion: Number(hasta.toFixed(2)), ssim });
      } catch (e) {
        return json(res, 500, { error: String(e.message || e).slice(0, 300) });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }

    // Miniatura de un video o foto del banco del estudio (rápido, sin cola): baja el archivo, saca un cuadro a
    // 640 px de ancho, lo sube y devuelve duración y tamaño.
    if (req.method === 'POST' && url.pathname === '/miniatura') {
      let pedido;
      try {
        pedido = await leerJson(req);
      } catch (e) {
        return json(res, 400, { error: e.message });
      }
      if (!hostPermitido(pedido.url || '') || !/^https:\/\//.test(pedido.subir_a || '')) return json(res, 400, { error: 'faltan url o subir_a' });
      const dir = join(DIR, `mini-${randomUUID()}`);
      mkdirSync(dir, { recursive: true });
      try {
        const original = join(dir, 'original');
        await descargar(pedido.url, original);
        const info = await new Promise((resolve) => {
          const p = spawn('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', original]);
          let out = '';
          p.stdout.on('data', (d) => (out += d));
          p.on('close', () => {
            try {
              const j = JSON.parse(out);
              resolve({ ancho: j.streams?.[0]?.width ?? null, alto: j.streams?.[0]?.height ?? null, duracion: Number(j.format?.duration) || null });
            } catch {
              resolve({ ancho: null, alto: null, duracion: null });
            }
          });
        });
        const esVideo = pedido.tipo === 'video' && (info.duracion ?? 0) > 0.5;
        const mini = join(dir, 'mini.jpg');
        await correr('ffmpeg', [
          '-y', '-hide_banner', '-loglevel', 'error', ...(esVideo ? ['-ss', String(Math.min(1, (info.duracion || 2) / 2))] : []),
          '-i', original, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '3', mini,
        ]);
        await subir(pedido.subir_a, mini, 'image/jpeg');
        return json(res, 200, { ok: true, ...info, duracion: esVideo ? info.duracion : null });
      } catch (e) {
        return json(res, 500, { error: String(e.message || e).slice(0, 300) });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }

    const m = url.pathname.match(/^\/trabajos\/([\w-]+)$/);
    if (req.method === 'GET' && m) {
      const t = trabajos.get(m[1]);
      return t ? json(res, 200, { trabajo: m[1], ...t }) : json(res, 404, { error: 'No existe' });
    }
    json(res, 404, { error: 'No existe' });
  })
  .listen(PORT, '127.0.0.1', () => console.log(`[contenidos] escuchando en 127.0.0.1:${PORT}`));

// Lo guardado que no se usó en 60 días se borra: al arrancar y una vez por día.
const podarReuso = () => { const n = REUSO.podar(); if (n) console.log(`[contenidos] reuso: ${n} vencidas borradas`); };
podarReuso();
setInterval(podarReuso, 24 * 3600_000).unref();
