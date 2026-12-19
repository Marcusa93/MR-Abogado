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

export interface VeredictoTarea { id: string; decision: DecisionTarea; motivo: string; dias?: number; evidencia?: string }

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
    const evidencia = /^\d{4}-\d{2}-\d{2}$/.test(String(o.evidencia ?? '')) ? String(o.evidencia) : undefined
    out.push({
      id, decision, motivo: String(o.motivo ?? '').slice(0, 300),
      ...(decision === 'reprogramar' ? { dias } : {}), ...(evidencia ? { evidencia } : {}),
    })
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
  const pila = nombreDePersona(nombre)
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

// ── Controles contra errores (20/12/2026) ────────────────────────────────────
// Lo que escribe la IA se coteja contra los datos que se le dieron: fechas, montos, teléfonos y mails que no figuran,
// nombres equivocados, promesas de resultado o la parte cambiada son errores. El texto se rehace una vez con la
// corrección; si sigue mal, no se propone (o, en el informe, se muestra con la advertencia).

/** Datos del estudio: la única fuente que pueden usar los agentes. Copia de webabogado src/data/estudio.ts y areas.ts. */
export const ESTUDIO = {
  nombre: 'Estudio Jurídico Marco Rossi',
  direccion: '24 de Septiembre 717, piso 1, oficina D (Edificio Diplomatic), San Miguel de Tucumán',
  horario: 'lunes a viernes de 8 a 14 h y de 17 a 20 h, con turno previo',
  whatsapp: '+54 9 381 300-7791',
  web: 'marcorossi.com.ar',
  areas: ['laboral y ART', 'civil y daños', 'penal', 'previsional', 'salud', 'empresas y sociedades', 'derecho digital'],
  primeraConsulta: 'diagnóstico inicial de 20 minutos por videollamada, sin cargo y sin compromiso; se reserva en marcorossi.com.ar/agendar',
} as const

export function fichaEstudio(): string {
  return [
    `Nombre: ${ESTUDIO.nombre}`, `Oficina: ${ESTUDIO.direccion}`, `Horario: ${ESTUDIO.horario}`,
    `WhatsApp: ${ESTUDIO.whatsapp}`, `Web: ${ESTUDIO.web}`, `Áreas: ${ESTUDIO.areas.join(', ')}`,
    `Primera consulta: ${ESTUDIO.primeraConsulta}`,
    'Honorarios: no se informan por escrito; se hablan en el diagnóstico según el caso.',
  ].join('\n')
}

/** Nombre de pila solo si parece un nombre de persona (sin números ni códigos); si no, vacío. */
export function nombreDePersona(nombre: string | null | undefined): string {
  const n = (nombre ?? '').trim()
  if (!n || /\d/.test(n) || !/^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ' .-]{2,}$/.test(n)) return ''
  const pila = n.split(/\s+/)[0]
  return pila.length >= 2 ? pila.charAt(0).toUpperCase() + pila.slice(1).toLowerCase() : ''
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

interface Fecha { d: number; m: number; a?: number; crudo: string }

function anio(a: string | undefined): number | undefined {
  if (!a) return undefined
  const n = Number(a)
  return a.length === 2 ? 2000 + n : n
}

/** Fechas escritas en el texto: 5/3, 05/03/2026, 2026-03-05, «5 de marzo (de 2026)». */
export function fechasEn(texto: string): Fecha[] {
  const out: Fecha[] = []
  for (const r of texto.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) out.push({ a: Number(r[1]), m: Number(r[2]), d: Number(r[3]), crudo: r[0] })
  for (const r of texto.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/g)) {
    const d = Number(r[1]), m = Number(r[2])
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12) out.push({ d, m, a: anio(r[3]), crudo: r[0] })
  }
  const re = new RegExp(`\\b(\\d{1,2})(?:º|°)? de (${MESES.join('|')})(?: (?:de|del) (\\d{4}))?`, 'gi')
  for (const r of texto.matchAll(re)) out.push({ d: Number(r[1]), m: MESES.indexOf(r[2].toLowerCase()) + 1, a: anio(r[3]), crudo: r[0] })
  return out
}

/** Montos de dinero: $ 2.345.000, USD 300, 150.000 pesos. Devuelve la parte entera. */
export function montosEn(texto: string): { valor: number; crudo: string }[] {
  const out: { valor: number; crudo: string }[] = []
  const re = /(?:\$|USD|U\$S|US\$)\s?(\d[\d.,]*)|(\d[\d.,]*)\s?(?:pesos|dólares|dolares)/gi
  for (const r of texto.matchAll(re)) {
    const v = entero(r[1] ?? r[2])
    if (v !== null) out.push({ valor: v, crudo: r[0].trim() })
  }
  return out
}

function entero(s: string): number | null {
  let x = s.replace(/[.,]$/, '')
  if (/^\d+\.\d{1,2}$/.test(x)) x = x.split('.')[0]          // 2345000.00 (decimal con punto, como en la base)
  else x = x.replace(/,\d{1,2}$/, '').replace(/[.,]/g, '')   // 2.345.000,00
  const n = Number(x)
  return Number.isFinite(n) ? n : null
}

