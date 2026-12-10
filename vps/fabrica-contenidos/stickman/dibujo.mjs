// Universo stickman: dibujo base y personas (estilo meme, 9:16).
// Adaptado de los ejemplos de Marco (estilo-meme-stickman, 08/12/2026). Las personas se arman con piezas fijas
// (género, edad, pelo, ropa, accesorios) para que la IA las combine y cada una se distinga de las demás.
import { GlobalFonts } from '@napi-rs/canvas';
export { createCanvas } from '@napi-rs/canvas';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
GlobalFonts.registerFromPath(path.join(AQUI, 'ArchivoBlack-Regular.ttf'), 'Archivo');

export const W = 720, H = 1280, FPS = 30;
export const INK = '#16181b';
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, k) => a + (b - a) * k;
export const smooth = (t0, t1, t) => { const k = clamp((t - t0) / (t1 - t0)); return k * k * (3 - 2 * k); };
export const backOut = (t0, d, t) => { const k = clamp((t - t0) / d); const c = 1.9; return k === 0 ? 0 : 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };
export const popScale = (t, t0) => (t < t0 ? 0 : backOut(t0, 0.35, t));

export function ellipse(ctx, x, y, rx, ry, fill, stroke, lw = 5, rot = 0) {
  ctx.beginPath(); ctx.ellipse(x, y, Math.abs(rx), Math.abs(ry), rot, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
export function rrect(ctx, x, y, w, h, r, fill, stroke, lw = 5) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
export function line(ctx, pts, lw, color = INK) {
  ctx.beginPath(); ctx.moveTo(...pts[0]); for (const p of pts.slice(1)) ctx.lineTo(...p);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = lw; ctx.strokeStyle = color; ctx.stroke();
}
export function poly(ctx, pts, fill, stroke = INK, lw = 5) {
  ctx.beginPath(); ctx.moveTo(...pts[0]); for (const p of pts.slice(1)) ctx.lineTo(...p); ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.lineJoin = 'round'; ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
export function text(ctx, s, x, y, size, fill = '#fff', stroke = INK, lw = 8, align = 'center') {
  ctx.font = `${size}px Archivo`; ctx.textAlign = align; ctx.textBaseline = 'middle';
  if (stroke) { ctx.lineJoin = 'round'; ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.strokeText(s, x, y); }
  ctx.fillStyle = fill; ctx.fillText(s, x, y);
}
export function wrapText(ctx, s, size, maxW) {
  ctx.font = `${size}px Archivo`; const words = String(s).split(/\s+/); const lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur); return lines;
}
/** Texto que entra en un ancho: achica la letra hasta que entra. */
export function fitText(ctx, s, x, y, size, maxW, fill, stroke, lw) {
  let k = size; ctx.font = `${k}px Archivo`;
  while (k > 12 && ctx.measureText(s).width > maxW) { k -= 1; ctx.font = `${k}px Archivo`; }
  text(ctx, s, x, y, k, fill, stroke, lw ?? k / 4.5);
}

// ---------------------------------------------------------------- catálogo de personas
export const COLORES_PELO = {
  negro: '#2b2522', castano: '#6b4226', castano_claro: '#a0703f', rubio: '#e8c35a', pelirrojo: '#c4572e',
  canoso: '#e4e4e0', gris: '#9b9b98',
};
export const COLORES_ROPA = {
  rosa: '#e86f9c', rojo: '#d9534f', bordo: '#8e2c3a', naranja: '#ee8a3c', amarillo: '#f2c84b', verde: '#4f9d5b',
  verde_oscuro: '#2f6b3a', turquesa: '#5fb3a5', celeste: '#7cc0e8', azul: '#3b6fc4', navy: '#22355e',
  violeta: '#8a63c4', lila: '#c3a6e0', marron: '#8a5a2b', beige: '#e3cfa6', gris: '#9aa0a8', negro: '#2c2c30',
  blanco: '#f7f6f2',
};
export const PELOS = ['calvo', 'corto', 'costado', 'rulos', 'entradas', 'cola', 'largo', 'melena', 'rodete', 'trenzas', 'flequillo', 'pelado_costados'];
export const ROPAS = ['remera', 'camisa', 'traje', 'vestido', 'pollera', 'buzo', 'cardigan', 'delantal', 'guardapolvo', 'uniforme', 'chomba'];
export const ACCESORIOS = ['anteojos', 'bigote', 'baston', 'cartera', 'mochila', 'gorra', 'aros', 'corbata_mono', 'maletin'];
export const EDADES = ['nino', 'joven', 'adulto', 'mayor'];
export const CARAS = ['neutral', 'contento', 'enojado', 'preocupado', 'canchero', 'decidido', 'sorprendido', 'triste'];
export const POSES = ['parado', 'cintura', 'festeja', 'encoge', 'cabeza', 'senala', 'telefono', 'sostiene', 'entrega', 'saluda', 'habla', 'piensa', 'brazos_cruzados', 'lee'];

/** Elenco fijo para que la IA elija sin inventar: cada uno se ve distinto de todos los demás. */
export const ELENCO = {
  abogado:  { nombre: 'El abogado', genero: 'hombre', edad: 'adulto', pelo: 'costado', color_pelo: 'rubio', ropa: 'traje', color_ropa: 'navy', color_detalle: 'celeste', accesorios: [] },
  lucia:    { nombre: 'Lucía', genero: 'mujer', edad: 'joven', pelo: 'cola', color_pelo: 'castano', ropa: 'remera', color_ropa: 'rosa', accesorios: ['aros'] },
  martin:   { nombre: 'Martín', genero: 'hombre', edad: 'joven', pelo: 'corto', color_pelo: 'castano', ropa: 'remera', color_ropa: 'turquesa', accesorios: [] },
  norma:    { nombre: 'Norma', genero: 'mujer', edad: 'mayor', pelo: 'rodete', color_pelo: 'canoso', ropa: 'cardigan', color_ropa: 'lila', accesorios: ['anteojos', 'cartera'] },
  carlos:   { nombre: 'Don Carlos', genero: 'hombre', edad: 'mayor', pelo: 'pelado_costados', color_pelo: 'canoso', ropa: 'chomba', color_ropa: 'beige', accesorios: ['bigote', 'baston'] },
  laura:    { nombre: 'Laura', genero: 'mujer', edad: 'adulto', pelo: 'melena', color_pelo: 'negro', ropa: 'camisa', color_ropa: 'blanco', color_detalle: 'navy', accesorios: ['anteojos'] },
  diego:    { nombre: 'Diego', genero: 'hombre', edad: 'adulto', pelo: 'entradas', color_pelo: 'negro', ropa: 'camisa', color_ropa: 'celeste', accesorios: ['maletin'] },
  sofi:     { nombre: 'Sofi', genero: 'mujer', edad: 'nino', pelo: 'trenzas', color_pelo: 'pelirrojo', ropa: 'vestido', color_ropa: 'amarillo', accesorios: [] },
  tomi:     { nombre: 'Tomi', genero: 'hombre', edad: 'nino', pelo: 'flequillo', color_pelo: 'rubio', ropa: 'buzo', color_ropa: 'rojo', accesorios: ['mochila'] },
  valeria:  { nombre: 'Valeria', genero: 'mujer', edad: 'adulto', pelo: 'largo', color_pelo: 'castano_claro', ropa: 'pollera', color_ropa: 'verde', color_detalle: 'blanco', accesorios: ['cartera'] },
  rodrigo:  { nombre: 'Rodrigo', genero: 'hombre', edad: 'joven', pelo: 'rulos', color_pelo: 'negro', ropa: 'buzo', color_ropa: 'gris', accesorios: ['gorra'] },
  empleado: { nombre: 'Empleado', genero: 'hombre', edad: 'adulto', pelo: 'corto', color_pelo: 'castano', ropa: 'delantal', color_ropa: 'verde_oscuro', color_detalle: 'blanco', accesorios: [] },
  cajera:   { nombre: 'Cajera', genero: 'mujer', edad: 'joven', pelo: 'cola', color_pelo: 'rubio', ropa: 'delantal', color_ropa: 'verde_oscuro', color_detalle: 'blanco', accesorios: [] },
  jefe:     { nombre: 'El jefe', genero: 'hombre', edad: 'adulto', pelo: 'calvo', color_pelo: 'negro', ropa: 'traje', color_ropa: 'gris', color_detalle: 'rojo', accesorios: ['bigote'] },
  medica:   { nombre: 'Médica', genero: 'mujer', edad: 'adulto', pelo: 'rodete', color_pelo: 'castano', ropa: 'guardapolvo', color_ropa: 'blanco', color_detalle: 'celeste', accesorios: ['anteojos'] },
  policia:  { nombre: 'Policía', genero: 'hombre', edad: 'adulto', pelo: 'corto', color_pelo: 'negro', ropa: 'uniforme', color_ropa: 'navy', accesorios: ['gorra'] },
};

// ---------------------------------------------------------------- cara
const ALIAS_CARA = { happy: 'contento', angry: 'enojado', worried: 'preocupado', smirk: 'canchero', determined: 'decidido' };
function cara(ctx, R, expr, gaze, blink, mujer) {
  expr = ALIAS_CARA[expr] || expr;
  const ex = 0.3 * R, ey = -0.04 * R, er = 0.085 * R, gx = gaze * 0.13 * R;
  const lw = Math.max(3, R * 0.06);
  ctx.lineCap = 'round';
  const ojo = (sx) => {
    const cx = sx * ex + gx;
    if (blink || expr === 'contento') {
      line(ctx, blink ? [[cx - er * 1.4, ey], [cx + er * 1.4, ey]] : [[cx - er * 1.4, ey + 3], [cx, ey - er * 1.1], [cx + er * 1.4, ey + 3]], lw);
    } else if (expr === 'canchero') {
      ellipse(ctx, sx * ex + gx * 0.5, ey, er * 2.2, er * 1.3, '#fff', INK, lw * 0.8);
      ellipse(ctx, sx * ex + gx * 1.3 + er * 0.6, ey + er * 0.25, er * 0.9, er * 0.9, INK);
      line(ctx, [[sx * ex + gx * 0.5 - er * 2.2, ey - er * 0.25], [sx * ex + gx * 0.5 + er * 2.2, ey - er * 0.25]], lw * 0.8);
    } else if (expr === 'sorprendido') {
      ellipse(ctx, cx, ey, er * 1.9, er * 2.1, '#fff', INK, lw * 0.8); ellipse(ctx, cx, ey, er * 0.8, er * 0.9, INK);
    } else ellipse(ctx, cx, ey, er, er * 1.15, INK);
    // pestañas
    if (mujer && !blink) {
      const ox = cx + sx * er * 1.1, oy = ey - er * 0.9;
      line(ctx, [[ox, oy], [ox + sx * er * 0.9, oy - er * 0.7]], lw * 0.75);
      line(ctx, [[ox - sx * er * 0.5, oy - er * 0.35], [ox - sx * er * 0.1, oy - er * 1.25]], lw * 0.75);
    }
  };
  ojo(-1); ojo(1);
  const by = ey - 0.28 * R, bw = 0.2 * R;
  const B = (x1, y1, x2, y2) => line(ctx, [[x1 + gx * 0.6, y1], [x2 + gx * 0.6, y2]], lw);
  if (expr === 'enojado') { B(-ex - bw, by - 0.06 * R, -ex + bw, by + 0.1 * R); B(ex - bw, by + 0.1 * R, ex + bw, by - 0.06 * R); }
  else if (expr === 'preocupado' || expr === 'triste') { B(-ex - bw, by + 0.06 * R, -ex + bw, by - 0.08 * R); B(ex - bw, by - 0.08 * R, ex + bw, by + 0.06 * R); }
  else if (expr === 'canchero') { B(-ex - bw, by - 0.02 * R, -ex + bw, by + 0.1 * R); B(ex - bw, by + 0.1 * R, ex + bw, by - 0.06 * R); }
  else if (expr === 'contento') { B(-ex - bw, by - 0.04 * R, -ex + bw, by - 0.1 * R); B(ex - bw, by - 0.1 * R, ex + bw, by - 0.04 * R); }
  else if (expr === 'decidido') { B(-ex - bw, by + 0.02 * R, -ex + bw, by + 0.06 * R); B(ex - bw, by + 0.06 * R, ex + bw, by + 0.02 * R); }
  else if (expr === 'sorprendido') { B(-ex - bw, by - 0.12 * R, -ex + bw, by - 0.16 * R); B(ex - bw, by - 0.16 * R, ex + bw, by - 0.12 * R); }
  else {
    ctx.lineWidth = lw; ctx.strokeStyle = INK;
    ctx.beginPath(); ctx.arc(-ex + gx * 0.6, by + 0.12 * R, bw, Math.PI * 1.2, Math.PI * 1.8); ctx.stroke();
    ctx.beginPath(); ctx.arc(ex + gx * 0.6, by + 0.12 * R, bw, Math.PI * 1.2, Math.PI * 1.8); ctx.stroke();
  }
  const my = 0.38 * R, mx = gx * 0.7;
  ctx.beginPath(); ctx.lineWidth = lw; ctx.strokeStyle = INK;
  if (expr === 'canchero') { ctx.moveTo(mx - 0.28 * R, my - 0.02 * R); ctx.quadraticCurveTo(mx + 0.02 * R, my + 0.2 * R, mx + 0.32 * R, my - 0.12 * R); ctx.stroke(); }
  else if (expr === 'contento') { ctx.moveTo(mx - 0.26 * R, my - 0.06 * R); ctx.quadraticCurveTo(mx, my + 0.3 * R, mx + 0.26 * R, my - 0.06 * R); ctx.closePath(); ctx.fillStyle = '#7a2f2a'; ctx.fill(); ctx.stroke(); }
  else if (expr === 'enojado') { ctx.moveTo(mx - 0.2 * R, my + 0.08 * R); ctx.quadraticCurveTo(mx, my - 0.1 * R, mx + 0.2 * R, my + 0.08 * R); ctx.stroke(); }
  else if (expr === 'triste') { ctx.moveTo(mx - 0.2 * R, my + 0.1 * R); ctx.quadraticCurveTo(mx, my - 0.08 * R, mx + 0.2 * R, my + 0.1 * R); ctx.stroke(); ellipse(ctx, ex + gx + 0.02 * R, ey + 0.2 * R, 0.05 * R, 0.08 * R, '#7cc0e8', INK, lw * 0.5); }
  else if (expr === 'preocupado') { ctx.moveTo(mx - 0.16 * R, my + 0.04 * R); ctx.quadraticCurveTo(mx - 0.06 * R, my - 0.04 * R, mx, my + 0.02 * R); ctx.quadraticCurveTo(mx + 0.08 * R, my + 0.08 * R, mx + 0.16 * R, my); ctx.stroke(); }
  else if (expr === 'decidido') { ctx.moveTo(mx - 0.16 * R, my); ctx.lineTo(mx + 0.16 * R, my); ctx.stroke(); }
  else if (expr === 'sorprendido') { ellipse(ctx, mx, my + 0.02 * R, 0.1 * R, 0.13 * R, '#7a2f2a', INK, lw); }
  else { ctx.moveTo(mx - 0.13 * R, my + 0.03 * R); ctx.quadraticCurveTo(mx, my - 0.05 * R, mx + 0.13 * R, my + 0.03 * R); ctx.stroke(); }
}

// ---------------------------------------------------------------- pelo
/** Lo que va detrás de la cabeza (pelo largo, cola, trenzas). */
function peloAtras(ctx, R, p, col, dir, s) {
  const lw = 4 * s;
  if (p === 'largo') { rrect(ctx, -R * 1.12, -R * 0.7, R * 2.24, R * 1.95, R * 0.5, col, INK, lw); }
  if (p === 'melena') { rrect(ctx, -R * 1.1, -R * 0.6, R * 2.2, R * 1.25, R * 0.42, col, INK, lw); }
  if (p === 'cola') {
    ctx.save(); ctx.translate(-dir * R * 0.95, -R * 0.35); ctx.rotate(dir * 0.5);
    ellipse(ctx, -dir * R * 0.2, R * 0.45, R * 0.3, R * 0.62, col, INK, lw); ctx.restore();
    ellipse(ctx, -dir * R * 0.9, -R * 0.38, R * 0.13, R * 0.13, '#e86f9c', INK, lw * 0.6);
  }
  if (p === 'trenzas') {
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) ellipse(ctx, sx * R * 0.98, R * 0.1 + i * R * 0.3, R * 0.17, R * 0.19, col, INK, lw * 0.8);
  }
}
/** Lo que va encima de la cabeza. */
function peloArriba(ctx, R, p, col, dir, s) {
  const lw = 4 * s;
  const casquete = (bajo = -0.42, lado = 0) => {
    ctx.beginPath(); ctx.arc(0, 0, R + 2 * s, Math.PI * 1.04, Math.PI * 1.96);
    ctx.quadraticCurveTo(R * 0.55, R * (bajo - 0.08), R * 0.1 + lado, R * bajo);
    ctx.quadraticCurveTo(-R * 0.5, R * (bajo + 0.06), -R - 2 * s, -R * 0.12);
    ctx.closePath(); ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.stroke();
  };
  switch (p) {
    case 'corto': casquete(-0.5); break;
    case 'flequillo': casquete(-0.3); for (let i = -2; i <= 2; i++) line(ctx, [[i * R * 0.22, -R * 0.62], [i * R * 0.22 + R * 0.05, -R * 0.36]], lw * 0.6); break;
    case 'costado': {
      casquete(-0.52);
      ctx.beginPath(); ctx.moveTo(-dir * R * 0.15, -R * 1.02); ctx.quadraticCurveTo(dir * R * 0.7, -R * 1.18, dir * R * 1.02, -R * 0.45);
      ctx.quadraticCurveTo(dir * R * 0.6, -R * 0.78, -dir * R * 0.15, -R * 0.82); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.stroke();
      break;
    }
    case 'entradas': {
      ctx.beginPath(); ctx.arc(0, 0, R + 2 * s, Math.PI * 1.08, Math.PI * 1.92);
      ctx.quadraticCurveTo(R * 0.55, -R * 0.55, R * 0.25, -R * 0.78); ctx.quadraticCurveTo(0, -R * 0.62, -R * 0.25, -R * 0.78);
      ctx.quadraticCurveTo(-R * 0.55, -R * 0.55, -R - 2 * s, -R * 0.25); ctx.closePath();
      ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.stroke();
      break;
    }
    case 'rulos': {
      for (let i = 0; i <= 8; i++) { const a = Math.PI * (1.0 + i / 8); ellipse(ctx, Math.cos(a) * R * 0.92, Math.sin(a) * R * 0.92 + R * 0.05, R * 0.3, R * 0.3, col, INK, lw * 0.8); }
      ellipse(ctx, 0, -R * 0.75, R * 0.6, R * 0.32, col);
      break;
    }
    case 'pelado_costados': {
      for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sx * R * 0.9, -R * 0.12, R * 0.22, R * 0.36, sx * 0.25, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = lw * 0.8; ctx.stroke(); }
      line(ctx, [[-R * 0.35, -R * 0.78], [-R * 0.15, -R * 0.84]], lw * 0.5, 'rgba(22,24,27,.35)');
      break;
    }
    case 'calvo': line(ctx, [[-R * 0.45, -R * 0.72], [-R * 0.2, -R * 0.84]], lw * 0.9, 'rgba(255,255,255,.9)'); break;
    case 'cola': case 'trenzas': casquete(-0.5); break;
    case 'largo': case 'melena': {
      ctx.beginPath(); ctx.arc(0, 0, R + 3 * s, Math.PI * 1.0, Math.PI * 2.0);
      ctx.quadraticCurveTo(R * 0.8, -R * 0.55, dir * R * 0.05, -R * 0.62); ctx.quadraticCurveTo(-R * 0.8, -R * 0.4, -R - 3 * s, 0);
      ctx.closePath(); ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.stroke();
      break;
    }
    case 'rodete': casquete(-0.55); ellipse(ctx, 0, -R * 1.12, R * 0.34, R * 0.28, col, INK, lw); break;
  }
}

