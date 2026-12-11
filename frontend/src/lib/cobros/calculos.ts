// Cobros y gestiones extrajudiciales: etiquetas, colores y cuentas del tablero. Puro (sin Supabase) para que lo usen
// igual la pantalla del estudio y el portal del cliente, y para testearlo.

export type EstadoDeudor = 'nuevo' | 'en_gestion' | 'promesa' | 'plan_pago' | 'pagado' | 'incobrable' | 'judicial'
export type Canal = 'whatsapp' | 'llamada' | 'email' | 'carta_documento' | 'reunion' | 'visita' | 'tramite' | 'nota' | 'sistema'
export type Resultado = 'contactado' | 'no_contesta' | 'promesa_pago' | 'acuerdo' | 'pago' | 'rechazo' | 'dato_erroneo' | 'realizada' | 'pendiente'

export interface DeudorSaldo {
  id: string
  cartera_id: string
  cliente_id?: string
  cartera_nombre?: string
  nombre: string
  documento?: string | null
  telefono?: string | null
  email?: string | null
  domicilio?: string | null
  referencia?: string | null
  concepto?: string | null
  capital: number
  fecha_mora: string
  tasa_interes_mensual?: number | null
  tasa_aplicada?: number
  estado: EstadoDeudor
  proxima_gestion: string | null
  promesa_fecha: string | null
  promesa_monto: number | null
  expediente_id?: string | null
  judicial?: boolean
  motivo_incobrable?: string | null
  notas?: string | null
  interes: number
  pagado: number
  saldo: number
  ultimo_pago: string | null
  pagos?: number
  gestiones: number
  ultima_gestion: string | null
  dias_mora: number
}

export interface PagoCobro { id?: string; deudor_id: string; fecha: string; monto: number; medio?: string | null }

export interface GestionCobro {
  id: string
  deudor_id: string | null
  deudor?: string | null
  canal: Canal
  resultado: Resultado | null
  detalle: string | null
  fecha: string
  proxima_fecha?: string | null
  monto_prometido?: number | null
  autor?: string | null
}

