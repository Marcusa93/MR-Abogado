// Hoja con todo el elenco y las caras/poses, para revisar los personajes: node hoja-elenco.mjs salida.png
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import { ELENCO, persona, text, CARAS, POSES } from './dibujo.mjs';

const ids = Object.keys(ELENCO);
const cols = 4, cw = 360, ch = 560, filas = Math.ceil(ids.length / cols);
const extra = 2 * 520;
const cv = createCanvas(cols * cw, filas * ch + extra); const ctx = cv.getContext('2d');
ctx.fillStyle = '#efe4d0'; ctx.fillRect(0, 0, cv.width, cv.height);
ids.forEach((id, i) => {
  const c = i % cols, f = Math.floor(i / cols), p = ELENCO[id];
  persona(ctx, { ...p, x: c * cw + cw / 2, pies: f * ch + ch - 70, s: 0.95, dir: i % 2 ? -1 : 1, t: 0 });
  text(ctx, p.nombre.toUpperCase(), c * cw + cw / 2, f * ch + ch - 32, 26, '#fff', '#16181b', 7);
});
const y0 = filas * ch;
const muestra = ELENCO.lucia;
CARAS.forEach((cara, i) => {
  const x = 90 + i * 175;
  persona(ctx, { ...muestra, x, pies: y0 + 470, s: 0.7, dir: 1, cara, t: 0 });
  text(ctx, cara.toUpperCase(), x, y0 + 500, 20, '#fff', '#16181b', 6);
});
POSES.forEach((pose, i) => {
  const x = 60 + i * 102;
  persona(ctx, { ...ELENCO.diego, accesorios: [], x, pies: y0 + 990, s: 0.5, dir: 1, pose, t: 0.3 });
  text(ctx, pose.toUpperCase(), x, y0 + 1012, 12, '#fff', '#16181b', 4);
});
fs.writeFileSync(process.argv[2] || 'hoja-elenco.png', cv.toBuffer('image/png'));
