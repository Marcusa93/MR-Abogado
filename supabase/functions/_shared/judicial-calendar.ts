// ─── Calculadora de plazos procesales — Tucumán, Argentina ───────────────────
//
// Regla general (CPCC Tucumán):
//   Firma  : fecha indicada en el documento.
//   Notificación: PRIMER DÍA HÁBIL posterior a la firma (las cédulas se
//                 diligencian solo en días hábiles).
//   Primer día procesal: PRIMER DÍA HÁBIL posterior a la notificación.
//   Los N días del plazo se cuentan a partir de ahí.
//
// Días inhábiles descontados:
//   • Sábados y domingos
//   • Feriados nacionales (inamovibles + movibles + Semana Santa + Carnaval)
//   • Períodos de feria judicial informados por la tabla feria_judicial de la BD

// ── Tipos públicos ────────────────────────────────────────────────────────────

export interface FeriaPeriod {
  inicio: string // YYYY-MM-DD
  fin:    string // YYYY-MM-DD
}

// ── Helpers de fecha UTC ──────────────────────────────────────────────────────

function shiftUTC(date: Date, days: number): Date {
  return new Date(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() + days,
  ))
}

function isoUTC(date: Date): string {
  return date.toISOString().slice(0, 10)
}

// ── Semana Santa (algoritmo Meeus/Jones/Butcher) ──────────────────────────────

function easterUTC(year: number): Date {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day   = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(Date.UTC(year, month - 1, day))
}

// ── Traslado de feriados al lunes más cercano ─────────────────────────────────
// mar/mié → lunes anterior; jue/vie → lunes siguiente; sáb → lunes +2; dom → lunes +1

function nearestMonday(date: Date): Date {
  const dow = date.getUTCDay()
  if (dow === 1) return date
  if (dow === 0) return shiftUTC(date, 1)
  if (dow === 6) return shiftUTC(date, 2)
  if (dow <= 3)  return shiftUTC(date, 1 - dow)
  return shiftUTC(date, 8 - dow)
}

// ── Feriados nacionales argentinos ────────────────────────────────────────────

