// Universo «Archivo» (collage de archivo, 08/12/2026): arma el index.html de un video a partir del tablero que manda
// MR System (validado en supabase/functions/_shared/archivo-core.ts). Basado en el estilo del zip de Marco
// (estilo-collage-archivo, a su vez sobre la skill Bang Motion, MIT): un solo tablero de papel kraft, la cámara va de un
// grupo de recortes al otro, las piezas caen y quedan respirando, la frase va en tiras de papel rasgado abajo y el final
// abre el plano a todo el tablero. Todo depende solo del tiempo (sin azar): el render sale igual siempre.
//
// motor-ayuda.js y motor-control.js son el núcleo del zip (motor/parts.py) tal cual; gsap.min.js, GSAP 3 (licencia
// libre de Webflow); fuentes/ son OFL.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const AYUDA = readFileSync(join(AQUI, 'motor-ayuda.js'), 'utf8')
  .replace("const SHADOW='drop-shadow(0 22px 26px rgba(30,26,23,.32))';", "const SHADOW='drop-shadow(0 16px 20px rgba(30,16,6,.45))';");
const CONTROL = readFileSync(join(AQUI, 'motor-control.js'), 'utf8');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Borde de papel rasgado determinista (el torn() del zip). */
function rasgado(semilla, n = 14, amp = 2.2) {
  const j = (i, k) => ((Math.sin(semilla * 12.9898 + i * 78.233 + k * 3.1) * 43758.5453) % 1 + 1) % 1;
  const p = [];
  for (let i = 0; i <= n; i++) p.push([i * 100 / n, j(i, 1) * amp]);
  for (let i = 1; i <= n; i++) p.push([100 - j(i, 2) * amp, i * 100 / n]);
  for (let i = 1; i <= n; i++) p.push([100 - i * 100 / n, 100 - j(i, 3) * amp]);
  for (let i = 1; i < n; i++) p.push([j(i, 4) * amp, 100 - i * 100 / n]);
  return `polygon(${p.map(([x, y]) => `${x.toFixed(1)}% ${y.toFixed(1)}%`).join(',')})`;
}

const TEX = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='400'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.012 .04' numOctaves='4'/%3E%3CfeColorMatrix values='0 0 0 0 .3 0 0 0 0 .22 0 0 0 0 .12 0 0 0 .6 0'/%3E%3C/filter%3E%3Crect width='400' height='400' filter='url(%23n)'/%3E%3C/svg%3E\")";

