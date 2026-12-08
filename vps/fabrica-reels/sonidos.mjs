// ---------------------------------------------------------------------------
// Banco de sonidos de los reels (07/12/2026, Marco: «hay sonidos que vamos a usar muy seguido: el de WhatsApp, el de
// cámaras, el de dinero… tenelo presente»). Cada efecto en pantalla suena:
//
//   palabra del gancho → impacto · otras palabras → soplido · etiqueta → pop (plata → caja, mensaje → whatsapp,
//   documento → papel) · WhatsApp → soplido al entrar y notificación por mensaje · documento → papel y sello ·
//   lista → pop por ítem · cámara → obturador y pitido de REC.
//
// Los sonidos viven en DIR_SONIDOS (/opt/fabrica-reels/sonidos/<nombre>.wav). Si falta alguno, se sintetiza con ffmpeg
// (sin licencias). Para usar uno mejor (con licencia), se deja el .wav con el mismo nombre en esa carpeta y listo.
// ---------------------------------------------------------------------------

import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const DIR_SONIDOS = process.env.DIR_SONIDOS || '/opt/fabrica-reels/sonidos';

/** Volumen debajo de la voz (que sale a -14 LUFS) y cómo se sintetiza si no hay archivo. */
export const SONIDOS = {
  whoosh: { vol: 0.45, lavfi: 'anoisesrc=d=0.45:c=pink:a=0.8,highpass=f=300,lowpass=f=5000,afade=t=in:d=0.25,afade=t=out:st=0.25:d=0.2' },
  impacto: { vol: 0.5, lavfi: "aevalsrc='0.9*sin(2*PI*(95-50*t)*t)*exp(-5*t)+0.3*(2*random(0)-1)*exp(-35*t)':d=0.8:s=44100,lowpass=f=2500" },
  pop: { vol: 0.55, lavfi: "aevalsrc='0.7*sin(2*PI*(500+2600*t)*t)*exp(-38*t)':d=0.14:s=44100" },
  // Notificación de dos notas (genérica, no la de la marca).
  whatsapp: { vol: 0.42, lavfi: "aevalsrc='if(lt(t,0.1),0.55*sin(2*PI*1568*t)*exp(-14*t),0)+if(gte(t,0.1),0.6*sin(2*PI*2093*(t-0.1))*exp(-9*(t-0.1))+0.15*sin(2*PI*4186*(t-0.1))*exp(-14*(t-0.1)),0)':d=0.55:s=44100" },
  // Obturador (dos golpes secos) y el pitido de REC.
  camara: { vol: 0.45, lavfi: "aevalsrc='if(lt(t,0.025),0.9*(2*random(0)-1)*exp(-60*t),0)+if(between(t,0.08,0.13),0.7*(2*random(0)-1)*exp(-45*(t-0.08)),0)+if(between(t,0.32,0.44),0.3*sin(2*PI*1200*(t-0.32)),0)':d=0.5:s=44100,highpass=f=600" },
  papel: { vol: 0.75, lavfi: 'anoisesrc=d=0.5:c=white:a=0.5,bandpass=f=3200:width_type=h:w=3000,afade=t=in:d=0.12,afade=t=out:st=0.15:d=0.35' },
  sello: { vol: 0.55, lavfi: "aevalsrc='0.9*sin(2*PI*72*t)*exp(-16*t)+0.5*(2*random(0)-1)*exp(-50*t)':d=0.35:s=44100,lowpass=f=1200" },
  // Caja registradora («ka-ching»): el cajón y la campanita (la misma que el Escenario).
  caja: { vol: 0.5, lavfi: "aevalsrc='if(lt(t,0.09),0.6*(2*random(0)-1)*exp(-25*t),0)+if(gte(t,0.08),0.42*sin(2*PI*2637*(t-0.08))*exp(-4.5*(t-0.08))+0.3*sin(2*PI*3951*(t-0.08))*exp(-5.5*(t-0.08))+0.18*sin(2*PI*5274*(t-0.08))*exp(-7*(t-0.08)),0)':d=1.2:s=44100" },
};

/** Sonido de cada etiqueta según su ícono. */
export function sonidoDeEtiqueta(icono) {
  return { plata: 'caja', mensaje: 'whatsapp', celular: 'whatsapp', documento: 'papel', ley: 'sello' }[icono] ?? 'pop';
}

/** Deja todos los sonidos en la carpeta (sintetiza los que falten). Devuelve la ruta de cada uno. */
export async function asegurarSonidos(correr) {
  mkdirSync(DIR_SONIDOS, { recursive: true });
  const rutas = {};
  for (const [nombre, s] of Object.entries(SONIDOS)) {
    const ruta = join(DIR_SONIDOS, `${nombre}.wav`);
    if (!existsSync(ruta)) {
      await correr('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', s.lavfi, '-ar', '44100', '-ac', '1', ruta]);
    }
    rutas[nombre] = ruta;
  }
  return rutas;
}

/** Ordena y limpia los sonidos del clip: hasta 40, sin dos iguales a menos de 0,25 s, dentro del clip. */
export function ordenarSonidos(lista, duracion) {
  const salida = [];
  for (const s of [...lista].filter((x) => SONIDOS[x.nombre] && x.t >= 0 && x.t < duracion - 0.2).sort((a, b) => a.t - b.t)) {
    if (salida.some((x) => x.nombre === s.nombre && Math.abs(x.t - s.t) < 0.25)) continue;
    salida.push({ nombre: s.nombre, t: Math.round(s.t * 100) / 100 });
    if (salida.length >= 40) break;
  }
  return salida;
}

/**
 * Filtros de mezcla: la voz ya armada (etiqueta `voz`) más cada sonido en su tiempo. `primerInput` es el índice de
 * ffmpeg del primer archivo de sonido; `nombres` el orden de esos archivos. Devuelve { filtros, salida }.
 */
export function mezclaSonidos(voz, sonidos, primerInput, nombres) {
  const filtros = [];
  const partes = [];
  nombres.forEach((nombre, k) => {
    const xs = sonidos.filter((s) => s.nombre === nombre);
    if (!xs.length) return;
    filtros.push(`[${primerInput + k}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${SONIDOS[nombre].vol},asplit=${xs.length}${xs.map((_, i) => `[sn${k}_${i}]`).join('')}`);
    xs.forEach((s, i) => {
      filtros.push(`[sn${k}_${i}]adelay=${Math.round(s.t * 1000)}:all=1[sd${k}_${i}]`);
      partes.push(`[sd${k}_${i}]`);
    });
  });
  if (!partes.length) return { filtros: [], salida: voz };
  filtros.push(`[${voz}]${partes.join('')}amix=inputs=${partes.length + 1}:duration=first:normalize=0[conson]`);
  return { filtros, salida: 'conson' };
}
