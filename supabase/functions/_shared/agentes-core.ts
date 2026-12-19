// Lógica pura de los agentes del estudio (function `agentes`), testeada en frontend/src/test/agentes-core.test.ts.
// Sin Deno ni red: fechas, textos y lectura de lo que devuelve la IA.

/** Fecha AAAA-MM-DD en Argentina. */
export function hoyArgentina(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(ahora)
}

/** Suma días hábiles (lunes a viernes; los feriados se pasan aparte). */
export function sumarHabiles(desde: string, dias: number, feriados: Set<string> = new Set()): string {
  const d = new Date(`${desde}T12:00:00Z`)
  let n = 0
  while (n < Math.max(1, dias)) {
    d.setUTCDate(d.getUTCDate() + 1)
    const dow = d.getUTCDay()
    const iso = d.toISOString().slice(0, 10)
    if (dow !== 0 && dow !== 6 && !feriados.has(iso)) n++
  }
  return d.toISOString().slice(0, 10)
}

export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000)
}

export function fechaCorta(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}

export function nombrePila(nombre: string | null | undefined): string {
  return (nombre ?? '').trim().split(/\s+/)[0] ?? ''
}

/** Saca el primer objeto o arreglo JSON de la respuesta del modelo (a veces viene con ```json). */
export function leerJson<T>(texto: string): T | null {
  const limpio = texto.replace(/```(?:json)?/gi, '').trim()
  const ini = limpio.search(/[[{]/)
  if (ini < 0) return null
  const cierre = limpio[ini] === '[' ? ']' : '}'
  const fin = limpio.lastIndexOf(cierre)
  if (fin <= ini) return null
  try { return JSON.parse(limpio.slice(ini, fin + 1)) as T } catch { return null }
}

// ── Ordenador de tareas ──────────────────────────────────────────────────────

export type DecisionTarea = 'cerrar' | 'reprogramar' | 'mantener'

export interface VeredictoTarea { id: string; decision: DecisionTarea; motivo: string; dias?: number }

/** Normaliza lo que contestó la IA: solo ids conocidos, decisiones válidas y días entre 1 y 30. */
export function leerVeredictos(texto: string, idsValidos: string[]): VeredictoTarea[] {
  const crudo = leerJson<unknown>(texto)
  const lista = Array.isArray(crudo) ? crudo : (crudo && typeof crudo === 'object' && Array.isArray((crudo as { tareas?: unknown }).tareas))
    ? (crudo as { tareas: unknown[] }).tareas : []
  const validos = new Set(idsValidos)
  const out: VeredictoTarea[] = []
  for (const v of lista) {
    if (!v || typeof v !== 'object') continue
    const o = v as Record<string, unknown>
    const id = String(o.id ?? '')
    const decision = String(o.decision ?? '') as DecisionTarea
    if (!validos.has(id) || !['cerrar', 'reprogramar', 'mantener'].includes(decision)) continue
    const dias = Math.min(30, Math.max(1, Math.round(Number(o.dias) || 5)))
    out.push({ id, decision, motivo: String(o.motivo ?? '').slice(0, 300), ...(decision === 'reprogramar' ? { dias } : {}) })
  }
  return out
}

// ── Seguimiento y cobranza ───────────────────────────────────────────────────

/** Teléfono para wa.me: solo dígitos, con 549 para celulares argentinos cargados sin código de país. */
export function telefonoWhatsApp(tel: string | null | undefined): string | null {
  let d = (tel ?? '').replace(/\D/g, '')
  if (!d) return null
  if (d.startsWith('00')) d = d.slice(2)
  if (d.startsWith('0')) d = d.slice(1)
  if (d.startsWith('54')) {
    if (!d.startsWith('549')) d = `549${d.slice(2)}`
  } else {
    d = `549${d}`
  }
  // El 15 de los celulares cargados a la antigua (0381 15 5123456): sobra solo si el número quedó largo.
  if (d.length > 13) d = d.replace(/^549(\d{2,4})15(\d{6,8})$/, '549$1$2')
  return d.length >= 12 && d.length <= 13 ? d : null
}

export function enlaceWhatsApp(tel: string, texto: string): string {
  return `https://wa.me/${tel}?text=${encodeURIComponent(texto)}`
}

export function pesos(n: number): string {
  return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n)
}

/** Recordatorio de pago, cordial y sin tono de intimación. */
export function mensajeCobro(nombre: string | null, vencidoArs: number, vencidoUsd: number): string {
  const pila = nombrePila(nombre)
  const montos = [vencidoArs > 0 ? pesos(vencidoArs) : '', vencidoUsd > 0 ? `USD ${Math.round(vencidoUsd)}` : ''].filter(Boolean).join(' y ')
  return `Hola${pila ? ` ${pila}` : ''}, cómo estás. Te escribo del Estudio Jurídico Marco Rossi para recordarte que quedó pendiente `
    + `${montos} de honorarios. Si ya lo abonaste, avisanos así lo registramos y disculpá la molestia. `
    + 'Cualquier cosa que necesites para organizar el pago, lo hablamos. Gracias.'
}

/** Qué consultas merecen un mensaje de seguimiento hoy. */
export function consultaParaSeguir(c: {
  estado: string; seguimiento_el: string | null; estado_changed_at: string; recordatorio_enviado_at: string | null; telefono: string | null
}, hoy: string): boolean {
  if (!telefonoWhatsApp(c.telefono)) return false
  if (['convertida', 'resuelta', 'descartada'].includes(c.estado)) return false
  if (c.recordatorio_enviado_at && diasEntre(c.recordatorio_enviado_at.slice(0, 10), hoy) < 7) return false
  if (c.seguimiento_el) return c.seguimiento_el <= hoy
  const quieta = diasEntre(c.estado_changed_at.slice(0, 10), hoy)
  return ['presupuestada', 'requiere_info'].includes(c.estado) && quieta >= 5 && quieta <= 60
}
