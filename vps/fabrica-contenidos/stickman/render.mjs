// Universo stickman: dibuja una pieza (JSON) y la pasa a video sin audio.
//   node render.mjs pieza.json salida.mp4                 video 720x1280 a 30 cuadros, sin audio
//   node render.mjs pieza.json --hoja salida.jpg          un cuadro por toma, en grilla (storyboard)
//   node render.mjs pieza.json --cuadros carpeta 1.5 7    cuadros sueltos en PNG
// La pieza: { franja?, elenco?, subtitulos: [[ini, fin, texto]], tomas: [{ desde, hasta, fondo, personas, objetos,
// carteles, titulo, globo, franja, tenue, sacudidas }] } (ver escena.mjs y docs/contenidos/stickman.md).
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createCanvas, W, H, FPS } from './dibujo.mjs';
import { dibujarCuadro } from './escena.mjs';

const [, , archivo, modo, ...resto] = process.argv;
if (!archivo) { console.error('uso: node render.mjs pieza.json salida.mp4 | --hoja salida.jpg | --cuadros carpeta t…'); process.exit(2); }
const pieza = JSON.parse(fs.readFileSync(archivo, 'utf8'));
const duracion = pieza.duracion ?? Math.max(...pieza.tomas.map(t => t.hasta));
const canvas = createCanvas(W, H); const ctx = canvas.getContext('2d');

if (modo === '--hoja') {
  const n = pieza.tomas.length, cols = Math.min(6, n), filas = Math.ceil(n / cols), k = 0.34;
  const hoja = createCanvas(Math.round(W * k) * cols, Math.round(H * k) * filas); const hc = hoja.getContext('2d');
  hc.fillStyle = '#ffffff'; hc.fillRect(0, 0, hoja.width, hoja.height);
  pieza.tomas.forEach((tm, i) => {
    dibujarCuadro(ctx, pieza, tm.desde + Math.min(tm.hasta - tm.desde - 0.05, Math.max(0.9, (tm.hasta - tm.desde) * 0.7)));
    hc.drawImage(canvas, (i % cols) * W * k, Math.floor(i / cols) * H * k, W * k, H * k);
  });
  fs.writeFileSync(resto[0], hoja.toBuffer(resto[0].endsWith('.png') ? 'image/png' : 'image/jpeg'));
  console.log('hoja', n, 'tomas');
} else if (modo === '--cuadros') {
  const [dir, ...ts] = resto; fs.mkdirSync(dir, { recursive: true });
  for (const t of ts.map(Number)) { dibujarCuadro(ctx, pieza, t); fs.writeFileSync(`${dir}/cuadro_${t}.png`, canvas.toBuffer('image/png')); }
} else {
  const salida = modo;
  const N = Math.round(duracion * FPS);
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', `${FPS}`, '-i', '-',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', salida], { stdio: ['pipe', 'inherit', 'inherit'] });
  const fin = new Promise((ok, mal) => ff.on('close', c => (c === 0 ? ok() : mal(new Error(`ffmpeg salió con ${c}`)))));
  for (let i = 0; i < N; i++) {
    dibujarCuadro(ctx, pieza, i / FPS);
    const buf = Buffer.from(ctx.getImageData(0, 0, W, H).data.buffer);
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end(); await fin; console.log('video', N, 'cuadros');
}