/** Números largos de la fuente, para cotejar montos (los saldos vienen sin $). */
function numerosEn(texto: string): Set<number> {
  const s = new Set<number>()
  for (const r of texto.matchAll(/\d[\d.,]*/g)) { const v = entero(r[0]); if (v !== null) s.add(v) }
  return s
}

function telefonosEn(texto: string): string[] {
  return [...texto.matchAll(/(?:\+?\d[\d\s-]{7,}\d)/g)].map((r) => r[0].trim())
    .filter((t) => !/^\d{4}-\d{2}-\d{2}$/.test(t)).map((t) => t.replace(/\D/g, '')).filter((d) => d.length >= 8)
}

export interface OpcionesControl {
  /** Todo lo que la IA recibió como datos (y lo que dijo la persona). */
  fuente: string
  /** Nombre de pila con el que tiene que saludar; '' = sin nombre confiable (debe saludar sin nombre). */
  nombre?: string
  /** Nombres que no pueden aparecer (otros abogados, personal). */
  prohibidos?: string[]
  /** De qué lado está el estudio en el juicio. */
  parte?: 'actora' | 'demandada' | null
}

/** Devuelve la lista de problemas del texto; vacía si está bien. */
export function controlarTexto(texto: string, o: OpcionesControl): string[] {
  const problemas: string[] = []
  const fuente = `${o.fuente}\n${fichaEstudio()}`
  const fechasFuente = fechasEn(fuente)
  for (const f of fechasEn(texto)) {
    const ok = fechasFuente.some((g) => g.d === f.d && g.m === f.m && (!f.a || !g.a || f.a === g.a))
    if (!ok) problemas.push(`Menciona la fecha «${f.crudo}», que no figura en los datos.`)
  }
  const nums = numerosEn(fuente)
  for (const m of montosEn(texto)) {
    if (!nums.has(m.valor)) problemas.push(`Menciona el monto «${m.crudo}», que no figura en los datos.`)
  }
  const telsFuente = telefonosEn(fuente).map((t) => t.slice(-7))
  for (const t of telefonosEn(texto)) {
    if (!telsFuente.includes(t.slice(-7))) problemas.push('Menciona un teléfono que no figura en los datos.')
  }
  for (const r of texto.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)) {
    if (!fuente.toLowerCase().includes(r[0].toLowerCase())) problemas.push(`Menciona el mail «${r[0]}», que no figura en los datos.`)
  }
  if (o.nombre !== undefined) {
    const saludo = texto.trim().match(/^(?:hola|buen(?:os|as) (?:días|dias|tardes|noches))\s+([A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+)/i)
    const dicho = saludo?.[1] ?? ''
    if (o.nombre && dicho && dicho.toLowerCase() !== o.nombre.toLowerCase()) problemas.push(`Saluda a «${dicho}», pero la persona se llama ${o.nombre}.`)
    if (!o.nombre && dicho && !/^(c[oó]mo|qu[eé])$/i.test(dicho)) problemas.push(`Saluda a «${dicho}», pero no hay un nombre confiable: saludá sin nombre.`)
  }
  for (const p of o.prohibidos ?? []) {
    if (p.trim().length >= 5 && texto.toLowerCase().includes(p.toLowerCase())) problemas.push(`Nombra a «${p}», que no puede aparecer en el mensaje.`)
  }
  if (/vamos a ganar|seguro que (?:vas a |vamos a )?(?:gan|cobr)|te garantiz|garantizamos|sin duda(?:s)? (?:vas|vamos) a/i.test(texto)) {
    problemas.push('Promete un resultado.')
  }
  if (o.parte === 'actora' && /te demandaron|demanda en tu contra|juicio en tu contra|te iniciaron/i.test(texto)) {
    problemas.push('Confunde la parte: el cliente es quien demandó (parte actora).')
  }
  if (o.parte === 'demandada' && /(?:tu|nuestra) demanda\b|demandaste|iniciamos (?:la|el) (?:demanda|juicio)/i.test(texto)) {
    problemas.push('Confunde la parte: al cliente lo demandaron (parte demandada).')
  }
  return [...new Set(problemas)]
}

/** ¿El plazo calculado es creíble para cargarlo solo? Devuelve el motivo si no. */
export function plazoDudoso(vence: string, hoy: string, feriados: Set<string> = new Set()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(vence)) return 'la fecha de vencimiento no es válida'
  if (vence < hoy) return 'la fecha de vencimiento ya pasó'
  if (diasEntre(hoy, vence) > 120) return 'vence en más de 120 días, raro para un plazo procesal'
  const dow = new Date(`${vence}T12:00:00Z`).getUTCDay()
  if (dow === 0 || dow === 6) return 'cae en fin de semana'
  if (feriados.has(vence)) return 'cae en un día inhábil'
  return null
}
