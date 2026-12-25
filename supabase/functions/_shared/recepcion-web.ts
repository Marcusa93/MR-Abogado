// Recepción de la web (marcorossi.com.ar/contanos-tu-caso): reglas sin APIs de Deno, testeadas en
// frontend/src/test/recepcion-web.test.ts. Las usa ingesta-web/recepcion.ts.

import { telefonoWhatsApp } from './agentes-core.ts'

export const MAX_SEGUNDOS_AUDIO = 180
export const MAX_BYTES_AUDIO = 6 * 1024 * 1024
export const MAX_AUDIOS_POR_RECEPCION = 8
/** El audio se borra a los 30 días si la persona no pasó a ser cliente (lo dice la página y /privacidad). */
export const DIAS_AUDIO = 30
/** Sin mensajes nuevos en este tiempo, la recepción se da por cortada y se avisa al equipo. */
export const MINUTOS_A_MEDIAS = 30

export const PREFIJO_AUDIO = 'recepcion-web-'
const ABC = '23456789ABCDEFGHJKMNPQRSTVWXYZ' // sin 0, 1, I, L, O ni U: se dicta sin confusiones

export type MensajeRecepcion = { role: 'user' | 'assistant'; content: string }

/** Código corto que la persona manda por WhatsApp: MR-7K4QX. */
export function codigoRecepcion(azar: Uint8Array): string {
  return `MR-${Array.from(azar.slice(0, 5), (b) => ABC[b % ABC.length]).join('')}`
}

export function leerInicio(b: Record<string, unknown>): { nombre: string; telefono: string } | string {
  const nombre = typeof b.nombre === 'string' ? b.nombre.replace(/\s+/g, ' ').trim().slice(0, 120) : ''
  const telefono = typeof b.telefono === 'string' ? telefonoWhatsApp(b.telefono.slice(0, 40)) : null
  if (nombre.length < 2 || !/\p{L}{2}/u.test(nombre)) return 'Escribí tu nombre.'
  if (!telefono) return 'Revisá el número de WhatsApp: tiene que llevar el código de área (por ejemplo, 381 555 1234).'
  if (b.acepta !== true) return 'Falta aceptar que el estudio reciba tu consulta.'
  return { nombre, telefono: `+${telefono}` }
}

/** Formato con que graba el navegador → tipo limpio y extensión; null si no es un audio que aceptamos. */
export function tipoAudio(mime: string): { mime: string; ext: string } | null {
  const m = mime.split(';')[0].trim().toLowerCase()
  if (m === 'audio/webm' || m === 'video/webm') return { mime: 'audio/webm', ext: 'webm' }
  if (m === 'audio/mp4' || m === 'audio/x-m4a' || m === 'audio/aac') return { mime: 'audio/mp4', ext: 'm4a' }
  if (m === 'audio/ogg') return { mime: 'audio/ogg', ext: 'ogg' }
  return null
}

export function leerMensajes(v: unknown): MensajeRecepcion[] {
  if (!Array.isArray(v)) return []
  return v
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-40)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }))
}

type Datos = { area?: unknown; resumen?: unknown; urgente?: unknown }

/** Lo que se suma a los hechos de la consulta al terminar la recepción, o cuando quedó a medias. */
export function lineasNota(r: { nombre: string; telefono: string; codigo: string; mensajes: MensajeRecepcion[]; datos: Datos }, completa: boolean): string[] {
  const resumen = typeof r.datos.resumen === 'string' ? r.datos.resumen.trim() : ''
  const dicho = r.mensajes.filter((m) => m.role === 'user').map((m) => m.content.trim()).join('\n')
  const area = typeof r.datos.area === 'string' && r.datos.area ? r.datos.area : 'sin definir'
  return [
    `Nombre: ${r.nombre}`,
    `WhatsApp: ${r.telefono} (sin confirmar; código ${r.codigo})`,
    `Área: ${area}${r.datos.urgente === true ? ' · URGENTE' : ''}`,
    completa ? '' : 'Se fue antes de terminar la conversación.',
    // Con resumen alcanza: la conversación entera está en la tarjeta «Recepción de la web» de la ficha.
    resumen ? `Resumen (IA): ${resumen}` : `Lo que contó: ${dicho.slice(0, 3000)}`,
  ].filter(Boolean)
}

/** Lo que la web necesita para avisar por Telegram una recepción a medias. */
export function datosAviso(r: { nombre: string; telefono: string; mensajes: MensajeRecepcion[]; datos: Datos | null }) {
  const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const dicho = r.mensajes.filter((m) => m.role === 'user').map((m) => m.content.trim()).join('\n')
  return {
    nombre: r.nombre, telefono: r.telefono, area: texto(r.datos?.area), urgente: r.datos?.urgente === true,
    resumen: texto(r.datos?.resumen).slice(0, 900), dicho: dicho.slice(0, 900),
  }
}

const INVENTOS = [
  /subt[ií]tulos? (realizados|hechos|por)/i, /amara\.org/i, /gracias por (ver|mirar)/i, /suscr[ií]bete/i,
  /^\s*(\.|…|gracias\.?|m[uú]sica|\[.*\])\s*$/i,
]
type Segmento = { text?: string; no_speech_prob?: number; avg_logprob?: number; compression_ratio?: number }

/** Texto de la transcripción sin las frases que Whisper inventa cuando hay silencio o ruido. */
export function textoDeSegmentos(segmentos: Segmento[]): string {
  return segmentos
    .filter((s) => !((s.no_speech_prob ?? 0) > 0.6 && (s.avg_logprob ?? 0) < -0.8) && (s.compression_ratio ?? 0) < 2.6)
    .map((s) => (s.text ?? '').trim())
    .filter((t) => t && !INVENTOS.some((re) => re.test(t)))
    .join(' ')
}
