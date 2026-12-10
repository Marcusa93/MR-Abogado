// Render del universo Archivo: index.html → MP4 mudo de 1080x1920 a 30 cuadros, cuadro por cuadro (el tiempo lo
// pone window.OPENER.seek, así que sale igual siempre). Con TANDAS=2 (por defecto) reparte los cuadros en dos
// pestañas y une las partes. Chrome: CHROME_ARCHIVO o el headless shell de la VPS (el de marcorossi-captura, que el
// usuario fabrica-contenidos puede ejecutar).
//   node render.mjs carpeta/index.html salida.mp4            video
//   node render.mjs carpeta/index.html --cuadros dir 1.5 8   capturas sueltas (revisar sin renderizar todo)
//   node render.mjs carpeta/index.html --portada 6.2 p.jpg   un cuadro limpio, sin las tiras de texto (portada)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const FPS = 30;
const [archivo, salida, ...resto] = process.argv.slice(2);
if (!archivo || !salida) { console.error('uso: node render.mjs index.html salida.mp4 | --cuadros dir t…'); process.exit(2); }
const CANDIDATOS = [process.env.CHROME_ARCHIVO,
  '/opt/marcorossi-captura/browsers/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
const executablePath = CANDIDATOS.find((c) => existsSync(c));
const navegador = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage', '--allow-file-access-from-files'] });
const url = 'file://' + path.resolve(archivo) + '?clean=1';

async function abrir() {
  const p = await navegador.newPage({ viewport: { width: 1080, height: 1920 } });
  const errores = [];
  p.on('pageerror', (e) => errores.push(e.message));
  await p.goto(url);
  await p.waitForFunction('window.OPENER && window.OPENER.ready', null, { timeout: 60_000 });
  // Que las imágenes estén cargadas antes del primer cuadro.
  await p.evaluate(() => Promise.all([...document.images].map((i) => i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; }))));
  return { p, errores };
}

if (salida === '--portada') {
  const [t, jpg] = resto;
  const { p, errores } = await abrir();
  await p.evaluate((x) => window.OPENER.seek(x), Number(t));
  await p.addStyleTag({ content: '#hud{display:none!important}' });
  await p.waitForTimeout(80);
  await p.screenshot({ path: jpg, type: 'jpeg', quality: 92 });
  console.log(errores.join('\n') || 'sin errores');
} else if (salida === '--cuadros') {
  const [dir, ...ts] = resto;
  const { p, errores } = await abrir();
  for (const t of ts) {
    await p.evaluate((x) => window.OPENER.seek(x), Number(t));
    await p.waitForTimeout(60);
    await p.screenshot({ path: `${dir}/c${String(t).padStart(6, '0')}.jpg`, type: 'jpeg', quality: 75 });
  }
  console.log(errores.join('\n') || 'sin errores');
} else {
  const tandas = Math.max(1, Math.min(4, Number(process.env.TANDAS || 2)));
  const primera = await abrir();
  const N = Math.ceil((await primera.p.evaluate(() => window.OPENER.DURATION)) * FPS);
  const paginas = [primera, ...await Promise.all(Array.from({ length: tandas - 1 }, abrir))];
  const tam = Math.ceil(N / tandas);
  const partes = await Promise.all(paginas.map(async ({ p }, k) => {
    const parte = `${salida}.parte${k}.mp4`;
    const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-g', '30', parte]);
    const fin = new Promise((ok, mal) => ff.on('close', (c) => (c === 0 ? ok() : mal(new Error(`ffmpeg salió con ${c}`)))));
    for (let i = k * tam; i < Math.min(N, (k + 1) * tam); i++) {
      await p.evaluate((t) => window.OPENER.seek(t), i / FPS);
      const buf = await p.screenshot({ type: 'jpeg', quality: 90 });
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    }
    ff.stdin.end();
    await fin;
    return parte;
  }));
  const lista = `${salida}.lista.txt`;
  writeFileSync(lista, partes.map((x) => `file '${path.resolve(x)}'`).join('\n'));
  await new Promise((ok, mal) => spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lista, '-c', 'copy', '-movflags', '+faststart', salida])
    .on('close', (c) => (c === 0 ? ok() : mal(new Error(`concat salió con ${c}`)))));
  for (const x of [...partes, lista]) rmSync(x, { force: true });
  const errores = paginas.flatMap((x) => x.errores);
  console.log(`video ${N} cuadros${errores.length ? `; errores: ${errores.join(' | ')}` : ''}`);
}
await navegador.close();