const CSS = `<style>
@font-face{font-family:"Fell";src:url(fuentes/im-fell-english-latin-400-normal.woff2)}
@font-face{font-family:"Fell";font-style:italic;src:url(fuentes/im-fell-english-latin-400-italic.woff2)}
@font-face{font-family:"FellSC";src:url(fuentes/im-fell-english-sc-latin-400-normal.woff2)}
@font-face{font-family:"Petit";src:url(fuentes/petit-formal-script-latin-400-normal.woff2)}
@font-face{font-family:"Haviland";src:url(fuentes/mr-de-haviland-latin-400-normal.woff2)}
@font-face{font-family:"Pinyon";src:url(fuentes/pinyon-script-latin-400-normal.woff2)}
html,body{margin:0;height:100%;background:#0a0a0a;overflow:hidden}
#stage{position:absolute;left:50%;top:50%;width:1080px;height:1920px;overflow:hidden;background:#3b2c1f;color:#2a1a0e}
#world{position:absolute;left:0;top:0;width:10px;height:10px;transform-origin:0 0;will-change:transform}
#defs{position:absolute;width:0;height:0}
.board{position:absolute;left:-2400px;top:-2400px;width:9000px;height:12000px;background:radial-gradient(30% 22% at 40% 35%,#e3cfa6,transparent 70%),radial-gradient(28% 20% at 60% 60%,#d9c194,transparent 70%),#cdb284}
.board:after{content:"";position:absolute;inset:0;background:${TEX};mix-blend-mode:multiply;opacity:.6}
.patch{position:absolute;box-shadow:0 10px 20px rgba(40,25,10,.25)}
.patch:after{content:"";position:absolute;inset:0;background:${TEX};mix-blend-mode:multiply;opacity:.5}
.ms{font-family:"Haviland";font-size:64px;line-height:1.05;color:rgba(60,38,18,.32);padding:40px 50px;overflow:hidden;white-space:nowrap}
#grain{position:absolute;inset:-200px;opacity:.33;mix-blend-mode:multiply;pointer-events:none;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='320' height='320'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .32 0 0 0 0 .22 0 0 0 0 .12 0 0 0 .6 0'/%3E%3C/filter%3E%3Crect width='320' height='320' filter='url(%23n)'/%3E%3C/svg%3E")}
.vig{position:absolute;inset:0;pointer-events:none;background:radial-gradient(80% 62% at 50% 42%,transparent 50%,rgba(30,16,6,.45) 100%)}
.cut{position:absolute;z-index:2;opacity:0;will-change:transform,filter;filter:drop-shadow(0 16px 20px rgba(30,16,6,.45))}
.cut .pp{background:#EFE3C8;padding:12px;box-sizing:border-box;width:100%;height:100%}
.cut img{display:block;width:100%;height:100%;object-fit:cover;filter:sepia(.35) contrast(1.05) saturate(.85)}
.date{position:absolute;z-index:5;opacity:0;font-family:"Fell";font-size:230px;line-height:.85;color:#2a1a0e;white-space:nowrap}
.palabra{position:absolute;z-index:5;opacity:0;font-family:"FellSC";font-size:130px;line-height:.9;color:#8a1a10;white-space:nowrap;letter-spacing:.02em}
.hw{position:absolute;z-index:5;opacity:0;font-family:"Petit";font-size:72px;color:#2c2a6a;white-space:nowrap}
.stamp{position:absolute;z-index:6;opacity:0;white-space:nowrap;font-family:"FellSC";font-size:66px;letter-spacing:.06em;color:#9b1c14;border:7px double #9b1c14;padding:4px 26px;mix-blend-mode:multiply;text-align:center;line-height:1.05}
#hud{position:absolute;left:0;top:0;width:1080px;height:1920px;pointer-events:none}
.line{position:absolute;left:80px;top:1440px;opacity:0;width:max-content;max-width:900px;background:#EEE2C5;padding:24px 44px 28px;font-family:"Petit";font-size:60px;line-height:1.28;color:#2a1a0e;text-align:center;
  box-shadow:0 14px 24px rgba(20,10,4,.45);clip-path:${rasgado(7, 22, 5)}}
.line:after{content:"";position:absolute;inset:0;background:${TEX};mix-blend-mode:multiply;opacity:.4;pointer-events:none}
.line .w{margin:0 .12em}
.k{font-family:"FellSC";font-size:1.12em;color:#8a1a10;letter-spacing:.02em}
.line.big{font-size:70px;top:1380px}
.w{display:inline-block;white-space:nowrap;opacity:0;will-change:transform,opacity}
#dbg{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);display:none;gap:12px;align-items:center;padding:10px 16px;border-radius:14px;background:rgba(14,16,22,.9);color:#cfd5e3;font:13px system-ui;z-index:50}
#dbg input{width:360px}#dbg span{font-variant-numeric:tabular-nums;min-width:6ch}
</style>`;

// Tamaño de cada pieza según su forma (las imágenes se recortan con object-fit: cover).
const MEDIDAS = { horizontal: [820, 540], vertical: [470, 660], cuadrada: [560, 560] };
// Lugar de las piezas de un grupo respecto de su centro: la primera grande al medio, las demás alrededor y más chicas.
const LUGARES = [[0, -60, 1], [-300, -380, 0.62], [300, 330, 0.62], [320, -390, 0.58], [-320, 330, 0.58]];
const GIROS = [-2, 3, -4, 5, -3];
/** Centro de cada grupo en el tablero: en zigzag, dos columnas. */
const centro = (g) => [540 + (g % 2) * 1300, 700 + Math.floor(g / 2) * 1500];

/** La frase de una escena en tiras de hasta ~7 palabras (cortando en la puntuación), con sus tiempos. */
export function tiras(texto, inicio, seg, destacar = []) {
  const palabras = String(texto).trim().split(/\s+/);
  const trozos = [];
  let actual = [];
  for (const p of palabras) {
    actual.push(p);
    if ((actual.length >= 4 && /[,.;:?!…]$/.test(p)) || actual.length >= 7) { trozos.push(actual); actual = []; }
  }
  if (actual.length) {
    if (actual.length <= 2 && trozos.length) trozos[trozos.length - 1].push(...actual); else trozos.push(actual);
  }
  const total = palabras.length;
  let t = inicio;
  const claves = destacar.map((d) => d.toLowerCase());
  return trozos.map((tr) => {
    const dura = seg * (tr.length / total);
    const html = tr.map((w) => {
      const limpio = w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      return claves.some((c) => c && limpio && (limpio === c || c.split(/\s+/).includes(limpio))) ? `<span class="k">${esc(w)}</span>` : esc(w);
    }).join(' ');
    const r = [t, t + dura, html];
    t += dura;
    return r;
  });
}

