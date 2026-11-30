#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Fábrica de contenidos (VPS): arma historias y reels (video 9:16, con voz en off si se pide) y publicaciones
// y carruseles (imágenes 4:5) a partir de plantillas HTML de HyperFrames (vps/plantillas-video), con stock de fondo.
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
//       voz: { texto: "…" },                      // opcional: locución con Piper (Daniela, es_AR); la pieza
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
//       fondo_url: "https://cdn.pixabay.com/…"    // opcional: de este video sale la foto de la primera placa
//     }
//     Todas las placas salen de un solo Chrome (`hyperframes snapshot`, una placa por segundo de la línea de
//     tiempo). Si falla una, falla la pieza entera: un carrusel incompleto no sirve.
//   → 202 { trabajo }
//   Aviso: { tipo: 'piezas', trabajo, estado, error?, piezas: [{ id, estado, error?, duracion, segundos, placas }] }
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
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const PORT = Number(process.env.PORT || 8725);
const TOKEN = process.env.FABRICA_TOKEN || '';
const DIR = process.env.DIR_TRABAJO || process.env.STATE_DIRECTORY || '/var/lib/fabrica-contenidos';
const PLANTILLAS = process.env.DIR_PLANTILLAS || '/opt/fabrica-contenidos/plantillas';
const HF_BIN = process.env.HF_BIN || '/opt/fabrica-contenidos/node_modules/.bin/hyperframes';
const MAX_FONDO = Number(process.env.MAX_FONDO_MB || 300) * 1024 * 1024;
const MAX_PIEZAS = Number(process.env.MAX_PIEZAS || 6);
const MAX_PLACAS = 10; // Instagram acepta carruseles de hasta 10
const DURACION = 10; // las plantillas de historia duran 10 s (con voz, lo que dure la locución)
const PIPER_BIN = process.env.PIPER_BIN || '/opt/piper/piper';
const PIPER_VOZ = process.env.PIPER_VOZ || '/opt/piper/voces/es_AR-daniela-high.onnx';
const VOZ_RITMO = Number(process.env.VOZ_RITMO || 1.06); // >1 = más lenta
// Videos de fondo: solo de los bancos de stock y del Storage de MR System.
const HOSTS_FONDO = [/^cdn\.pixabay\.com$/, /^videos\.pexels\.com$/, /^[a-z0-9]+\.supabase\.co$/];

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

