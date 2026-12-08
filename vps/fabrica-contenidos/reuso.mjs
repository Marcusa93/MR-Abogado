// Reutilizar lo caro de un video (08/12/2026, Marco: «así optimizamos todo»): la voz de cada escena (ElevenLabs) y
// las tomas 3D renderizadas en Modal se guardan en el disco de la VPS con una huella de lo que las produjo. Si una
// pieza pide exactamente lo mismo (volver a producir un capítulo, corregir solo un gráfico o una frase), se copia lo
// guardado en vez de pagar de nuevo.
//
// Voz: huella de proveedor, voz, modelo, ajustes y texto pedido. Cambiar una frase vuelve a leer solo esa escena.
// Tomas: huella del mundo entero de un lugar (sin lo que construir.py no lee: gráficos e historia), del script
//   construir.py y de las variables del render. Cambiar cualquier cosa del mundo vuelve a renderizar ese lugar
//   (una toma depende de lo que pasó antes y el armado de Blender es de todo el lugar), pero cambiar un gráfico,
//   un color del armado o la portada no gasta placa. Las duraciones de las tomas salen de la voz: con la voz
//   guardada, el mundo da igual y la huella coincide.
// Vencimiento: lo que no se usa en DIAS_REUSO (60) días se borra; cada uso renueva la fecha.
// REUSO=no lo apaga (todo se vuelve a producir, como antes).
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';

export const DIAS_REUSO = Number(process.env.DIAS_REUSO || 60);

export function reusoActivo(env = process.env) {
  return String(env.REUSO || '').toLowerCase() !== 'no';
}

/** Huella corta y estable de cualquier valor (objetos con las claves ordenadas). */
export function huella(...partes) {
  const h = createHash('sha256');
  for (const p of partes) h.update(Buffer.isBuffer(p) ? p : estable(p)).update('\u0000');
  return h.digest('hex').slice(0, 40);
}

function estable(v) {
  if (v === undefined) return 'undefined';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(estable).join(',')}]`;
  return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${estable(v[k])}`).join(',')}}`;
}

/** Lo que construir.py no lee y no cambia la imagen: los gráficos y la historia de cada toma. */
export function mundoParaHuella(mundo) {
  const { partes: _p, ...resto } = mundo || {};
  return {
    ...resto,
    tomas: (resto.tomas || []).map(({ grafico: _g, historia: _h, ...t }) => t),
  };
}

export function claveVoz({ proveedor, voz, modelo, ajustes, texto }) {
  return huella('voz', 1, proveedor, voz, modelo, ajustes ?? null, String(texto));
}

export function claveTomas({ mundo, script, variables }) {
  return huella('tomas', 1, mundoParaHuella(mundo), script, variables ?? {});
}

/** Carpeta de lo guardado: <base>/voz y <base>/tomas. */
export function crearReuso(base, { activo = reusoActivo(), ahora = () => new Date() } = {}) {
  const dirVoz = join(base, 'voz');
  const dirTomas = join(base, 'tomas');
  const tocar = (ruta) => { try { const t = ahora(); utimesSync(ruta, t, t); } catch { /* da igual */ } };

  return {
    activo,
    /** Copia la voz guardada a `salida`; true si estaba. */
    traerVoz(clave, salida) {
      if (!activo) return false;
      const ruta = join(dirVoz, `${clave}.wav`);
      if (!existsSync(ruta)) return false;
      cpSync(ruta, salida);
      tocar(ruta);
      return true;
    },
    guardarVoz(clave, archivo) {
      if (!activo) return;
      try { mkdirSync(dirVoz, { recursive: true }); cpSync(archivo, join(dirVoz, `${clave}.wav`)); } catch { /* sigue sin guardar */ }
    },
    /** Copia las n tomas guardadas (toma-K.mp4 y .log) a `carpeta`; true solo si están todas. */
    traerTomas(clave, n, carpeta) {
      if (!activo) return false;
      const dir = join(dirTomas, clave);
      const faltan = Array.from({ length: n }, (_, i) => join(dir, `toma-${i + 1}.mp4`)).some((r) => !existsSync(r));
      if (faltan) return false;
      mkdirSync(carpeta, { recursive: true });
      for (let k = 1; k <= n; k++) {
        cpSync(join(dir, `toma-${k}.mp4`), join(carpeta, `toma-${k}.mp4`));
        if (existsSync(join(dir, `toma-${k}.log`))) cpSync(join(dir, `toma-${k}.log`), join(carpeta, `toma-${k}.log`));
      }
      tocar(dir);
      return true;
    },
    guardarTomas(clave, n, carpeta) {
      if (!activo) return;
      const dir = join(dirTomas, clave);
      try {
        const tmp = `${dir}.tmp-${process.pid}`;
        mkdirSync(tmp, { recursive: true });
        for (let k = 1; k <= n; k++) {
          cpSync(join(carpeta, `toma-${k}.mp4`), join(tmp, `toma-${k}.mp4`));
          if (existsSync(join(carpeta, `toma-${k}.log`))) cpSync(join(carpeta, `toma-${k}.log`), join(tmp, `toma-${k}.log`));
        }
        rmSync(dir, { recursive: true, force: true });
        cpSync(tmp, dir, { recursive: true });
        rmSync(tmp, { recursive: true, force: true });
      } catch { /* sigue sin guardar */ }
    },
    /** Borra lo que no se usó en `dias` días. Devuelve cuántas entradas borró. */
    podar(dias = DIAS_REUSO) {
      const limite = ahora().getTime() - dias * 86_400_000;
      let borradas = 0;
      for (const d of [dirVoz, dirTomas]) {
        if (!existsSync(d)) continue;
        for (const nombre of readdirSync(d)) {
          const ruta = join(d, nombre);
          try {
            if (statSync(ruta).mtimeMs < limite) { rmSync(ruta, { recursive: true, force: true }); borradas++; }
          } catch { /* otra vuelta */ }
        }
      }
      return borradas;
    },
  };
}
