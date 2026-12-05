// Manifiesto común de una pieza (constitución audiovisual, art. 12): la misma descripción, plano por plano, sea una
// historia, un reel de placa, un carrusel, una publicación o un video por escenas. Dice qué se ve, qué se dice, qué se
// lee y cómo se mueve la cámara en cada plano, con qué música y de qué fuentes sale. Queda en el expediente
// (contenido_expedientes.manifiesto) y es lo que va a leer el motor que arme la pieza cuando sean varios (HyperFrames,
// ffmpeg y, en la fase 3, Blender).
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/manifiesto.test.ts.

import type { GuionVideo } from './escenas-core.ts'
import type { PiezaTextos } from './historias-core.ts'
import { UNIVERSOS, type IdUniverso } from './universos.ts'
import type { DireccionToma } from './escenas3d-core.ts'

export type MotorPlano = 'placa' | 'escena' | 'escena3d'

export interface PlanoManifiesto {
  n: number
  /** Segundos aproximados (la voz manda: unas 2,4 palabras por segundo). Null en imágenes fijas. */
  segundos: number | null
  /** Lo que dice la voz en off; vacío si no hay voz. */
  dice: string
  /** Lo que se lee en pantalla (título, dato, punto del carrusel). */
  se_lee: string
  /** Lo que se ve: la escena, el fondo o la placa. */
  se_ve: string
  camara: string
  motor: MotorPlano
  /** Fase 2 (IV): intención, foco, emociones, miradas, criterios y validadores del plano. Solo los motores que dirigen
   *  personajes (hoy, el Escenario 3D); independiente de Blender: el adaptador lo traduce a su JSON. */
  direccion?: DireccionToma
}

export interface Manifiesto {
  version: 1
  formato: string
  universo: IdUniverso
  titulo: string
  frase_central: string
  planos: PlanoManifiesto[]
  musica: { pista_id: string | null; animo: string }
  cierre: string
  /** Normas o fuentes que respaldan la pieza (las del expediente o la fuente que trae la placa). */
  fuentes: string[]
}

const segundosDe = (texto: string) => {
  const palabras = texto.split(/\s+/).filter(Boolean).length
  return palabras ? Math.max(2.5, Math.round((palabras / 2.4 + 0.35) * 10) / 10) : null
}

/** Manifiesto de un video por escenas. `fondos`: lo que quedó de fondo en cada escena (el detalle de la fábrica). */
export function manifiestoEscenas(g: GuionVideo, opciones: {
  universo: IdUniverso; frase_central?: string; pista_id?: string | null; fondos?: string[]; fuentes?: string[]; cierre?: string
  direcciones?: DireccionToma[]
}): Manifiesto {
  const u = UNIVERSOS[opciones.universo]
  return {
    version: 1,
    formato: 'video',
    universo: opciones.universo,
    titulo: g.titulo,
    frase_central: opciones.frase_central ?? '',
    planos: g.escenas.map((e, i) => ({
      n: i + 1,
      segundos: segundosDe(e.locucion),
      dice: e.locucion,
      se_lee: i === 0 ? g.titulo : '',
      se_ve: opciones.fondos?.[i] ? `${e.prompt_imagen || e.busqueda} (${opciones.fondos[i]})` : (e.prompt_imagen || e.busqueda),
      camara: u.camara,
      motor: opciones.universo === 'escenario' ? 'escena3d' : 'escena',
      ...(opciones.direcciones?.[i] ? { direccion: opciones.direcciones[i] } : {}),
    })),
    musica: { pista_id: opciones.pista_id ?? null, animo: u.musica.animo },
    cierre: opciones.cierre ?? 'Logo animado del estudio',
    fuentes: opciones.fuentes ?? [],
  }
}

/** Manifiesto de una historia, reel de placa, publicación o carrusel. */
export function manifiestoPieza(h: PiezaTextos, opciones: {
  universo?: IdUniverso; frase_central?: string; pista_id?: string | null; fondo?: string; fuentes?: string[]
} = {}): Manifiesto {
  const universo = opciones.universo ?? 'institucional'
  const u = UNIVERSOS[universo]
  const fondo = opciones.fondo || h.prompt_imagen || h.busqueda
  const video = h.formato === 'historia' || h.formato === 'reel'
  const planos: PlanoManifiesto[] = h.formato === 'carrusel'
    ? [
      { n: 1, segundos: null, dice: '', se_lee: [h.titulo, h.cuerpo].filter(Boolean).join(' — '), se_ve: `Portada: ${fondo}`, camara: 'fija', motor: 'placa' },
      ...h.puntos.map((p, i) => ({
        n: i + 2, segundos: null, dice: '', se_lee: `${p.titulo}: ${p.texto}`, se_ve: 'Placa de la marca', camara: 'fija', motor: 'placa' as const,
      })),
      {
        n: h.puntos.length + 2, segundos: null, dice: '', se_lee: [h.pregunta_cierre, h.texto_cierre].filter(Boolean).join(' — '),
        se_ve: 'Placa de cierre', camara: 'fija', motor: 'placa',
      },
    ]
    : [{
      n: 1,
      segundos: video ? Math.max(10, (segundosDe(h.locucion) ?? 0) + 3.5) : null,
      dice: h.locucion,
      se_lee: [h.eyebrow, h.titulo, h.cuerpo].filter(Boolean).join(' — '),
      se_ve: fondo,
      camara: video ? u.camara : 'fija',
      motor: 'placa',
    }]
  return {
    version: 1,
    formato: h.formato,
    universo,
    titulo: h.titulo,
    frase_central: opciones.frase_central ?? '',
    planos,
    musica: { pista_id: video ? opciones.pista_id ?? null : null, animo: video ? u.musica.animo : '' },
    cierre: h.cierre,
    fuentes: [...new Set([h.fuente, ...(opciones.fuentes ?? [])].filter(Boolean))],
  }
}