function correr(cmd, args, opciones = {}, entrada = null) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: [entrada === null ? 'ignore' : 'pipe', 'pipe', 'pipe'], ...opciones });
    let log = '';
    const guardar = (d) => { log = (log + d).slice(-4000); };
    p.stdout.on('data', guardar);
    p.stderr.on('data', guardar);
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd.split('/').pop()} salió con ${code}: ${log.slice(-600)}`))));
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
async function locucion(texto, dir) {
  const cruda = join(dir, 'voz-cruda.wav');
  await correr(PIPER_BIN, [
    '--model', PIPER_VOZ, '--output_file', cruda,
    '--length_scale', String(VOZ_RITMO), '--noise_scale', '0.72', '--noise_w', '0.85', '--sentence_silence', '0.3',
  ], { env: { ...process.env, LD_LIBRARY_PATH: dirname(PIPER_BIN) } }, String(texto).slice(0, 600));
  const salida = join(dir, 'assets', 'voz.wav');
  await correr('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error', '-i', cruda,
    '-af', 'highpass=f=70,acompressor=threshold=-20dB:ratio=3:attack=5:release=80,loudnorm=I=-16:TP=-1.5:LRA=11',
    '-ar', '44100', '-ac', '1', salida,
  ]);
  rmSync(cruda, { force: true });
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
    const segVoz = await locucion(pieza.voz.texto, dir);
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

  if (pieza.fondo_url) {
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

  await subir(pieza.subir_video_a, salida, 'video/mp4');
  if (pieza.subir_portada_a) {
    const portada = join(dir, 'portada.jpg');
    await correr('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '7', '-i', salida, '-frames:v', '1', '-q:v', '3', portada]);
    await subir(pieza.subir_portada_a, portada, 'image/jpeg');
  }
  return { duracion, segundos: Math.round((Date.now() - inicio) / 1000) };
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

  // Foto de fondo de la primera placa: un cuadro del video de stock, recortado a 4:5 y apenas suavizado.
  // Si no se puede, la placa sale con el fondo de la marca (no vale la pena perder la pieza por la foto).
  let conFoto = false;
  if (pieza.fondo_url) {
    try {
      await correr('ffmpeg', [
        '-y', '-hide_banner', '-loglevel', 'error', '-rw_timeout', '30000000',
        '-ss', '1.5', '-i', pieza.fondo_url, '-frames:v', '1',
        '-vf', 'scale=1080:1350:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1350,setsar=1,gblur=sigma=3',
        '-q:v', '2', join(dir, 'assets', 'fondo.jpg'),
      ]);
      conFoto = existsSync(join(dir, 'assets', 'fondo.jpg'));
    } catch (e) {
      console.warn(`[contenidos] sin foto de fondo para ${pieza.id}: ${String(e.message || e).slice(0, 200)}`);
    }
  }

  const texto = (v, max) => String(v ?? '').slice(0, max);
  const datos = {
    eyebrow: texto(pieza.comunes?.eyebrow, 40),
    web: texto(pieza.comunes?.web || 'marcorossi.com.ar', 60),
    fondo_imagen: conFoto,
    placas: pieza.placas.map((p) => ({
      tipo: texto(p.tipo, 20), titulo: texto(p.titulo, 120), cuerpo: texto(p.cuerpo, 400),
      fuente: texto(p.fuente, 90), cierre: texto(p.cierre, 60),
    })),
  };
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
        const hecho = pieza.tipo === 'imagenes' ? await hacerImagenes(pieza, dirTrabajo) : await hacerPieza(pieza, dirTrabajo);
        Object.assign(estado, hecho, { estado: 'listo' });
      } catch (e) {
        Object.assign(estado, { estado: 'error', error: String(e.message || e).slice(0, 300) });
      }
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

function validar(p) {
  if (!Array.isArray(p?.piezas) || !p.piezas.length) return 'faltan piezas';
  if (p.piezas.length > MAX_PIEZAS) return `máximo ${MAX_PIEZAS} piezas por trabajo`;
  for (const x of p.piezas) {
    if (!x?.id || !/^[\w-]{1,64}$/.test(String(x.id))) return 'cada pieza necesita un id simple';
    if (!/^[a-z0-9-]{1,40}$/.test(String(x.plantilla || '')) || !existsSync(join(PLANTILLAS, x.plantilla, 'index.html'))) {
      return `la pieza ${x.id} pide una plantilla que no existe`;
    }
    if (x.fondo_url && !hostPermitido(x.fondo_url)) return `el fondo de ${x.id} no viene de un banco permitido`;
    if (x.tipo === 'imagenes') {
      if (!Array.isArray(x.placas) || !x.placas.length || x.placas.length > MAX_PLACAS) return `la pieza ${x.id} necesita de 1 a ${MAX_PLACAS} placas`;
      if (x.placas.some((pl) => !pl || typeof pl !== 'object' || !/^https:\/\//.test(pl.subir_a || ''))) return `a una placa de ${x.id} le falta subir_a`;
      if (x.comunes && (typeof x.comunes !== 'object' || Array.isArray(x.comunes))) return `comunes inválidos en ${x.id}`;
      continue;
    }
    if (x.variables && (typeof x.variables !== 'object' || Array.isArray(x.variables))) return `variables inválidas en ${x.id}`;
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

    const m = url.pathname.match(/^\/trabajos\/([\w-]+)$/);
    if (req.method === 'GET' && m) {
      const t = trabajos.get(m[1]);
      return t ? json(res, 200, { trabajo: m[1], ...t }) : json(res, 404, { error: 'No existe' });
    }
    json(res, 404, { error: 'No existe' });
  })
  .listen(PORT, '127.0.0.1', () => console.log(`[contenidos] escuchando en 127.0.0.1:${PORT}`));