function buildHolidaySet(year: number): Set<string> {
  const h = new Set<string>()

  // Inamovibles
  ;[
    [1, 1],   // Año Nuevo
    [3, 24],  // Día Nacional de la Memoria
    [4, 2],   // Veteranos de Malvinas
    [5, 1],   // Día del Trabajador
    [5, 25],  // Revolución de Mayo
    [6, 20],  // Bandera
    [7, 9],   // Independencia
    [12, 8],  // Inmaculada Concepción
    [12, 25], // Navidad
  ].forEach(([m, d]) => {
    h.add(`${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
  })

  // Trasladables — se agrega tanto la fecha fija como el lunes trasladado
  ;[
    [8, 17],  // Paso a la Inmortalidad del Gral. San Martín
    [10, 12], // Diversidad Cultural
    [11, 20], // Soberanía Nacional
  ].forEach(([m, d]) => {
    const fixed = new Date(Date.UTC(year, m - 1, d))
    h.add(isoUTC(fixed))
    h.add(isoUTC(nearestMonday(fixed)))
  })

  // Semana Santa
  const easter = easterUTC(year)
  h.add(isoUTC(shiftUTC(easter, -3))) // Jueves Santo
  h.add(isoUTC(shiftUTC(easter, -2))) // Viernes Santo

  // Carnaval
  h.add(isoUTC(shiftUTC(easter, -48))) // Lunes de Carnaval
  h.add(isoUTC(shiftUTC(easter, -47))) // Martes de Carnaval

  return h
}

const holidayCache = new Map<number, Set<string>>()
function getHolidays(year: number): Set<string> {
  if (!holidayCache.has(year)) holidayCache.set(year, buildHolidaySet(year))
  return holidayCache.get(year)!
}

// ── API de feriados nacionales ────────────────────────────────────────────────
// Fuente: https://api.argentinadatos.com/v1/feriados/{year}
// Retorna [] si falla (caída de red, timeout). Los feriados hardcodeados siguen activos.

export async function fetchFeriadosArgentina(year: number, timeoutMs = 4000): Promise<string[]> {
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    const res = await fetch(`https://api.argentinadatos.com/v1/feriados/${year}`, { signal: ctrl.signal, headers: { 'User-Agent': 'MR-Abogado/1.0', Accept: 'application/json' } })
    clearTimeout(timer)
    if (!res.ok) return []
    const data = await res.json() as Array<{ fecha?: string }>
    return Array.isArray(data)
      ? data.filter(f => typeof f.fecha === 'string').map(f => f.fecha as string)
      : []
  } catch {
    return []
  }
}

// ── Feriados provinciales Tucumán ─────────────────────────────────────────────
// Solo los fijos; los que coinciden con inamovibles nacionales ya están cubiertos.

export function getTucumanProvincialFeriados(year: number): string[] {
  const y = String(year)
  return [
    `${y}-09-24`, // Batalla de Tucumán (Ley prov. 7727)
  ]
}

// ── Calendario desde la base (tabla dias_inhabiles + feria_judicial) ─────────
// Fuente de verdad: nacionales (API oficial, se sincronizan solos), provinciales
// de Tucumán y los días que la Corte declara inhábiles (cargados por el estudio).

const ANIOS_EN_BD = new Set<number>()

export interface CalendarioJudicial {
  ferias: FeriaPeriod[]
  feriados: Set<string>
}

// deno-lint-ignore no-explicit-any
type Admin = any

/** Trae nacionales de la API y los guarda. Devuelve cuántos guardó. */
export async function sincronizarFeriadosNacionales(admin: Admin, year: number): Promise<number> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 5000)
  try {
    const res = await fetch(`https://api.argentinadatos.com/v1/feriados/${year}`, { signal: ctrl.signal, headers: { 'User-Agent': 'MR-Abogado/1.0', Accept: 'application/json' } })
    if (!res.ok) return 0
    const data = await res.json() as Array<{ fecha?: string; nombre?: string; tipo?: string }>
    const rows = (Array.isArray(data) ? data : [])
      .filter(f => typeof f.fecha === 'string' && f.fecha.startsWith(String(year)))
      .map(f => ({ fecha: f.fecha, ambito: 'nacional', descripcion: f.nombre ?? 'Feriado nacional', fuente: 'api', referencia: f.tipo ?? null }))
    if (!rows.length) return 0
    const { error } = await admin.from('dias_inhabiles').upsert(rows, { onConflict: 'fecha,ambito', ignoreDuplicates: true })
    return error ? 0 : rows.length
  } catch {
    return 0
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Calendario judicial completo para calcular plazos. Si a un año le faltan los
 * nacionales, los baja de la API. Si la tabla no responde, cae a la lista fija + API.
 */
export async function cargarCalendarioJudicial(admin: Admin): Promise<CalendarioJudicial> {
  const anio = new Date().getUTCFullYear()
  const { data: feriaRows } = await admin.from('feria_judicial').select('inicio, fin').order('inicio', { ascending: true })
  const ferias = (feriaRows ?? []) as FeriaPeriod[]
  const leer = () => admin.from('dias_inhabiles').select('fecha, ambito, inhabil')
    .gte('fecha', `${anio - 1}-01-01`).lte('fecha', `${anio + 1}-12-31`)
  let { data, error } = await leer()
  if (error) {
    const [a, b] = await Promise.all([fetchFeriadosArgentina(anio), fetchFeriadosArgentina(anio + 1)])
    return { ferias, feriados: new Set([...a, ...b, ...getTucumanProvincialFeriados(anio), ...getTucumanProvincialFeriados(anio + 1)]) }
  }
  type Fila = { fecha: string; ambito: string; inhabil: boolean }
  const conNacionales = (filas: Fila[], y: number) => filas.some(f => f.ambito === 'nacional' && f.fecha.startsWith(String(y)))
  let filas = (data ?? []) as Fila[]
  const faltan = [anio, anio + 1].filter(y => !conNacionales(filas, y))
  if (faltan.length) {
    const n = await Promise.all(faltan.map(y => sincronizarFeriadosNacionales(admin, y)))
    if (n.some(x => x > 0)) { ({ data } = await leer()); filas = (data ?? []) as Fila[] }
  }
  for (const y of [anio - 1, anio, anio + 1]) if (conNacionales(filas, y)) ANIOS_EN_BD.add(y)
  // Un día marcado "hábil" (inhabil=false) en cualquier ámbito gana sobre los demás
  const habilitados = new Set(filas.filter(f => !f.inhabil).map(f => f.fecha))
  const feriados = new Set(filas.filter(f => f.inhabil && !habilitados.has(f.fecha)).map(f => f.fecha))
  // Años sin datos en la tabla: lista fija de provinciales
  for (const y of [anio, anio + 1]) if (!ANIOS_EN_BD.has(y)) getTucumanProvincialFeriados(y).forEach(d => feriados.add(d))
  return { ferias, feriados }
}

// ── Verificación de feria para una fecha ─────────────────────────────────────

function isInFeria(date: Date, periods: FeriaPeriod[]): boolean {
  const iso = isoUTC(date)
  return periods.some(p => iso >= p.inicio && iso <= p.fin)
}

// ── API pública ───────────────────────────────────────────────────────────────

export function isHabilDay(date: Date, feriaPeriods: FeriaPeriod[], extraHolidays?: Set<string>): boolean {
  const dow = date.getUTCDay()
  if (dow === 0 || dow === 6) return false
  if (isInFeria(date, feriaPeriods)) return false
  const iso = isoUTC(date)
  // La lista fija solo se usa para los años que la tabla dias_inhabiles no cubre
  if (!ANIOS_EN_BD.has(date.getUTCFullYear()) && getHolidays(date.getUTCFullYear()).has(iso)) return false
  if (extraHolidays?.has(iso)) return false
  return true
}

function primerHabilDesde(from: Date, feriaPeriods: FeriaPeriod[], extraHolidays?: Set<string>): Date {
  let d = new Date(from)
  for (let i = 0; i < 400; i++) {
    if (isHabilDay(d, feriaPeriods, extraHolidays)) return d
    d = shiftUTC(d, 1)
  }
  return d
}

// Calcula el vencimiento de un plazo procesal.
//
// Regla procesal (CPCC Tucumán):
//   1. Firma: día indicado en la actuación.
//   2. Notificación: PRIMER DÍA HÁBIL posterior a la firma.
//      (Las cédulas solo se diligencian en días hábiles.)
//   3. Primer día a efectos procesales: PRIMER DÍA HÁBIL posterior a la notificación.
//   4. Desde ese día se cuentan los N días del plazo.
//
// Ejemplo — firma 08/07/2026, feria 09–24/07:
//   Notificación  → 27/07 (lunes, primer hábil tras la feria + fin de semana)
//   Primer día    → 28/07 (martes)
//   5 días hábiles → vence 03/08
//
// fechaActuacion : YYYY-MM-DD
// dias           : entero positivo
// habiles        : true = días hábiles | false = días corridos
// feriaPeriods   : períodos de feria de la tabla feria_judicial

/**
 * Vencimiento de un plazo procesal.
 * - desde 'firma' (default): la fecha es la de la actuación; se notifica el primer hábil siguiente y el
 *   plazo empieza el hábil que sigue a la notificación (estimación cuando no se conoce el depósito).
 * - desde 'notificacion': la fecha es el depósito en el casillero (la notificación); el primer día del
 *   plazo es el primer hábil subsiguiente al depósito. Es lo que corresponde para sae_notificaciones.
 */
export function calcularVencimiento(
  fechaActuacion: string,
  dias: number,
  habiles: boolean,
  feriaPeriods: FeriaPeriod[],
  extraHolidays?: Set<string>,
  desde: 'firma' | 'notificacion' = 'firma',
): string | null {
  if (!fechaActuacion || !Number.isInteger(dias) || dias <= 0) return null

  const parts = fechaActuacion.split('-').map(Number)
  if (parts.length !== 3) return null
  const [y, m, d] = parts
  const base = new Date(Date.UTC(y, m - 1, d, 12))
  if (isNaN(base.getTime())) return null

  // Notificación: el depósito mismo, o el primer hábil posterior a la firma
  // (art. 199 CPCyC 9.531: depósito en día inhábil → notificado el primer hábil siguiente)
  const notificacion = desde === 'notificacion'
    ? primerHabilDesde(base, feriaPeriods, extraHolidays)
    : primerHabilDesde(shiftUTC(base, 1), feriaPeriods, extraHolidays)

  // Primer día procesal = primer hábil posterior a la notificación
  const primerDia = primerHabilDesde(shiftUTC(notificacion, 1), feriaPeriods, extraHolidays)

  if (!habiles) {
    // Días corridos: día 1 = primerDia, día N = primerDia + (N-1) calendarios
    return isoUTC(shiftUTC(primerDia, dias - 1))
  }

  // Días hábiles: primerDia es el día 1; contar N hábiles sucesivos
  let current = new Date(primerDia)
  let counted = 0
  const maxIter = dias * 5 + 400

  for (let i = 0; i < maxIter; i++) {
    if (isHabilDay(current, feriaPeriods, extraHolidays)) {
      counted++
      if (counted === dias) return isoUTC(current)
    }
    current = shiftUTC(current, 1)
  }

  return null
}