// ---------------------------------------------------------------- brazos y piernas
function limb(ctx, sx, sy, a1, a2, L1, L2, lw, col = INK) {
  const ex = sx + L1 * Math.sin(a1), ey = sy + L1 * Math.cos(a1);
  const hx = ex + L2 * Math.sin(a1 + a2), hy = ey + L2 * Math.cos(a1 + a2);
  line(ctx, [[sx, sy], [ex, ey], [hx, hy]], lw, col);
  return [hx, hy, a1 + a2];
}

/** Ángulos [hombro, codo] de cada brazo por pose; el brazo «R» es el que queda del lado al que mira. */
function brazosDePose(pose, dir, T, ph) {
  const d = dir;
  const espejo = ([a, b]) => [-a, -b];
  let adelante = [0.2, -0.1], atras = [-0.2, 0.1];
  switch (pose) {
    case 'cintura': adelante = [0.95, -2.2]; atras = [-0.95, 2.2]; break;
    case 'festeja': adelante = [2.6, -0.25 + 0.15 * Math.sin(T * 9 + ph)]; atras = [-2.6, 0.25 - 0.15 * Math.sin(T * 9 + ph)]; break;
    case 'encoge': adelante = [0.55, 1.45]; atras = [-0.55, -1.45]; break;
    case 'cabeza': adelante = [2.55, 1.2]; atras = [-0.25, 0.1]; break;
    case 'senala': adelante = [1.75, 0.1]; atras = [-0.2, 0.15]; break;
    case 'telefono': adelante = [2.0, 2.05]; atras = [-0.2, 0.1]; break;
    case 'sostiene': adelante = [0.5, 1.7]; atras = [-0.2, 0.1]; break;
    case 'lee': adelante = [0.5, 1.7]; atras = [-0.5, -1.7]; break;
    case 'entrega': adelante = [1.45, 0.05]; atras = [-0.2, 0.1]; break;
    case 'saluda': adelante = [2.75, 0.35 + 0.35 * Math.sin(T * 8 + ph)]; atras = [-0.2, 0.1]; break;
    case 'habla': adelante = [0.8 + 0.25 * Math.sin(T * 4 + ph), 1.1 + 0.3 * Math.sin(T * 5 + ph)]; atras = [-0.25, 0.1]; break;
    case 'piensa': adelante = [1.3, -3.5]; atras = [-0.3, 2.2]; break;
    case 'brazos_cruzados': adelante = [0.3, -2.6]; atras = [-0.3, 2.6]; break;
  }
  if (d < 0) return { R: espejo(atras), L: espejo(adelante), adelanteEsR: false };
  return { R: adelante, L: atras, adelanteEsR: true };
}