export const ESTADOS: Record<EstadoDeudor, { label: string; color: string; chip: string; activo: boolean }> = {
  nuevo: { label: 'Nuevo', color: '#94a3b8', chip: 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/20', activo: true },
  en_gestion: { label: 'En gestión', color: '#577c8e', chip: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20', activo: true },
  promesa: { label: 'Promesa de pago', color: '#f59e0b', chip: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25', activo: true },
  plan_pago: { label: 'Plan de pago', color: '#8b5cf6', chip: 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/20', activo: true },
  pagado: { label: 'Pagado', color: '#10b981', chip: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25', activo: false },
  incobrable: { label: 'Incobrable', color: '#f43f5e', chip: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20', activo: false },
  judicial: { label: 'Judicial', color: '#01101e', chip: 'bg-zinc-900/10 text-zinc-800 dark:bg-white/10 dark:text-zinc-100 border-zinc-900/20', activo: false },
}
export const ORDEN_ESTADOS: EstadoDeudor[] = ['nuevo', 'en_gestion', 'promesa', 'plan_pago', 'pagado', 'judicial', 'incobrable']

export const CANALES: Record<Canal, string> = {
  whatsapp: 'WhatsApp',
  llamada: 'Llamada',
  email: 'Email',
  carta_documento: 'Carta documento',
  reunion: 'Reunión',
  visita: 'Visita',
  tramite: 'Trámite',
  nota: 'Nota interna',
  sistema: 'Sistema',
}

export const RESULTADOS: Record<Resultado, { label: string; tono: 'ok' | 'mal' | 'neutro' | 'aviso' }> = {
  contactado: { label: 'Contactado', tono: 'neutro' },
  no_contesta: { label: 'No contesta', tono: 'mal' },
  promesa_pago: { label: 'Promesa de pago', tono: 'aviso' },
  acuerdo: { label: 'Acuerdo / plan', tono: 'ok' },
  pago: { label: 'Pago', tono: 'ok' },
  rechazo: { label: 'Se niega', tono: 'mal' },
  dato_erroneo: { label: 'Dato erróneo', tono: 'mal' },
  realizada: { label: 'Realizada', tono: 'neutro' },
  pendiente: { label: 'Pendiente', tono: 'aviso' },
}

/** Resultados que tienen sentido al gestionar un deudor (los otros son de gestiones generales o del sistema). */
export const RESULTADOS_DEUDOR: Resultado[] = ['contactado', 'no_contesta', 'promesa_pago', 'acuerdo', 'rechazo', 'dato_erroneo']

/** Cuándo vuelve a la agenda cada resultado (lo mismo hace el trigger cobros_gestion_agendar). */
export const DIAS_PROXIMA: Partial<Record<Resultado, number>> = {
  no_contesta: 2, contactado: 5, promesa_pago: 3, acuerdo: 30, rechazo: 7, dato_erroneo: 3,
}

const n = (v: unknown) => Number(v ?? 0) || 0

export function pesos(v: number | null | undefined, decimales = false): string {
  return n(v).toLocaleString('es-AR', {
    style: 'currency', currency: 'ARS', minimumFractionDigits: decimales ? 2 : 0, maximumFractionDigits: decimales ? 2 : 0,
  })
}

/** $ 1,2 M · $ 850 k: para ejes y tarjetas chicas. */
export function pesosCorto(v: number): string {
  const x = n(v)
  if (Math.abs(x) >= 1_000_000) return `$ ${(x / 1_000_000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M`
  if (Math.abs(x) >= 1_000) return `$ ${Math.round(x / 1_000).toLocaleString('es-AR')} k`
  return `$ ${Math.round(x).toLocaleString('es-AR')}`
}

export function hoyISO(base = new Date()): string {
  const d = new Date(base.getTime() - base.getTimezoneOffset() * 60_000)
  return d.toISOString().slice(0, 10)
}

export function sumarDias(iso: string, dias: number): string {
  const d = new Date(`${iso}T12:00:00`)
  d.setDate(d.getDate() + dias)
  return hoyISO(d)
}

/** Fecha de calendario (YYYY-MM-DD) a texto corto, sin correrse un día por la zona horaria. */
export function fechaCorta(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`)
  return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : '2-digit' })
}

export function fechaHora(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export interface Kpis {
  deudores: number
  activos: number
  capital: number
  interes: number
  exigible: number
  recuperado: number
  saldoActivo: number
  pctRecupero: number
  promesas: { cantidad: number; monto: number }
  incobrables: { cantidad: number; saldo: number }
  judicial: { cantidad: number; saldo: number }
  pagados: number
  paraHoy: number
  vencidas: number
}

export function calcularKpis(deudores: DeudorSaldo[], hoy = hoyISO()): Kpis {
  let capital = 0, interes = 0, recuperado = 0, saldoActivo = 0
  const promesas = { cantidad: 0, monto: 0 }
  const incobrables = { cantidad: 0, saldo: 0 }
  const judicial = { cantidad: 0, saldo: 0 }
  let activos = 0, pagados = 0, paraHoy = 0, vencidas = 0
  for (const d of deudores) {
    capital += n(d.capital)
    interes += n(d.interes)
    recuperado += n(d.pagado)
    const est = ESTADOS[d.estado]
    if (est?.activo) {
      activos++
      saldoActivo += n(d.saldo)
      if (d.proxima_gestion && d.proxima_gestion <= hoy) {
        paraHoy++
        if (d.proxima_gestion < hoy) vencidas++
      }
    }
    if (d.estado === 'promesa' && d.promesa_fecha && d.promesa_fecha >= hoy) {
      promesas.cantidad++
      promesas.monto += n(d.promesa_monto) || n(d.saldo)
    }
    if (d.estado === 'incobrable') { incobrables.cantidad++; incobrables.saldo += n(d.saldo) }
    if (d.estado === 'judicial') { judicial.cantidad++; judicial.saldo += n(d.saldo) }
    if (d.estado === 'pagado') pagados++
  }
  const exigible = capital + interes
  return {
    deudores: deudores.length, activos, capital, interes, exigible, recuperado, saldoActivo,
    pctRecupero: exigible > 0 ? recuperado / exigible : 0,
    promesas, incobrables, judicial, pagados, paraHoy, vencidas,
  }
}

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

/** Lo cobrado por mes y el acumulado, de los últimos `meses` meses (incluye el actual). */
export function recuperoMensual(pagos: PagoCobro[], meses = 6, hoy = hoyISO()) {
  const [a, m] = hoy.split('-').map(Number) as [number, number]
  const filas: { clave: string; mes: string; cobrado: number; acumulado: number }[] = []
  for (let i = meses - 1; i >= 0; i--) {
    const d = new Date(a, m - 1 - i, 1)
    const clave = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    filas.push({ clave, mes: `${MESES[d.getMonth()]}${d.getFullYear() !== a ? ` ${String(d.getFullYear()).slice(2)}` : ''}`, cobrado: 0, acumulado: 0 })
  }
  const primera = filas[0]?.clave ?? ''
  let previo = 0
  for (const p of pagos) {
    const clave = p.fecha.slice(0, 7)
    const fila = filas.find((f) => f.clave === clave)
    if (fila) fila.cobrado += n(p.monto)
    else if (clave < primera) previo += n(p.monto)
  }
  let acc = previo
  for (const f of filas) { acc += f.cobrado; f.acumulado = acc }
  return filas
}

export const TRAMOS_MORA = [
  { id: '0-30', label: '0 a 30 días', hasta: 30 },
  { id: '31-90', label: '31 a 90', hasta: 90 },
  { id: '91-180', label: '91 a 180', hasta: 180 },
  { id: '181-365', label: '181 a 365', hasta: 365 },
  { id: '365+', label: 'Más de 1 año', hasta: Infinity },
] as const

/** Saldo y cantidad de deudores activos por antigüedad de la mora. */
export function antiguedadMora(deudores: DeudorSaldo[]) {
  const filas = TRAMOS_MORA.map((t) => ({ tramo: t.label, saldo: 0, cantidad: 0 }))
  for (const d of deudores) {
    if (!ESTADOS[d.estado]?.activo) continue
    const i = TRAMOS_MORA.findIndex((t) => n(d.dias_mora) <= t.hasta)
    const fila = filas[i < 0 ? filas.length - 1 : i]
    if (fila) { fila.saldo += n(d.saldo); fila.cantidad++ }
  }
  return filas
}

export function porEstado(deudores: DeudorSaldo[]) {
  return ORDEN_ESTADOS.map((e) => {
    const lista = deudores.filter((d) => d.estado === e)
    return {
      estado: e, label: ESTADOS[e].label, color: ESTADOS[e].color, cantidad: lista.length,
      saldo: lista.reduce((s, d) => s + (e === 'pagado' ? n(d.pagado) : n(d.saldo)), 0),
    }
  }).filter((f) => f.cantidad > 0)
}

export function gestionesPorCanal(gestiones: GestionCobro[], dias = 30, hoy = hoyISO()) {
  const desde = sumarDias(hoy, -dias)
  const cuenta = new Map<Canal, number>()
  for (const g of gestiones) {
    if (g.canal === 'sistema' || g.fecha.slice(0, 10) < desde) continue
    cuenta.set(g.canal, (cuenta.get(g.canal) ?? 0) + 1)
  }
  return [...cuenta.entries()].map(([canal, cantidad]) => ({ canal: CANALES[canal], cantidad })).sort((a, b) => b.cantidad - a.cantidad)
}

/** Más de un año de mora, sin pagos y varias gestiones sin resultado: conviene decidir si es incobrable o va a juicio. */
export function sugerirCierre(d: DeudorSaldo): boolean {
  return ESTADOS[d.estado]?.activo === true && n(d.dias_mora) > 365 && n(d.pagado) === 0 && n(d.gestiones) >= 4
}

/** Semáforo de la agenda: vencida, hoy o próxima. */
export function urgencia(fecha: string | null, hoy = hoyISO()): 'vencida' | 'hoy' | 'proxima' | null {
  if (!fecha) return null
  if (fecha < hoy) return 'vencida'
  if (fecha === hoy) return 'hoy'
  return 'proxima'
}

/** Primer mensaje de WhatsApp a un deudor, en nombre del cliente. Sin signos de apertura. */
export function mensajeDeudor(d: Pick<DeudorSaldo, 'nombre' | 'saldo' | 'concepto' | 'referencia'>, cliente: string): string {
  const nombre = d.nombre
  const motivo = [d.concepto, d.referencia].filter(Boolean).join(' · ')
  return `Hola ${nombre}, le escribimos del Estudio Jurídico Marco Rossi en representación de ${cliente}. `
    + `Registramos un saldo pendiente de ${pesos(d.saldo)}${motivo ? ` por ${motivo}` : ''}. `
    + 'Queremos ayudarle a regularizarlo y podemos acordar un plan de pagos a su medida. Quedamos atentos para coordinar.'
}

/** Resumen corto para mandarle al cliente por WhatsApp. */
export function resumenParaCliente(cartera: string, k: Kpis, gestionesMes: number): string {
  return [
    `Informe de gestión · ${cartera}`,
    `Al ${new Date().toLocaleDateString('es-AR')}:`,
    `Recuperado: ${pesos(k.recuperado)} (${Math.round(k.pctRecupero * 100)} % de lo exigible).`,
    `En gestión: ${k.activos} deudores por ${pesos(k.saldoActivo)}.`,
    k.promesas.cantidad ? `Promesas de pago vigentes: ${k.promesas.cantidad} por ${pesos(k.promesas.monto)}.` : null,
    `Gestiones realizadas en los últimos 30 días: ${gestionesMes}.`,
    k.judicial.cantidad ? `Derivados a juicio: ${k.judicial.cantidad}.` : null,
    k.incobrables.cantidad ? `Considerados incobrables: ${k.incobrables.cantidad}.` : null,
  ].filter(Boolean).join('\n')
}

/**
 * Lee deudores pegados desde Excel o una planilla: una fila por deudor, columnas separadas por tabulación, punto y
 * coma o coma. Reconoce el encabezado si lo hay; si no, toma el orden nombre, documento, teléfono, capital, fecha de
 * mora, referencia, concepto, email.
 */
export function leerPlanilla(texto: string): { filas: NuevoDeudor[]; errores: string[] } {
  const lineas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (!lineas.length) return { filas: [], errores: [] }
  const sep = lineas[0]!.includes('\t') ? '\t' : lineas[0]!.includes(';') ? ';' : ','
  const partir = (l: string) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''))
  const ALIAS: Record<string, keyof NuevoDeudor> = {
    nombre: 'nombre', deudor: 'nombre', apellido: 'nombre', 'nombre y apellido': 'nombre', responsable: 'nombre',
    dni: 'documento', documento: 'documento', cuit: 'documento', cuil: 'documento',
    telefono: 'telefono', teléfono: 'telefono', celular: 'telefono', whatsapp: 'telefono',
    monto: 'capital', capital: 'capital', deuda: 'capital', importe: 'capital', saldo: 'capital',
    fecha: 'fecha_mora', 'fecha de mora': 'fecha_mora', vencimiento: 'fecha_mora', mora: 'fecha_mora', desde: 'fecha_mora',
    referencia: 'referencia', alumno: 'referencia', curso: 'referencia',
    concepto: 'concepto', detalle: 'concepto', cuotas: 'concepto',
    email: 'email', mail: 'email', correo: 'email', domicilio: 'domicilio', direccion: 'domicilio', dirección: 'domicilio',
  }
  const cabecera = partir(lineas[0]!).map((c) => ALIAS[c.toLowerCase()])
  const conCabecera = cabecera.filter(Boolean).length >= 2
  const orden: (keyof NuevoDeudor)[] = conCabecera
    ? cabecera.map((c) => c ?? ('notas' as keyof NuevoDeudor))
    : ['nombre', 'documento', 'telefono', 'capital', 'fecha_mora', 'referencia', 'concepto', 'email']
  const filas: NuevoDeudor[] = []
  const errores: string[] = []
  ;(conCabecera ? lineas.slice(1) : lineas).forEach((l, i) => {
    const celdas = partir(l)
    const f: Record<string, string> = {}
    orden.forEach((campo, j) => { if (celdas[j]) f[campo] = f[campo] ? `${f[campo]} ${celdas[j]}` : celdas[j]! })
    const capital = leerMonto(f.capital ?? '')
    const fecha = leerFecha(f.fecha_mora ?? '')
    if (!f.nombre || capital === null) { errores.push(`Fila ${i + 1 + (conCabecera ? 1 : 0)}: falta el nombre o el monto`); return }
    filas.push({
      nombre: f.nombre, documento: f.documento || null, telefono: f.telefono || null, email: f.email || null,
      domicilio: f.domicilio || null, referencia: f.referencia || null, concepto: f.concepto || null,
      capital, fecha_mora: fecha ?? hoyISO(), notas: f.notas || null,
    })
  })
  return { filas, errores }
}

export interface NuevoDeudor {
  nombre: string
  documento: string | null
  telefono: string | null
  email: string | null
  domicilio: string | null
  referencia: string | null
  concepto: string | null
  capital: number
  fecha_mora: string
  notas: string | null
}

/** «$ 120.000,50», «120000», «120.000» → número. */
export function leerMonto(v: string): number | null {
  const limpio = v.replace(/[^\d,.-]/g, '')
  if (!limpio) return null
  let x = limpio
  if (x.includes(',') && x.includes('.')) x = x.replace(/\./g, '').replace(',', '.')
  else if (x.includes(',')) x = /,\d{1,2}$/.test(x) ? x.replace(',', '.') : x.replace(/,/g, '')
  else if (/\.\d{3}(\.|$)/.test(x)) x = x.replace(/\./g, '')
  const num = Number(x)
  return Number.isFinite(num) && num >= 0 ? num : null
}

/** «15/03/2026», «2026-03-15», «15-3-26» → 2026-03-15. */
export function leerFecha(v: string): string | null {
  const s = v.trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/)
  if (m) {
    const anio = m[3]!.length === 2 ? `20${m[3]}` : m[3]
    return `${anio}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`
  }
  return null
}

/** Fecha local (YYYY-MM-DD) de un instante: un created_at de las 23 h no debe mostrarse como el día siguiente. */
export function fechaLocal(ts: string | null | undefined): string | null {
  return ts ? hoyISO(new Date(ts)) : null
}

const GRUPO_CANAL: Partial<Record<Canal, 'WhatsApp' | 'Llamada' | 'Otros'>> = { whatsapp: 'WhatsApp', llamada: 'Llamada' }

/** Gestiones por semana (lunes a domingo) de las últimas `semanas`, separadas en WhatsApp, llamadas y otros canales. */
export function actividadSemanal(gestiones: GestionCobro[], semanas = 8, hoy = hoyISO()) {
  const base = new Date(`${hoy}T12:00:00`)
  base.setDate(base.getDate() - ((base.getDay() + 6) % 7))
  const filas = Array.from({ length: semanas }, (_, i) => {
    const d = new Date(base)
    d.setDate(d.getDate() - 7 * (semanas - 1 - i))
    const desde = hoyISO(d)
    return { desde, semana: d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' }), WhatsApp: 0, Llamada: 0, Otros: 0 }
  })
  for (const g of gestiones) {
    if (g.canal === 'sistema' || g.canal === 'nota') continue
    const f = fechaLocal(g.fecha)!
    for (let i = filas.length - 1; i >= 0; i--) {
      if (f >= filas[i]!.desde) {
        if (f < sumarDias(filas[i]!.desde, 7)) filas[i]![GRUPO_CANAL[g.canal] ?? 'Otros']++
        break
      }
    }
  }
  return filas
}

export interface Plantilla { id: string; label: string; detalle: string; texto: (d: Pick<DeudorSaldo, 'nombre' | 'saldo' | 'concepto' | 'referencia' | 'promesa_monto' | 'promesa_fecha'>, cliente: string) => string }

const primerNombre = (nombre: string) => {
  const partes = nombre.split(',')
  return (partes[1]?.trim().split(/\s+/)[0] ?? nombre.split(/\s+/)[0] ?? nombre)
}

/** Mensajes de WhatsApp listos, en nombre del cliente. Sin signos de apertura. */
export const PLANTILLAS: Plantilla[] = [
  {
    id: 'primer', label: 'Primer contacto', detalle: 'Informa la deuda y ofrece plan',
    texto: (d, cliente) => mensajeDeudor({ ...d, nombre: primerNombre(d.nombre) }, cliente),
  },
  {
    id: 'recordatorio', label: 'Recordatorio', detalle: 'Para quien no respondió',
    texto: (d, cliente) => `Hola ${primerNombre(d.nombre)}, le volvemos a escribir del Estudio Jurídico Marco Rossi por el saldo pendiente con ${cliente} (${pesos(d.saldo)}). `
      + 'Nos gustaría encontrar una solución que le resulte posible. Puede responder este mensaje o llamarnos cuando le quede cómodo.',
  },
  {
    id: 'promesa', label: 'Promesa de pago', detalle: 'Recuerda lo que se comprometió',
    texto: (d, cliente) => `Hola ${primerNombre(d.nombre)}, le recordamos que acordamos un pago de ${pesos(d.promesa_monto ?? d.saldo)}`
      + `${d.promesa_fecha ? ` para el ${fechaCorta(d.promesa_fecha)}` : ''} a cuenta de la deuda con ${cliente}. Cuando lo realice, envíenos el comprobante por este medio. Muchas gracias.`,
  },
  {
    id: 'plan', label: 'Propuesta de plan', detalle: 'Cuotas concretas',
    texto: (d, cliente) => `Hola ${primerNombre(d.nombre)}, para regularizar el saldo con ${cliente} (${pesos(d.saldo)}) le proponemos `
      + `6 cuotas mensuales de ${pesos(Math.ceil(d.saldo / 6 / 100) * 100)}, sin intereses adicionales. Si le sirve, le enviamos el convenio para firmar.`,
  },
  {
    id: 'intimacion', label: 'Último aviso', detalle: 'Antes de la carta documento',
    texto: (d, cliente) => `${primerNombre(d.nombre)}, no hemos tenido respuesta sobre la deuda con ${cliente} (${pesos(d.saldo)}). `
      + 'Si en los próximos 5 días no logramos un acuerdo, el reclamo seguirá por vía formal. Preferimos resolverlo con usted antes; quedamos atentos.',
  },
]