/**
 * index.html del video.
 * escenas: [{ inicio, fin, seg (voz), texto, grupo, final?, destacar?, piezas: [{ src, forma, nombre? }], fecha?, palabra?,
 * sello?, anotacion? }] (src: archivo de la carpeta del video). duracion: total.
 */
export function armarHtml({ escenas, duracion }) {
  const grupos = [...new Set(escenas.filter((e) => !e.final).map((e) => e.grupo))];
  const idx = (g) => grupos.indexOf(g);
  const mundo = [];
  const linea = [];
  const lineas = [];
  let n = 0;
  // Manuscritos de fondo (textura, sin contenido real): uno cada dos grupos.
  for (let g = 0; g < grupos.length; g += 2) {
    const [cx, cy] = centro(g);
    mundo.push(`<div class="patch ms" style="left:${cx - 900}px;top:${cy - 900}px;width:900px;height:560px;background:#E2D0A8;transform:rotate(${g % 4 ? 3 : -3}deg)">Muy señor mío: en la ciudad<br>de San Miguel de Tucumán<br>a los días del mes<br>comparecieron las partes</div>`);
  }
  let grupoActual = null;
  const ocupados = new Map(); // piezas ya puestas por grupo
  const ultimo = new Map(); // la última palabra o fecha grande de cada grupo: sale cuando entra otra (no se pisan)
  const reemplazar = (clave, id, at) => {
    const prev = ultimo.get(clave);
    if (prev) linea.push(`tl.to('#${prev}',{opacity:0,scale:.85,duration:.3,ease:'power2.in'},${(at - 0.3).toFixed(2)});`);
    ultimo.set(clave, id);
  };
  escenas.forEach((e, i) => {
    const t0 = e.inicio, dur = e.fin - e.inicio;
    tiras(e.texto, t0 + 0.05, e.seg, e.destacar || []).forEach((l) => lineas.push(l));
    if (e.final) {
      // Gancho y cierre: se abre el plano a todo el tablero.
      if (grupoActual !== 'final') {
        const filas = Math.ceil(grupos.length / 2);
        const ancho = grupos.length > 1 ? 1300 + 1100 : 1100, alto = filas * 1500;
        const z = Math.min(0.9, 1080 / ancho, 1250 / alto);
        linea.push(`look(${(t0 - 0.2).toFixed(2)},${grupos.length > 1 ? 1190 : 540},${600 + (filas - 1) * 750},${z.toFixed(3)},${Math.min(3, dur).toFixed(2)},'power2.inOut');`);
        grupoActual = 'final';
      }
      if (e.sello) {
        const id = `s${n++}`;
        const [cx, cy] = centro(0);
        mundo.push(`<div class="stamp" id="${id}" style="left:${cx - 200}px;top:${cy + 200}px;transform:rotate(-9deg)">${esc(e.sello)}</div>`);
        linea.push(`pop('#${id}',${(t0 + dur * 0.5).toFixed(2)},{rot:-9,s0:2.4});`);
      }
      return;
    }
    const g = idx(e.grupo);
    const [cx, cy] = centro(g);
    if (grupoActual !== e.grupo) {
      const z = 0.82;
      if (grupoActual === null) linea.push(`tl.set(C,{x:${cx},y:${cy + 240 / z},z:${(z * 1.2).toFixed(2)},onUpdate:applyCam},0);frame(0.4,${cx},${cy},${z},2.2,'sine.inOut');`);
      else linea.push(`frame(${Math.max(0, t0 - 0.45).toFixed(2)},${cx},${cy},${z},1.1);`);
      grupoActual = e.grupo;
    } else {
      linea.push(`frame(${(t0 + 0.1).toFixed(2)},${cx + (i % 2 ? 40 : -40)},${cy + 30},${(0.82 + (i % 3) * 0.04).toFixed(2)},${Math.min(3, dur).toFixed(2)},'sine.inOut');`);
    }
    const piezas = (e.piezas || []).slice(0, 3);
    piezas.forEach((p, k) => {
      const usados = ocupados.get(g) || 0;
      if (usados >= LUGARES.length) return;
      ocupados.set(g, usados + 1);
      const [dx, dy, s] = LUGARES[usados];
      const [w0, h0] = MEDIDAS[p.forma] || MEDIDAS.cuadrada;
      const w = Math.round(w0 * s), h = Math.round(h0 * s);
      const id = `p${n++}`;
      mundo.push(`<div class="cut" id="${id}" style="left:${cx + dx - w / 2}px;top:${cy + dy - h / 2}px;width:${w}px;height:${h}px;transform:rotate(${GIROS[usados]}deg)"><div class="pp" style="clip-path:${rasgado(n + 3)}"><img src="${esc(p.src)}"></div></div>`);
      const at = t0 + 0.25 + k * Math.max(0.5, (dur * 0.55) / Math.max(1, piezas.length));
      const desde = [[-500, 200, -8], [500, -200, 8], [0, 600, -5], [-400, -300, 10], [400, 300, -6]][usados];
      linea.push(`fly('#${id}',${at.toFixed(2)},{from:{x:${desde[0]},y:${desde[1]},rotate:${desde[2]},scale:.9},amp:${usados ? 5 : 3}});`);
    });
    if (e.fecha) {
      const id = `f${n++}`;
      mundo.push(`<div class="date" id="${id}" style="left:${cx + 30}px;top:${cy - 640}px">${esc(e.fecha)}</div>`);
      reemplazar(`f${g}`, id, t0 + 0.15);
      linea.push(`tl.fromTo('#${id}',{opacity:0,scale:1.5},{opacity:1,scale:1,duration:.5,ease:'back.out(2)',immediateRender:false},${(t0 + 0.15).toFixed(2)});`);
    }
    if (e.palabra) {
      const id = `w${n++}`;
      mundo.push(`<div class="palabra" id="${id}" style="left:${cx - 420}px;top:${cy + 500}px;transform:rotate(-3deg)">${esc(e.palabra)}</div>`);
      reemplazar(`w${g}`, id, t0 + dur * 0.35);
      linea.push(`tl.fromTo('#${id}',{opacity:0,scale:1.6},{opacity:1,scale:1,duration:.45,ease:'back.out(2)',immediateRender:false},${(t0 + dur * 0.35).toFixed(2)});`);
    }
    if (e.anotacion) {
      const id = `h${n++}`;
      mundo.push(`<div class="hw" id="${id}" style="left:${cx - 470}px;top:${cy + 340}px;transform:rotate(-5deg)">${esc(e.anotacion)}</div>`);
      linea.push(`show('#${id}',${(t0 + dur * 0.45).toFixed(2)});`);
    }
    if (e.sello) {
      const id = `s${n++}`;
      mundo.push(`<div class="stamp" id="${id}" style="left:${cx + 40}px;top:${cy + 300}px;transform:rotate(-9deg)">${esc(e.sello)}</div>`);
      linea.push(`pop('#${id}',${(t0 + dur * 0.6).toFixed(2)},{rot:-9,s0:2.4});`);
    }
  });
  const rots = [-1.5, 1.2, -0.8, 1.6, -1.2, 0.8];
  const hud = lineas.map(([, , h], i) => `<div class="line${i === lineas.length - 1 ? ' big' : ''}" id="L${i}">${h}</div>`).join('');
  const lineasJs = `const LINES=${JSON.stringify(lineas.map(([a, b], i) => [Number(a.toFixed(2)), Number(b.toFixed(2)), rots[i % rots.length]]))};`;
  return `<!doctype html>
<html lang="es">
<!-- Universo Archivo · MR System · basado en el estilo collage de archivo (Bang Motion, MIT) -->
<head><meta charset="utf-8"><title>Archivo</title>
${CSS}</head>
<body>
<svg id="defs" aria-hidden="true"><defs></defs></svg>
<div id="stage">
  <div id="world"><div class="board"></div>${mundo.join('\n')}</div>
  <div id="hud">${hud}</div>
  <div id="grain"></div>
  <div class="vig"></div>
  <div id="dbg"><button id="dPlay">Pause</button><input id="dScrub" type="range" min="0" max="1000" value="0"><span id="dClock">0.00s</span></div>
</div>
<audio id="vo" preload="auto"></audio>
<script src="gsap.min.js"></script>
<script>
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const W=1080,H=1920,DUR=${duracion.toFixed(2)};
function fit(){const s=Math.min(innerWidth/W,innerHeight/H);$('#stage').style.transform=\`translate(-50%,-50%) scale(\${s})\`;}
addEventListener('resize',fit);fit();
${AYUDA}
${lineasJs}
const centerLines=()=>$$('.line').forEach(el=>{el.style.left=(540-el.offsetWidth/2)+'px';});centerLines();document.fonts.ready.then(centerLines);
const FY=720;const ZK=1.18;const frame=(at,cx,cy,z,dur=1.2,ease='power2.inOut')=>{z*=ZK;return look(at,cx,cy+(960-FY)/z,z,dur,ease);};
LINES.forEach(([a,b,r],i)=>{say('#L'+i,a,{st:.05,rot:r});if(i<LINES.length-1)unsay('#L'+i,b-.05);});
${linea.join('\n')}
tl.to({},{duration:.01},DUR);
${CONTROL}
</script>
</body>
</html>
`;
}
