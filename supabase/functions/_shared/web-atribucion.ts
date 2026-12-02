// Atribución de las consultas que llegan desde el sitio público (ingesta-web):
// de dónde vino la persona antes de escribir o reservar. Se guarda en
// consultas.origen_web y se resume en la nota de la consulta.
//
// El sitio (webabogado-produccion) manda, opcional, en los dos tipos de payload:
//   atribucion: { fuente?, referrer?, entrada?, utm_source?, utm_medium?, utm_campaign?, boton? }
//   - fuente:   canal normalizado ('Google', 'Instagram', 'directo'...)
//   - referrer: solo el host (si llega una URL, se le saca el host)
//   - entrada:  ruta por la que entró ('/areas/laboral-y-art'), sin query ni hash
//   - boton:    botón que usó (WhatsApp flotante, Agendar del encabezado...)
// Cada campo se recorta a 120 caracteres; las claves desconocidas se ignoran.
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/web-clientes.test.ts.

export const MAX_CAMPO_ATRIBUCION = 120

export interface Atribucion {
  fuente?: string
  referrer?: string
  entrada?: string
  utm_source?: string
  utm_medium?: string
  utm_campaign?: string
  boton?: string
}

const CAMPOS_LIBRES = ['fuente', 'utm_source', 'utm_medium', 'utm_campaign', 'boton'] as const

// deno-lint-ignore no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/g

function limpio(v: unknown): string {
  if (typeof v !== 'string') return ''
  return v.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_CAMPO_ATRIBUCION)
}

function host(v: unknown): string {
  let s = limpio(v).toLowerCase()
  if (!s) return ''
  if (s.includes('://')) {
    try { s = new URL(s).hostname } catch { return '' }
  }
  s = s.split(/[/?#]/)[0] ?? ''
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?$/.test(s) ? s : ''
}

function ruta(v: unknown): string {
  let s = typeof v === 'string' ? v.replace(CONTROL, '').trim() : ''
  if (!s) return ''
  if (s.includes('://')) {
    try { s = new URL(s).pathname } catch { return '' }
  }
  // La query y el hash pueden traer datos de la persona: no se guardan.
  s = s.split(/[?#]/)[0] ?? ''
  if (!s) return ''
  if (!s.startsWith('/')) s = `/${s}`
  return s.slice(0, MAX_CAMPO_ATRIBUCION)
}

/** Valida el campo `atribucion` del payload. Devuelve null si no trae nada usable. */
export function leerAtribucion(v: unknown): Atribucion | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const b = v as Record<string, unknown>
  const a: Atribucion = {}
  for (const k of CAMPOS_LIBRES) {
    const s = limpio(b[k])
    if (s) a[k] = s
  }
  const r = host(b.referrer)
  if (r) a.referrer = r
  const e = ruta(b.entrada)
  if (e) a.entrada = e
  return Object.keys(a).length ? a : null
}

/** "Llegó desde Google por /areas/laboral-y-art (campaña: x, botón: y)". Vacío si no hay datos. */
export function describirOrigen(a: Atribucion | null | undefined): string {
  if (!a) return ''
  const fuente = a.fuente ?? a.utm_source ?? a.referrer ?? ''
  let s = !fuente ? '' : fuente.toLowerCase() === 'directo' ? 'Llegó directo' : `Llegó desde ${fuente}`
  if (a.entrada) s = `${s || 'Llegó'} por ${a.entrada}`
  const extras = [
    a.utm_campaign ? `campaña: ${a.utm_campaign}` : '',
    a.boton ? `botón: ${a.boton}` : '',
  ].filter(Boolean)
  if (!extras.length) return s
  return s ? `${s} (${extras.join(', ')})` : `Origen web: ${extras.join(', ')}`
}

/** Fuentes del sitio (src/lib/atribucion.ts de la web) → consultas.origen («cómo nos conoció»). */
const ORIGEN_POR_FUENTE: Record<string, string> = {
  instagram: 'instagram', facebook: 'facebook', linkedin: 'linkedin', youtube: 'youtube', whatsapp: 'whatsapp',
  tiktok: 'tiktok', google: 'google', bing: 'google', duckduckgo: 'google', chatgpt: 'ia', perplexity: 'ia',
  directo: 'sitio',
}

/** El origen de la consulta según la atribución del sitio, o null si no se sabe (p. ej. «Mail del estudio»). */
export function origenDeAtribucion(a: Atribucion | null | undefined): string | null {
  const f = (a?.fuente ?? a?.utm_source ?? '').trim().toLowerCase()
  return ORIGEN_POR_FUENTE[f] ?? null
}
