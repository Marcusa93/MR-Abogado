// Universo stickman: fondos, objetos, carteles y el armado de cada cuadro a partir del JSON de la pieza.
// La IA no escribe código: elige de estas listas cerradas (FONDOS, OBJETOS) y el dibujo se arma solo.
import {
  W, H, INK, clamp, lerp, smooth, backOut, popScale, ellipse, rrect, line, poly, text, wrapText, fitText,
  persona, ELENCO, parpadeoEn,
} from './dibujo.mjs';

export const PISO = 800;          // línea del piso en los interiores
export const PIES = 1075;         // dónde apoyan los pies por defecto
const AMARILLO = '#f6c445', ROJO = '#e0564f', VERDE = '#3f9a55', CELESTE = '#75b7e6', NAVY = '#22396b';
export const COLORES_TEXTO = { amarillo: AMARILLO, rojo: ROJO, verde: VERDE, celeste: CELESTE, blanco: '#ffffff', navy: NAVY, negro: INK };
const col = (c, d) => COLORES_TEXTO[c] || c || d;

// ---------------------------------------------------------------- fondos
function ventana(ctx, x, y, w, h) { rrect(ctx, x, y, w, h, 8, '#bfe0ef', INK, 6); line(ctx, [[x + w / 2, y], [x + w / 2, y + h]], 5); line(ctx, [[x, y + h / 2], [x + w, y + h / 2]], 5); }
function pared(ctx, color = '#efe4d0') { ctx.fillStyle = color; ctx.fillRect(0, 0, W, H); ctx.fillStyle = 'rgba(0,0,0,.035)'; ctx.fillRect(0, 0, W, 150); }
function pisoMadera(ctx) {
  ctx.fillStyle = '#b07a45'; ctx.fillRect(0, PISO, W, H - PISO); line(ctx, [[0, PISO], [W, PISO]], 5);
  for (let x = -100; x < W + 100; x += 120) line(ctx, [[x, PISO], [x - 80, H]], 2, 'rgba(70,40,10,.25)');
}
function pisoBaldosa(ctx, c = '#d9d4c8') {
  ctx.fillStyle = c; ctx.fillRect(0, PISO, W, H - PISO); line(ctx, [[0, PISO], [W, PISO]], 5);
  for (let y = PISO + 60; y < H; y += 80) line(ctx, [[0, y], [W, y]], 2, 'rgba(0,0,0,.08)');
}
function cielo(ctx) { const g = ctx.createLinearGradient(0, 0, 0, 800); g.addColorStop(0, '#9fd3f0'); g.addColorStop(1, '#e3f2fa'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
function vereda(ctx) { ctx.fillStyle = '#cfcac0'; ctx.fillRect(0, 880, W, H - 880); line(ctx, [[0, 880], [W, 880]], 5); for (let x = 0; x < W; x += 140) line(ctx, [[x, 880], [x - 40, H]], 2, 'rgba(0,0,0,.1)'); }
function biblioteca(ctx, x, y) {
  const c = ['#7b2d26', NAVY, '#2f6b3a', '#7b2d26', NAVY];
  for (let i = 0; i < 4; i++) rrect(ctx, x + 10 + i * 48, y - 170 + i * 8, 36, 170 - i * 8, 4, c[i], INK, 4);
  rrect(ctx, x - 10, y, 230, 20, 4, '#8a5a2b', INK, 4);
}
function cartelOficina(ctx, x, y, l1, l2, w = 280) {
  rrect(ctx, x - w / 2, y, w, 110, 10, NAVY, INK, 6);
  fitText(ctx, l1, x, y + 40, 30, w - 30, '#fff', null);
  if (l2) fitText(ctx, l2, x, y + 80, 22, w - 30, AMARILLO, null);
}
function gondola(ctx, y, semilla) {
  const cs = ['#d9534f', '#3f9a55', '#3b6fc4', '#f2c84b', '#e86f9c', '#5fb3a5'];
  rrect(ctx, 0, y + 150, W, 16, 3, '#9aa0a8', INK, 4);
  let k = semilla;
  for (let x = 8; x < W - 30; x += 46) { k = (k * 16807) % 2147483647; const h = 90 + (k % 50); rrect(ctx, x, y + 150 - h, 38, h, 5, cs[k % cs.length], INK, 3); }
}

export const FONDOS = {
  casa(ctx, T) {
    pared(ctx); ventana(ctx, 400, 300, 240, 260);
    rrect(ctx, 60, 380, 150, 420, 6, '#8a5a2b', INK, 6); ellipse(ctx, 185, 600, 9, 9, AMARILLO, INK, 3);
    pisoMadera(ctx);
    poly(ctx, [[140, 920], [600, 920], [680, 1180], [60, 1180]], '#a8343a', INK, 4);
    rrect(ctx, 270, 720, 60, 80, 8, '#c0573e', INK, 4); for (let i = -2; i <= 2; i++) ellipse(ctx, 300 + i * 18, 690 + Math.abs(i) * 8 + Math.sin(T * 2 + i) * 2, 16, 34, '#5f9a4a', INK, 3, i * 0.35);
  },
  estudio(ctx, T, o) {
    pared(ctx); ventana(ctx, 430, 340, 220, 250);
    cartelOficina(ctx, 200, 330, o.cartel || 'ESTUDIO', o.cartel2 ?? 'JURÍDICO', 260);
    biblioteca(ctx, 80, 600);
    pisoMadera(ctx);
  },
  super(ctx, T, o) {
    pared(ctx, '#eef1ec');
    rrect(ctx, 10, 92, W - 20, 64, 8, '#2f7a45', INK, 5); text(ctx, o.cartel || 'SÚPER', W / 2, 125, 34, '#fff', null);
    for (let i = 0; i < 4; i++) gondola(ctx, 175 + i * 155, 7 + i * 13);
    pisoBaldosa(ctx, '#ddd6c6');
  },
  caja(ctx, T, o) {
    FONDOS.super(ctx, T, o); ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(0, 150, W, PISO - 150);
  },
  comercio(ctx, T, o) {
    cielo(ctx); vereda(ctx);
    rrect(ctx, 40, 340, 640, 560, 6, '#f1ece2', INK, 6);
    rrect(ctx, 20, 270, 680, 90, 8, '#c8382f', INK, 6); fitText(ctx, o.cartel || 'COMERCIO', W / 2, 316, 40, 620, '#fff', null);
    rrect(ctx, 110, 470, 330, 410, 6, '#bfe0ef', INK, 6); line(ctx, [[275, 470], [275, 880]], 5);
    rrect(ctx, 490, 470, 150, 410, 6, '#8a5a2b', INK, 6);
  },
  reparticion(ctx, T, o) {
    cielo(ctx); vereda(ctx);
    rrect(ctx, 60, 320, 600, 580, 6, '#f4f1ea', INK, 6);
    rrect(ctx, 40, 260, 640, 90, 8, NAVY, INK, 6); fitText(ctx, o.cartel || 'DEFENSA DEL CONSUMIDOR', W / 2, 305, 32, 600, '#fff', null);
    if (o.cartel2 !== '') fitText(ctx, o.cartel2 || 'TUCUMÁN', W / 2, 400, 30, 500, NAVY, null);
    rrect(ctx, 110, 480, 110, 110, 4, '#bfe0ef', INK, 5); rrect(ctx, 500, 480, 110, 110, 4, '#bfe0ef', INK, 5);
    rrect(ctx, 290, 620, 140, 280, 6, '#8a5a2b', INK, 6);
  },
  juzgado(ctx, T, o) {
    cielo(ctx); vereda(ctx);
    poly(ctx, [[60, 330], [360, 200], [660, 330]], '#e8e2d4', INK, 6);
    rrect(ctx, 60, 330, 600, 40, 4, '#e8e2d4', INK, 6);
    for (let i = 0; i < 5; i++) rrect(ctx, 95 + i * 115, 370, 50, 470, 4, '#f4f1ea', INK, 5);
    rrect(ctx, 40, 840, 640, 40, 4, '#d8d0bd', INK, 6);
    fitText(ctx, o.cartel || 'TRIBUNALES', W / 2, 290, 30, 220, NAVY, null);
  },
  banco(ctx, T, o) {
    cielo(ctx); vereda(ctx);
    rrect(ctx, 60, 330, 600, 570, 6, '#eef1f4', INK, 6);
    rrect(ctx, 40, 260, 640, 90, 8, '#2c5aa0', INK, 6); fitText(ctx, o.cartel || 'BANCO', W / 2, 305, 40, 600, '#fff', null);
    rrect(ctx, 260, 560, 200, 340, 6, '#bfe0ef', INK, 6); line(ctx, [[360, 560], [360, 900]], 5);
    rrect(ctx, 100, 480, 110, 130, 4, '#bfe0ef', INK, 5); rrect(ctx, 510, 480, 110, 130, 4, '#bfe0ef', INK, 5);
  },
  mesa_entradas(ctx, T, o) {
    pared(ctx, '#ece6d6'); ventana(ctx, 450, 260, 200, 230);
    rrect(ctx, 30, 190, 330, 70, 8, NAVY, INK, 5); fitText(ctx, o.cartel || 'MESA DE ENTRADAS', 195, 226, 26, 300, '#fff', null);
    pisoBaldosa(ctx);
  },
  oficina(ctx, T, o) {
    pared(ctx, '#e9eef2'); ventana(ctx, 430, 240, 230, 260);
    if (o.cartel) { rrect(ctx, 40, 200, 320, 80, 8, '#3b6fc4', INK, 5); fitText(ctx, o.cartel, 200, 240, 30, 290, '#fff', null); }
    pisoBaldosa(ctx, '#c9cdd3');
    rrect(ctx, 60, 690, 300, 26, 4, '#8a5a2b', INK, 5); line(ctx, [[85, 716], [85, PISO + 40]], 8); line(ctx, [[335, 716], [335, PISO + 40]], 8);
    rrect(ctx, 130, 570, 150, 100, 6, '#2c2c30', INK, 5); rrect(ctx, 142, 582, 126, 76, 4, '#8fc8ec'); line(ctx, [[205, 670], [205, 690]], 8);
  },
  calle(ctx, T) {
    cielo(ctx);
    const ed = [['#e7c9a9', 40, 380, 180], ['#c9d7e8', 240, 300, 200], ['#e8d6d6', 460, 420, 220]];
    for (const [c, x, y, w] of ed) { rrect(ctx, x, y, w, 880 - y, 4, c, INK, 5); for (let yy = y + 40; yy < 820; yy += 90) for (let xx = x + 25; xx < x + w - 40; xx += 60) rrect(ctx, xx, yy, 34, 50, 3, '#bfe0ef', INK, 3); }
    vereda(ctx);
  },
  liso(ctx) { pared(ctx); ctx.fillStyle = '#e4d6bd'; ctx.fillRect(0, PISO, W, H - PISO); line(ctx, [[0, PISO], [W, PISO]], 5, 'rgba(22,24,27,.3)'); },
};
export const LISTA_FONDOS = Object.keys(FONDOS);
/** Lo que va delante de las personas (mostradores): quien se para detrás queda tapado de la cintura para abajo. */
const FRENTES = {
  caja(ctx) {
    line(ctx, [[420, 760], [420, 640]], 8); rrect(ctx, 340, 560, 160, 80, 10, '#1d2a24', INK, 5);
    rrect(ctx, 330, 780, 380, 280, 8, '#4a4f57', INK, 6); rrect(ctx, 320, 760, 400, 40, 6, '#3a3e45', INK, 5);
  },
  mesa_entradas(ctx) { rrect(ctx, 330, 790, 360, 260, 6, '#8a5a2b', INK, 6); rrect(ctx, 315, 770, 390, 34, 6, '#a0703f', INK, 5); },
};

// ---------------------------------------------------------------- objetos
function etiquetaPrecio(ctx, txt, fondo, s) {
  ctx.font = `${34 * s}px Archivo`; const w = ctx.measureText(txt).width + 40 * s;
  rrect(ctx, -w / 2, -32 * s, w, 64 * s, 10 * s, fondo, INK, 5 * s);
  ellipse(ctx, -w / 2 + 14 * s, -18 * s, 6 * s, 6 * s, '#fff', INK, 2.5 * s);
  text(ctx, txt, 0, 2 * s, 34 * s, fondo === '#ffffff' ? INK : '#fff', fondo === '#ffffff' ? null : INK, 6 * s);
}
export const OBJETOS = {
  precio(ctx, o, s) { etiquetaPrecio(ctx, o.texto || '$', col(o.color, AMARILLO), s); },
  pantalla(ctx, o, s) { rrect(ctx, -110 * s, -50 * s, 220 * s, 100 * s, 12 * s, '#1d2a24', INK, 6 * s); text(ctx, o.texto || '$', 0, 2 * s, 44 * s, '#7ee08a', null); },
  versus(ctx, o, s) {
    const [a, b] = String(o.texto || '$ VS $').split(/\s+vs\s+/i);
    ctx.save(); ctx.translate(-150 * s, 0); ctx.rotate(-0.05); etiquetaPrecio(ctx, a, AMARILLO, s); ctx.restore();
    text(ctx, 'VS', 0, 0, 36 * s, '#fff', INK, 8 * s);
    ctx.save(); ctx.translate(150 * s, 0); ctx.rotate(0.05); etiquetaPrecio(ctx, b || '$', ROJO, s); ctx.restore();
  },
  ticket(ctx, o, s) {
    ctx.beginPath(); ctx.moveTo(-70 * s, -150 * s); ctx.lineTo(70 * s, -150 * s); ctx.lineTo(70 * s, 140 * s);
    for (let i = 0; i < 7; i++) ctx.lineTo(70 * s - (i + 0.5) * 20 * s, (i % 2 ? 140 : 152) * s);
    ctx.lineTo(-70 * s, 140 * s); ctx.closePath(); ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 4 * s; ctx.stroke();
    text(ctx, 'TICKET', 0, -120 * s, 18 * s, INK, null);
    for (let i = 0; i < 5; i++) line(ctx, [[-50 * s, (-80 + i * 26) * s], [(i % 2 ? 30 : 50) * s, (-80 + i * 26) * s]], 3 * s, 'rgba(22,24,27,.35)');
    if (o.texto) fitText(ctx, o.texto, 0, 70 * s, 18 * s, 120 * s, ROJO, null);
  },
  celular(ctx, o, s, T) {
    rrect(ctx, -110 * s, -200 * s, 220 * s, 400 * s, 30 * s, '#2c2c30', INK, 6 * s);
    rrect(ctx, -96 * s, -178 * s, 192 * s, 356 * s, 18 * s, '#e9f5ec');
    const ms = o.mensajes || (o.texto ? [o.texto] : []);
    let y = -150 * s;
    ms.forEach((m, i) => {
      const k = smooth((o.en ?? 0) + 0.3 + i * 0.6, (o.en ?? 0) + 0.5 + i * 0.6, T); if (k <= 0) return;
      const mio = i % 2 === 1;
      const ls = wrapText(ctx, m, 21 * s, 150 * s); const h = (ls.length * 26 + 18) * s;
      ctx.save(); ctx.globalAlpha = k;
      rrect(ctx, mio ? -70 * s : -88 * s, y, 158 * s, h, 12 * s, mio ? '#c9f1c4' : '#fff', INK, 3 * s);
      ctx.restore();
      ls.forEach((l, j) => text(ctx, l, mio ? 9 * s : -9 * s, y + (22 + j * 26) * s, 21 * s, INK, null));
      y += h + 12 * s;
    });
  },
  balanza(ctx, o, s, T) {
    const inc = o.inclina === 'si' ? -0.18 : o.inclina === 'no' ? 0.18 : 0.14 * Math.sin(T * 2.2);
    rrect(ctx, -14 * s, -260 * s, 28 * s, 260 * s, 6 * s, '#c89a3a', INK, 4 * s); rrect(ctx, -90 * s, -10 * s, 180 * s, 26 * s, 8 * s, '#c89a3a', INK, 4 * s);
    ctx.save(); ctx.translate(0, -250 * s); ctx.rotate(inc);
    rrect(ctx, -210 * s, -10 * s, 420 * s, 20 * s, 8 * s, '#c89a3a', INK, 4 * s);
    for (const [sx, lab, c] of [[-1, o.izq || 'SÍ', VERDE], [1, o.der || 'NO', ROJO]]) {
      ctx.save(); ctx.translate(sx * 190 * s, 0); ctx.rotate(-inc);
      line(ctx, [[0, 0], [-50 * s, 70 * s]], 3 * s); line(ctx, [[0, 0], [50 * s, 70 * s]], 3 * s);
      ctx.beginPath(); ctx.ellipse(0, 70 * s, 70 * s, 18 * s, 0, 0, Math.PI); ctx.fillStyle = '#e0b85a'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 4 * s; ctx.stroke();
      text(ctx, lab, 0, 50 * s, 26 * s, c, INK, 6 * s); ctx.restore();
    }
    ctx.restore();
  },
  signos(ctx, o, s, T) { const cs = [ROJO, '#3b6fc4', AMARILLO]; for (let i = 0; i < 3; i++) text(ctx, '?', (i - 1) * 50 * s, Math.sin(T * 3 + i * 2) * 10 * s - (i === 1 ? 30 * s : 0), 52 * s, cs[i], INK, 8 * s); },
  exclamacion(ctx, o, s) { rrect(ctx, -14 * s, -80 * s, 28 * s, 70 * s, 12 * s, ROJO, INK, 5 * s); ellipse(ctx, 0, 18 * s, 15 * s, 15 * s, ROJO, INK, 5 * s); },
  sobre(ctx, o, s) {
    rrect(ctx, -80 * s, -52 * s, 160 * s, 104 * s, 6 * s, '#fff', INK, 5 * s); line(ctx, [[-80 * s, -52 * s], [0, 10 * s], [80 * s, -52 * s]], 4 * s);
    if (o.texto) { rrect(ctx, -60 * s, 14 * s, 120 * s, 30 * s, 6 * s, ROJO, INK, 3 * s); fitText(ctx, o.texto, 0, 30 * s, 16 * s, 110 * s, '#fff', null); }
  },
  papel(ctx, o, s) {
    rrect(ctx, -95 * s, -130 * s, 190 * s, 260 * s, 6 * s, '#fffdf6', INK, 5 * s);
    if (o.texto) fitText(ctx, o.texto.toUpperCase(), 0, -100 * s, 18 * s, 170 * s, ROJO, null);
    for (let i = 0; i < 6; i++) line(ctx, [[-70 * s, (-60 + i * 24) * s], [(i % 3 === 2 ? 30 : 70) * s, (-60 + i * 24) * s]], 3 * s, 'rgba(22,24,27,.3)');
    if (o.firma) { ctx.beginPath(); ctx.moveTo(-50 * s, 100 * s); ctx.bezierCurveTo(-30 * s, 70 * s, -10 * s, 120 * s, 10 * s, 90 * s); ctx.bezierCurveTo(30 * s, 70 * s, 40 * s, 110 * s, 60 * s, 95 * s); ctx.strokeStyle = '#2c5aa0'; ctx.lineWidth = 3 * s; ctx.stroke(); }
  },
  ley(ctx, o, s) {
    rrect(ctx, -90 * s, -120 * s, 180 * s, 240 * s, 10 * s, NAVY, INK, 6 * s);
    const ls = String(o.texto || 'LEY').toUpperCase().split('|');
    ls.forEach((l, i) => fitText(ctx, l, 0, (-60 + i * 34) * s, (i === 0 ? 22 : 18) * s, 150 * s, i === 0 ? AMARILLO : '#fff', null));
  },
  caja(ctx, o, s) {
    rrect(ctx, -130 * s, -170 * s, 260 * s, 170 * s, 6 * s, '#c98a4b', INK, 6 * s); line(ctx, [[-130 * s, -130 * s], [130 * s, -130 * s]], 4 * s, 'rgba(22,24,27,.4)');
    if (o.texto) fitText(ctx, o.texto.toUpperCase(), 0, -70 * s, 26 * s, 220 * s, INK, null);
  },
  heladera(ctx, o, s) {
    rrect(ctx, -120 * s, -440 * s, 240 * s, 440 * s, 22 * s, '#f4f1e8', INK, 6 * s); line(ctx, [[-120 * s, -300 * s], [120 * s, -300 * s]], 5 * s);
    rrect(ctx, 80 * s, -400 * s, 14 * s, 70 * s, 6 * s, '#b8bec6', INK, 3 * s); rrect(ctx, 80 * s, -270 * s, 14 * s, 110 * s, 6 * s, '#b8bec6', INK, 3 * s);
    if (o.rota) line(ctx, [[-60 * s, -230 * s], [-30 * s, -200 * s], [-50 * s, -170 * s], [-20 * s, -140 * s]], 5 * s);
  },
  reloj(ctx, o, s, T) {
    const r = 90 * s; ellipse(ctx, 0, 0, r, r, '#fff', INK, 6 * s);
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; line(ctx, [[Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82], [Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92]], 4 * s); }
    const a1 = T * 10, a2 = T * 10 / 12; line(ctx, [[0, 0], [Math.sin(a1) * r * 0.75, -Math.cos(a1) * r * 0.75]], 6 * s); line(ctx, [[0, 0], [Math.sin(a2) * r * 0.5, -Math.cos(a2) * r * 0.5]], 8 * s, '#c0392b');
  },
  calendario(ctx, o, s) {
    rrect(ctx, -80 * s, -90 * s, 160 * s, 180 * s, 10 * s, '#fff', INK, 5 * s); rrect(ctx, -80 * s, -90 * s, 160 * s, 46 * s, 10 * s, ROJO, INK, 5 * s);
    fitText(ctx, String(o.texto || '1').toUpperCase(), 0, 20 * s, 56 * s, 140 * s, INK, null);
  },
  plata(ctx, o, s) {
    for (let i = 0; i < 3; i++) { ctx.save(); ctx.rotate((i - 1) * 0.12); rrect(ctx, -90 * s, (-40 - i * 10) * s, 180 * s, 80 * s, 8 * s, '#8fcf8a', INK, 4 * s); ellipse(ctx, 0, -i * 10 * s, 24 * s, 24 * s, '#bfe6bb', INK, 3 * s); text(ctx, '$', 0, -i * 10 * s, 26 * s, '#2f6b3a', null); ctx.restore(); }
    if (o.texto) fitText(ctx, o.texto, 0, 80 * s, 36 * s, 260 * s, '#fff', INK, 8 * s);
  },
  producto(ctx, o, s) {
    rrect(ctx, -32 * s, -80 * s, 64 * s, 80 * s, 10 * s, '#fff', INK, 4 * s); rrect(ctx, -36 * s, -92 * s, 72 * s, 16 * s, 5 * s, col(o.color, ROJO), INK, 4 * s);
    if (o.texto) fitText(ctx, o.texto.toUpperCase(), 0, -40 * s, 14 * s, 56 * s, INK, null);
  },
  carro(ctx, o, s) {
    poly(ctx, [[-100 * s, -120 * s], [100 * s, -120 * s], [80 * s, -30 * s], [-80 * s, -30 * s]], 'rgba(200,210,220,.5)', INK, 5 * s);
    line(ctx, [[-100 * s, -120 * s], [-130 * s, -150 * s]], 5 * s); ellipse(ctx, -60 * s, 0, 16 * s, 16 * s, INK); ellipse(ctx, 60 * s, 0, 16 * s, 16 * s, INK);
  },
  sello(ctx, o, s) {
    ctx.save(); ctx.rotate(-0.15); const c = col(o.color, ROJO);
    ctx.font = `${44 * s}px Archivo`; const w = ctx.measureText(o.texto || 'OK').width + 50 * s;
    rrect(ctx, -w / 2, -40 * s, w, 80 * s, 10 * s, 'rgba(255,255,255,.5)', c, 7 * s); text(ctx, o.texto || 'OK', 0, 2 * s, 44 * s, c, null); ctx.restore();
  },
  opcion(ctx, o, s) {
    const c = col(o.color, '#3b6fc4');
    rrect(ctx, -75 * s, -90 * s, 150 * s, 180 * s, 14 * s, '#fff', INK, 5 * s); rrect(ctx, -75 * s, 40 * s, 150 * s, 50 * s, 14 * s, c, INK, 5 * s);
    fitText(ctx, String(o.texto || '').toUpperCase(), 0, 66 * s, 20 * s, 130 * s, '#fff', null);
    const ic = o.icono || 'tilde';
    if (ic === 'llave') { ctx.save(); ctx.translate(0, -25 * s); ctx.rotate(0.7); rrect(ctx, -8 * s, -10 * s, 16 * s, 80 * s, 5 * s, '#9aa0a8', INK, 4 * s); ellipse(ctx, 0, -25 * s, 26 * s, 26 * s, '#9aa0a8', INK, 4 * s); ctx.restore(); }
    else if (ic === 'cambio') { rrect(ctx, -40 * s, -70 * s, 50 * s, 90 * s, 6 * s, '#f4f1e8', INK, 3 * s); text(ctx, '→', 25 * s, -25 * s, 40 * s, VERDE, null); }
    else if (ic === 'plata') text(ctx, '$', 0, -25 * s, 70 * s, VERDE, INK, 6 * s);
    else if (ic === 'x') text(ctx, '✕', 0, -25 * s, 70 * s, ROJO, null);
    else line(ctx, [[-35 * s, -25 * s], [-8 * s, 5 * s], [40 * s, -55 * s]], 12 * s, VERDE);
  },
  x(ctx, o, s, T) { const k = popScale(T, o.en ?? 0); line(ctx, [[-90 * s * k, -90 * s * k], [90 * s * k, 90 * s * k]], 22 * s, ROJO); line(ctx, [[90 * s * k, -90 * s * k], [-90 * s * k, 90 * s * k]], 22 * s, ROJO); },
  tilde(ctx, o, s) { line(ctx, [[-80 * s, 0], [-20 * s, 60 * s], [90 * s, -70 * s]], 24 * s, INK); line(ctx, [[-80 * s, 0], [-20 * s, 60 * s], [90 * s, -70 * s]], 14 * s, VERDE); },
  computadora(ctx, o, s) { rrect(ctx, -110 * s, -150 * s, 220 * s, 150 * s, 10 * s, '#2c2c30', INK, 5 * s); rrect(ctx, -96 * s, -136 * s, 192 * s, 122 * s, 6 * s, '#8fc8ec'); if (o.texto) fitText(ctx, o.texto.toUpperCase(), 0, -75 * s, 20 * s, 180 * s, INK, null); rrect(ctx, -20 * s, 0, 40 * s, 30 * s, 4 * s, '#2c2c30', INK, 4 * s); },
  circulo(ctx, o, s, T) { const k = popScale(T, o.en ?? 0); ctx.beginPath(); ctx.arc(0, 0, 110 * s * k, 0, Math.PI * 2); ctx.strokeStyle = ROJO; ctx.lineWidth = 10 * s; ctx.stroke(); },
};
export const LISTA_OBJETOS = Object.keys(OBJETOS);

// ---------------------------------------------------------------- textos sobre el cuadro
function cartel(ctx, T, c) {
  const k = popScale(T, c.en ?? 0) * (1 - smooth(c.hasta ?? 1e9, (c.hasta ?? 1e9) + 0.25, T)); if (k <= 0) return;
  ctx.save(); ctx.translate((c.x ?? 0.5) * W, (c.y ?? 0.2) * H); ctx.rotate(c.giro ?? 0); ctx.scale(k, k);
  const size = c.tam ?? 30; ctx.font = `${size}px Archivo`; const w = Math.min(ctx.measureText(c.texto).width + 44, W - 40);
  const fondo = col(c.fondo, '#ffffff');
  rrect(ctx, -w / 2, -size * 0.85, w, size * 1.7, 14, fondo, INK, 5);
  fitText(ctx, c.texto, 0, 2, size, w - 30, col(c.color, fondo === '#ffffff' ? INK : '#fff'), null);
  ctx.restore();
}
function titulo(ctx, T, c) {
  const k = popScale(T, c.en ?? 0) * (1 - smooth(c.hasta ?? 1e9, (c.hasta ?? 1e9) + 0.25, T)); if (k <= 0) return;
  ctx.save(); ctx.translate((c.x ?? 0.5) * W, (c.y ?? 0.18) * H); ctx.rotate(c.giro ?? -0.04); ctx.scale(k, k);
  const size = c.tam ?? 60;
  const ls = wrapText(ctx, c.texto, size, W - 70);
  ls.forEach((l, i) => fitText(ctx, l, 0, (i - (ls.length - 1) / 2) * size * 1.05, size, W - 60, col(c.color, AMARILLO), INK, size / 4.2));
  ctx.restore();
}
function globo(ctx, T, g, cabeza, R) {
  const k = popScale(T, g.en ?? 0) * (1 - smooth(g.hasta ?? 1e9, (g.hasta ?? 1e9) + 0.2, T)); if (k <= 0 || !cabeza) return;
  const size = g.tam ?? 26; const ls = wrapText(ctx, g.texto, size, 330);
  const w = Math.max(...ls.map(l => (ctx.font = `${size}px Archivo`, ctx.measureText(l).width))) + 50, h = ls.length * size * 1.2 + 34;
  let bx = clamp(cabeza[0] + (g.lado === 'izq' ? -60 : 60), w / 2 + 20, W - w / 2 - 20), by = cabeza[1] - R - h / 2 - 40;
  ctx.save(); ctx.translate(bx, by); ctx.scale(k, k);
  rrect(ctx, -w / 2, -h / 2, w, h, 26, '#fff', INK, 5);
  const tx = clamp(cabeza[0] - bx, -w / 2 + 30, w / 2 - 30);
  poly(ctx, [[tx - 18, h / 2 - 3], [tx + 18, h / 2 - 3], [tx + (cabeza[0] - bx - tx) * 0.5, h / 2 + 36]], '#fff', null);
  line(ctx, [[tx - 18, h / 2], [tx + (cabeza[0] - bx - tx) * 0.5, h / 2 + 36], [tx + 18, h / 2]], 5);
  ls.forEach((l, i) => text(ctx, l, 0, (i - (ls.length - 1) / 2) * size * 1.2, size, INK, null));
  ctx.restore();
}
function franja(ctx, T, f, desde) {
  if (!f?.texto) return;
  const k = backOut(desde, 0.3, T + 0.3);
  const partes = []; const d = f.destacado && f.texto.includes(f.destacado) ? f.destacado : null;
  if (d) { const i = f.texto.indexOf(d); partes.push([f.texto.slice(0, i), '#fff'], [d, AMARILLO], [f.texto.slice(i + d.length), '#fff']); } else partes.push([f.texto, '#fff']);
  ctx.font = '26px Archivo'; const w = partes.reduce((a, [p]) => a + ctx.measureText(p).width, 0);
  ctx.save(); ctx.translate(W / 2, 44); ctx.scale(k, k);
  rrect(ctx, -w / 2 - 24, -28, w + 48, 56, 14, 'rgba(22,24,27,.88)');
  let x = -w / 2; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  for (const [p, c] of partes) { ctx.fillStyle = c; ctx.fillText(p, x, 2); x += ctx.measureText(p).width; }
  ctx.restore();
}
function subtitulo(ctx, t, subs) {
  const c = subs.find(c => t >= c[0] - 0.05 && t < c[1] + 0.2); if (!c) return;
  const k = backOut(c[0], 0.18, t);
  const ls = wrapText(ctx, String(c[2]).toUpperCase(), 38, W - 90);
  ctx.save(); ctx.translate(W / 2, 1160); ctx.scale(lerp(0.85, 1, k), lerp(0.85, 1, k));
  ls.forEach((l, i) => text(ctx, l, 0, (i - (ls.length - 1) / 2) * 48, 38, '#fff', INK, 11));
  ctx.restore();
}

// ---------------------------------------------------------------- personas de la toma
export const POSICIONES = { izq: 0.27, centro: 0.5, der: 0.73, izq2: 0.18, der2: 0.82 };
const posX = (v) => (typeof v === 'number' ? v : POSICIONES[v] ?? 0.5) * W;
function estadoEn(p, T) {
  let est = { cara: p.cara, pose: p.pose };
  for (const c of p.cambios || []) if (T >= c.en) est = { cara: c.cara ?? est.cara, pose: c.pose ?? est.pose };
  return est;
}

/** Dibuja un cuadro de la pieza en el tiempo t (segundos del video). */
export function dibujarCuadro(ctx, pieza, t) {
  const tomas = pieza.tomas;
  const i = Math.max(0, tomas.findIndex(s => t >= s.desde && t < s.hasta) === -1 ? tomas.length - 1 : tomas.findIndex(s => t >= s.desde && t < s.hasta));
  const toma = tomas[i]; const T = t - toma.desde; const dur = toma.hasta - toma.desde;
  ctx.save(); ctx.clearRect(0, 0, W, H);
  const z = 1 + (toma.zoom ?? 0.035) * clamp(T / dur);
  ctx.translate(W / 2, H * 0.55); ctx.scale(z, z); ctx.translate(-W / 2, -H * 0.55);
  for (const sa of toma.sacudidas || []) if (T > sa && T < sa + 0.25) ctx.translate(Math.sin(t * 47) * 7, Math.cos(t * 39) * 7);
  (FONDOS[toma.fondo] || FONDOS.liso)(ctx, T, toma);
  if (toma.tenue) { ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(0, 0, W, H); }

  const elenco = { ...ELENCO, ...(pieza.elenco || {}) };
  const manos = {};
  const objetosEnMano = (toma.objetos || []).filter(o => o.en_mano);
  // objetos apoyados (detrás de las personas)
  for (const o of (toma.objetos || []).filter(o => !o.en_mano && o.delante !== true)) dibujarObjeto(ctx, o, T, null);
  (toma.personas || []).forEach((p, k) => {
    const base = elenco[p.id] || ELENCO.martin;
    const est = estadoEn(p, T);
    let x = posX(p.x), camina = null;
    if (p.camina) {
      const x0 = posX(p.camina.desde), t0 = p.camina.en ?? 0, t1 = t0 + (p.camina.dura ?? 1.6);
      if (T < t1) camina = T > t0 ? (T - t0) * 6 : null;
      x = T < t0 ? x0 : T > t1 ? x : lerp(x0, x, smooth(t0, t1, T));
    }
    const dir = p.mira === 'izq' ? -1 : p.mira === 'der' ? 1 : (x > W / 2 ? -1 : 1);
    const r = persona(ctx, {
      ...base, x, pies: p.pies ?? toma.pies ?? (FRENTES[toma.fondo] && x > W * 0.55 ? 985 : PIES), s: p.escala ?? (toma.personas.length > 1 ? 1.08 : 1.25), dir,
      cara: est.cara, pose: est.pose, camina, t: T, parpadeo: parpadeoEn(T, k + 1),
      mirada: p.mira === 'frente' ? 0 : undefined,
    });
    manos[p.id] = r;
    for (const o of objetosEnMano.filter(o => o.en_mano === p.id)) dibujarObjeto(ctx, o, T, r.mano);
  });
  if (FRENTES[toma.fondo]) FRENTES[toma.fondo](ctx, T, toma);
  for (const o of (toma.objetos || []).filter(o => !o.en_mano && o.delante === true)) dibujarObjeto(ctx, o, T, null);
  for (const c of toma.carteles || []) cartel(ctx, T, c);
  if (toma.titulo) titulo(ctx, T, toma.titulo);
  for (const g of [].concat(toma.globo || [])) { const r = manos[g.quien]; globo(ctx, T, g, r?.cabeza, r?.R ?? 60); }
  ctx.restore();
  if (T < 0.12 && (toma.destello ?? toma.desde > 0)) { ctx.fillStyle = `rgba(255,255,255,${0.6 * (1 - T / 0.12)})`; ctx.fillRect(0, 0, W, H); }
  franja(ctx, T, toma.franja ?? pieza.franja, 0);
  subtitulo(ctx, t, pieza.subtitulos || []);
}

function dibujarObjeto(ctx, o, T, mano) {
  const f = OBJETOS[o.tipo]; if (!f) return;
  const k = o.sin_pop ? (T >= (o.en ?? 0) ? 1 : 0) : popScale(T, o.en ?? 0);
  const fuera = 1 - smooth(o.hasta ?? 1e9, (o.hasta ?? 1e9) + 0.25, T);
  if (k * fuera <= 0) return;
  ctx.save();
  if (mano) ctx.translate(mano[0] + (o.dx ?? 0), mano[1] + (o.dy ?? -10));
  else ctx.translate((o.x ?? 0.5) * W, (o.y ?? 0.5) * H);
  ctx.rotate(o.giro ?? 0); ctx.scale(k * fuera, k * fuera);
  f(ctx, o, (o.escala ?? (mano ? 0.55 : 1)), T);
  ctx.restore();
}