// ---------------------------------------------------------------- persona
/**
 * Dibuja una persona.
 * o: { x, pies, s, dir (1 mira a la derecha, -1 a la izquierda), cara, pose, camina (fase|null), t, parpadeo,
 *      genero, edad, pelo, color_pelo, ropa, color_ropa, color_detalle, accesorios[], tieneAdelante(fn), mirada }
 * Devuelve dónde quedó la mano de adelante y la cabeza (para globos y objetos en la mano).
 */
export function persona(ctx, o) {
  const dir = o.dir ?? 1;
  const edad = o.edad || 'adulto';
  const mujer = o.genero === 'mujer';
  const acc = new Set(o.accesorios || []);
  const kEdad = { nino: 0.7, joven: 1, adulto: 1, mayor: 0.95 }[edad] ?? 1;
  const s = (o.s ?? 1.2) * kEdad;
  const R = 70 * s * (edad === 'nino' ? 1.22 : 1);
  const lw = 6.5 * s;
  const colPelo = COLORES_PELO[o.color_pelo] || o.color_pelo || COLORES_PELO.castano;
  const colRopa = COLORES_ROPA[o.color_ropa] || o.color_ropa || COLORES_ROPA.blanco;
  const colDet = COLORES_ROPA[o.color_detalle] || o.color_detalle || '#ffffff';
  const T = o.t ?? 0, ph = (o.x ?? 0) * 0.013;
  let bob = 0, legA = [0.06, 0], legB = [-0.06, 0];
  let { R: armR, L: armL } = brazosDePose(o.pose || 'parado', dir, T, ph);
  if (o.camina != null) {
    const p = o.camina; bob = -Math.abs(Math.sin(p)) * 7 * s;
    legA = [0.42 * Math.sin(p) * dir, Math.max(0, -Math.cos(p)) * -0.5 * dir];
    legB = [-0.42 * Math.sin(p) * dir, Math.max(0, Math.cos(p)) * -0.5 * dir];
    if (!o.pose || o.pose === 'parado') { armL = [-0.15 + 0.35 * Math.sin(p), 0.25]; armR = [0.15 - 0.35 * Math.sin(p), -0.25]; }
  } else bob = Math.sin(T * 2.2 + ph * 70) * 1.5 * s;
  const corva = edad === 'mayor' ? 1 : 0;
  const feet = o.pies + bob, x = o.x;
  const legL = (edad === 'nino' ? 74 : 92) * s;
  const hipY = feet - legL * 1.9;
  const torsoH = (edad === 'nino' ? 100 : 120) * s;
  const neckY = hipY - torsoH;
  const headX = x + corva * dir * 10 * s;
  const headY = neckY - R * 0.92 + corva * 6 * s;

  if (!o.sinSombra) ellipse(ctx, x, o.pies + 4 * s, 95 * s, 14 * s, 'rgba(40,50,40,.18)');

  // mochila detrás
  if (acc.has('mochila')) rrect(ctx, x - dir * 62 * s - 26 * s, neckY + 18 * s, 52 * s, 92 * s, 14 * s, '#c0573e', INK, 4 * s);

  // piernas (zapatos)
  const zap = edad === 'mayor' ? '#5a3b26' : INK;
  const drawLeg = (hx, la) => { const [fx, fy] = limb(ctx, hx, hipY, la[0], la[1], legL, legL, lw); ellipse(ctx, fx + 12 * s * dir, fy + 2 * s, 24 * s, 11 * s, zap); };
  drawLeg(x - 16 * s, legA); drawLeg(x + 16 * s, legB);

  // torso
  const tw = (mujer ? 42 : 46) * s * (edad === 'adulto' && !mujer ? 1.06 : 1);
  const largoRopa = ['vestido', 'guardapolvo'].includes(o.ropa);
  const torso = (fill, abajo = hipY + 6 * s) => {
    ctx.beginPath();
    ctx.moveTo(x - tw * 0.8, neckY + 6 * s);
    if (mujer) ctx.quadraticCurveTo(x - tw * 0.6, hipY - 50 * s, x - tw * 0.95, abajo);
    else ctx.quadraticCurveTo(x - tw * 1.05, hipY - 40 * s, x - tw, abajo);
    ctx.lineTo(x + (mujer ? tw * 0.95 : tw), abajo);
    if (mujer) ctx.quadraticCurveTo(x + tw * 0.6, hipY - 50 * s, x + tw * 0.8, neckY + 6 * s);
    else ctx.quadraticCurveTo(x + tw * 1.05, hipY - 40 * s, x + tw * 0.8, neckY + 6 * s);
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 5 * s; ctx.stroke();
  };
  const falda = (fill, largo) => poly(ctx, [[x - tw * 0.95, hipY - 4 * s], [x + tw * 0.95, hipY - 4 * s], [x + tw * 1.55, hipY + largo], [x - tw * 1.55, hipY + largo]], fill, INK, 5 * s);
  const ropa = o.ropa || 'remera';
  if (ropa === 'vestido') { falda(colRopa, legL * 0.95); torso(colRopa); }
  else if (ropa === 'pollera') { falda(colRopa, legL * 0.9); torso(colDet); }
  else if (ropa === 'guardapolvo') { falda(colRopa, legL * 1.0); torso(colRopa); line(ctx, [[x, neckY + 30 * s], [x, hipY + legL * 0.95]], 3 * s); rrect(ctx, x + dir * 14 * s, neckY + 50 * s, 22 * s, 20 * s, 3 * s, null, INK, 3 * s); }
  else if (ropa === 'traje') torso(colRopa);
  else torso(colRopa);

  // detalles de la ropa
  if (ropa === 'traje') {
    poly(ctx, [[x - 15 * s, neckY + 6 * s], [x, neckY + 58 * s], [x + 15 * s, neckY + 6 * s]], '#ffffff', INK, 2.5 * s);
    poly(ctx, [[x - 5 * s, neckY + 12 * s], [x + 5 * s, neckY + 12 * s], [x + 7 * s, neckY + 48 * s], [x, neckY + 58 * s], [x - 7 * s, neckY + 48 * s]], colDet, INK, 2 * s);
    line(ctx, [[x - 15 * s, neckY + 6 * s], [x - 4 * s, neckY + 70 * s]], 3 * s, 'rgba(0,0,0,.35)');
    line(ctx, [[x + 15 * s, neckY + 6 * s], [x + 4 * s, neckY + 70 * s]], 3 * s, 'rgba(0,0,0,.35)');
  }
  if (ropa === 'camisa' || ropa === 'chomba') {
    poly(ctx, [[x - 18 * s, neckY + 6 * s], [x - 3 * s, neckY + 24 * s], [x - 2 * s, neckY + 6 * s]], ropa === 'chomba' ? colRopa : '#ffffff', INK, 2.5 * s);
    poly(ctx, [[x + 18 * s, neckY + 6 * s], [x + 3 * s, neckY + 24 * s], [x + 2 * s, neckY + 6 * s]], ropa === 'chomba' ? colRopa : '#ffffff', INK, 2.5 * s);
    const n = ropa === 'chomba' ? 2 : 4;
    for (let i = 0; i < n; i++) ellipse(ctx, x, neckY + 34 * s + i * 22 * s, 3 * s, 3 * s, INK);
    if (o.color_detalle && ropa === 'camisa' && !mujer) poly(ctx, [[x - 5 * s, neckY + 14 * s], [x + 5 * s, neckY + 14 * s], [x + 7 * s, neckY + 56 * s], [x, neckY + 66 * s], [x - 7 * s, neckY + 56 * s]], colDet, INK, 2 * s);
  }
  if (ropa === 'remera') { ctx.beginPath(); ctx.arc(x, neckY + 6 * s, 14 * s, 0.1, Math.PI - 0.1); ctx.strokeStyle = INK; ctx.lineWidth = 3 * s; ctx.stroke(); }
  if (ropa === 'buzo') {
    rrect(ctx, x - 26 * s, neckY - 2 * s, 52 * s, 22 * s, 10 * s, colRopa, INK, 3.5 * s);
    rrect(ctx, x - 24 * s, hipY - 50 * s, 48 * s, 30 * s, 8 * s, null, INK, 3 * s);
    line(ctx, [[x - 8 * s, neckY + 16 * s], [x - 9 * s, neckY + 46 * s]], 2.5 * s); line(ctx, [[x + 8 * s, neckY + 16 * s], [x + 9 * s, neckY + 46 * s]], 2.5 * s);
  }
  if (ropa === 'cardigan') {
    poly(ctx, [[x - 10 * s, neckY + 6 * s], [x + 10 * s, neckY + 6 * s], [x + 6 * s, hipY + 4 * s], [x - 6 * s, hipY + 4 * s]], '#ffffff', INK, 2.5 * s);
    for (let i = 0; i < 3; i++) ellipse(ctx, x - 13 * s, neckY + 40 * s + i * 24 * s, 3.5 * s, 3.5 * s, INK);
  }
  if (ropa === 'delantal') {
    rrect(ctx, x - tw * 0.6, neckY + 34 * s, tw * 1.2, hipY - neckY - 10 * s, 6 * s, colDet, INK, 3 * s);
    rrect(ctx, x + dir * 4 * s - 16 * s, neckY + 50 * s, 32 * s, 13 * s, 3 * s, '#ffffff', INK, 2 * s);
  }
  if (ropa === 'uniforme') {
    line(ctx, [[x - tw * 0.95, hipY - 14 * s], [x + tw * 0.95, hipY - 14 * s]], 8 * s, '#1a1a1a');
    poly(ctx, [[x + dir * 22 * s, neckY + 34 * s], [x + dir * 32 * s, neckY + 40 * s], [x + dir * 22 * s, neckY + 56 * s], [x + dir * 12 * s, neckY + 40 * s]], '#f2c84b', INK, 2 * s);
  }
  if (acc.has('corbata_mono')) poly(ctx, [[x, neckY + 10 * s], [x - 14 * s, neckY + 2 * s], [x - 14 * s, neckY + 18 * s]], colDet, INK, 2 * s), poly(ctx, [[x, neckY + 10 * s], [x + 14 * s, neckY + 2 * s], [x + 14 * s, neckY + 18 * s]], colDet, INK, 2 * s);

  // cartera colgada del hombro de atrás
  if (acc.has('cartera')) {
    const bx = x - dir * tw * 1.05;
    line(ctx, [[x + dir * tw * 0.4, neckY + 8 * s], [bx, hipY - 30 * s]], 3 * s);
    rrect(ctx, bx - 22 * s, hipY - 34 * s, 44 * s, 34 * s, 8 * s, colRopa === COLORES_ROPA.marron ? '#5a3b26' : '#8a5a2b', INK, 3.5 * s);
  }

  // brazos (mangas largas: el brazo del color de la ropa en el traje, buzo, cardigan y guardapolvo)
  const manga = ['traje', 'buzo', 'cardigan', 'guardapolvo', 'uniforme'].includes(ropa) ? colRopa : null;
  const shY = neckY + 26 * s;
  const brazo = (sx, a) => {
    if (manga) {
      const ex = sx + 78 * s * Math.sin(a[0]), ey = shY + 78 * s * Math.cos(a[0]);
      line(ctx, [[sx, shY], [ex, ey]], lw * 2.4, INK); line(ctx, [[sx, shY], [ex, ey]], lw * 1.6, manga);
      const fx = ex + 50 * s * Math.sin(a[0] + a[1]), fy = ey + 50 * s * Math.cos(a[0] + a[1]);
      line(ctx, [[ex, ey], [fx, fy]], lw * 2.4, INK); line(ctx, [[ex, ey], [fx, fy]], lw * 1.6, manga);
    }
    const r = limb(ctx, sx, shY, a[0], a[1], 78 * s, 74 * s, lw);
    ellipse(ctx, r[0], r[1], 12 * s, 15 * s, INK, null, 0, -r[2]);
    return r;
  };
  const manoL = brazo(x - tw * 0.82, armL);
  const manoR = brazo(x + tw * 0.82, armR);
  const manoAdelante = dir > 0 ? manoR : manoL;
  const manoAtras = dir > 0 ? manoL : manoR;

  // bastón en la mano de atrás
  if (acc.has('baston')) { line(ctx, [[manoAtras[0], manoAtras[1] - 6 * s], [manoAtras[0] - dir * 6 * s, o.pies + 2 * s]], 6 * s, '#5a3b26'); ctx.beginPath(); ctx.arc(manoAtras[0] + dir * 10 * s, manoAtras[1] - 6 * s, 10 * s, Math.PI, 0, dir < 0); ctx.strokeStyle = '#5a3b26'; ctx.lineWidth = 6 * s; ctx.stroke(); }
  // maletín
  if (acc.has('maletin')) rrect(ctx, manoAtras[0] - 30 * s, manoAtras[1] + 4 * s, 60 * s, 44 * s, 6 * s, '#5a3b26', INK, 3.5 * s);

  // cuello y cabeza
  line(ctx, [[x, neckY + 8 * s], [headX, headY + R * 0.9]], lw);
  ctx.save(); ctx.translate(headX, headY);
  peloAtras(ctx, R, o.pelo, colPelo, dir, s);
  ellipse(ctx, 0, 0, R, R, '#ffffff', INK, 6 * s);
  ctx.save(); ctx.beginPath(); ctx.arc(0, 0, R - 3 * s, 0, Math.PI * 2); ctx.clip(); ellipse(ctx, R * 0.25 * dir, R * 0.75, R * 1.1, R * 0.5, 'rgba(160,170,185,.18)'); ctx.restore();
  if (acc.has('barba')) {
    ctx.beginPath(); ctx.arc(0, 0, R - 1 * s, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.quadraticCurveTo(-R * 0.4, R * 0.58, 0, R * 0.56); ctx.quadraticCurveTo(R * 0.4, R * 0.58, Math.cos(0.12 * Math.PI) * (R - 1 * s), Math.sin(0.12 * Math.PI) * (R - 1 * s));
    ctx.closePath(); ctx.fillStyle = colPelo; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 3.5 * s; ctx.stroke();
  }
  if (edad === 'mayor') {
    line(ctx, [[-R * 0.28, -R * 0.52], [R * 0.28, -R * 0.52]], 2.5 * s, 'rgba(22,24,27,.45)');
    line(ctx, [[-R * 0.2, -R * 0.62], [R * 0.2, -R * 0.62]], 2.5 * s, 'rgba(22,24,27,.35)');
  }
  cara(ctx, R, o.cara || 'neutral', o.mirada ?? dir * 0.6, o.parpadeo, mujer);
  if (acc.has('bigote') || acc.has('barba')) {
    ctx.beginPath(); ctx.moveTo(-R * 0.3, R * 0.33); ctx.quadraticCurveTo(-R * 0.15, R * 0.14, 0, R * 0.24); ctx.quadraticCurveTo(R * 0.15, R * 0.14, R * 0.3, R * 0.33);
    ctx.quadraticCurveTo(0, R * 0.3, -R * 0.3, R * 0.33); ctx.fillStyle = colPelo; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 3 * s; ctx.stroke();
  }
  if (acc.has('anteojos')) {
    const g = (o.mirada ?? dir * 0.6) * 0.13 * R;
    for (const sx of [-1, 1]) ellipse(ctx, sx * 0.3 * R + g, -0.04 * R, 0.2 * R, 0.17 * R, 'rgba(200,230,250,.25)', INK, 4 * s);
    line(ctx, [[-0.1 * R + g, -0.06 * R], [0.1 * R + g, -0.06 * R]], 3.5 * s);
  }
  if (acc.has('aros')) for (const sx of [-1, 1]) ellipse(ctx, sx * R * 0.98, R * 0.3, 6 * s, 6 * s, '#f2c84b', INK, 2.5 * s);
  peloArriba(ctx, R, o.pelo, colPelo, dir, s);
  if (acc.has('gorra')) {
    const cg = o.ropa === 'uniforme' ? COLORES_ROPA.navy : colDet === '#ffffff' ? '#d9534f' : colDet;
    ctx.beginPath(); ctx.arc(0, -R * 0.35, R * 0.92, Math.PI, 0); ctx.closePath(); ctx.fillStyle = cg; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 4 * s; ctx.stroke();
    ellipse(ctx, dir * R * 0.85, -R * 0.38, R * 0.55, R * 0.12, cg, INK, 4 * s);
    if (o.ropa === 'uniforme') ellipse(ctx, 0, -R * 0.75, R * 0.14, R * 0.14, '#f2c84b', INK, 2 * s);
  }
  ctx.restore();
  return { cabeza: [headX, headY], R, mano: manoAdelante, manoAtras };
}

export const parpadeoEn = (t, semilla) => ((t + semilla * 1.7) % 3.3) < 0.12;
