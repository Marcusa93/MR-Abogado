// Edge function: ingesta-web
//
// Recibe desde el sitio público (marcorossi.com.ar, funciones de Vercel del
// repo webabogado-produccion) las reservas de Cal.com y los mensajes del
// formulario de contacto, y los carga como consultas para que el equipo los
// vea en /consultas.
//
// Server-to-server, sin usuario. Auth: header `x-ingesta-secret` igual a
// WEB_INGEST_SECRET. Las consultas nuevas quedan creadas por
// WEB_INGEST_OWNER_ID (perfil de Marco) y sin responsable asignado.
//
// POST { tipo: 'reserva', evento: 'creada' | 'reprogramada' | 'cancelada',
//        uid, uid_anterior?, nombre, email?, telefono?, inicio?, titulo?,
//        respuestas?: [{ label, value }], area?, origen?, motivo? }
// POST { tipo: 'contacto', nombre, email, telefono?, mensaje }  (sin email vale si trae teléfono: recepción de la web)
//   → { ok, accion: 'creada' | 'actualizada' | 'duplicada' | 'sin_consulta', consulta_id? }
//
// Los dos aceptan, opcional, `atribucion`: { fuente?, referrer?, entrada?,
// utm_source?, utm_medium?, utm_campaign?, boton? } (ver _shared/web-atribucion.ts).
// Se guarda en consultas.origen_web al crear la consulta y se menciona en la
// nota ("Llegó desde Google por /areas/laboral-y-art"); la fuente también completa
// consultas.origen («cómo nos conoció»: instagram, google, sitio…). Si la novedad se
// suma a una consulta que ya tenía origen, se conserva el que tenía.
//
// También guarda y consulta el registro de informes de integridad del
// hasheador de la web: tipos `informe_registrar` e `informe_consultar`
// (ver _shared/informes-integridad.ts). No crean consultas ni avisan a nadie.
//
// Extensión de Chrome «Sellá tu prueba» → «Mandar al estudio» (la web hace de intermediaria):
// POST { tipo: 'prueba_limpiar' } → borra los paquetes de pruebas-extension/ de más de 48 h (no terminaron en consulta).
// POST { tipo: 'prueba_subida', sha256, bytes }
//   → { ok, ruta, url, token }: URL firmada para subir el paquete .zip sellado al bucket
//     adjuntos, en pruebas-extension/<AAAAMMDD>/<sha256>-<6 al azar>.zip (la usa
//     uploadToSignedUrl o un PUT a `url`). No crea nada más.
// POST { tipo: 'prueba_consulta', nombre, telefono?, email?, mensaje, motivo: 'consulta' | 'acta',
//        numero?, sha256?, ruta?, bytes?, atribucion? }  (teléfono o email, al menos uno)
//   → { ok, accion, consulta_id, adjunto }: crea la consulta (o la suma a la abierta del mismo
//     email) con la nota de la prueba; si vino `ruta` (la de prueba_subida), mueve el .zip a
//     consultas/<id>/ y lo carga en adjuntos, visible en la ficha. Si no se puede mover, la
//     consulta queda igual y la nota dice dónde quedó el archivo. Avisa al equipo.
//     Sin atribución, se guarda { fuente: 'extension', utm_source: 'extension' } y origen 'sitio'.
//
// Si la persona ya tiene una consulta abierta (mismo email, últimos 60 días),
// la novedad se agrega a esa consulta en lugar de crear otra.
// Las consultas nuevas o con novedades avisan a DIRECTOR y SECRETARIA activos
// (con el header `x-ingesta-prueba: 1`, solo al dueño y con título [Prueba]).
//
// Opiniones sobre el estudio (marcorossi.com.ar/opinar, ver _shared/opiniones-estudio.ts):
// POST { tipo: 'opinion', estrellas, nombre, texto?, contacto?, autoriza_publicar?, origen? }
//   → { ok, id }: queda «nueva» en opiniones_estudio y le avisa a Marco. Se publica a mano.
// POST { tipo: 'opiniones_publicadas' } → { ok, opiniones: [{ nombre, estrellas, texto, fecha, origen }], total, promedio }
//
// Recepción de la web (marcorossi.com.ar/contanos-tu-caso): tipos `recepcion_*` y el audio en multipart, ver ./recepcion.ts.
//
// Deploy con --no-verify-jwt.

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { secretoIgual } from '../_shared/secreto.ts'
import { manejarInforme, TIPOS_INFORME } from '../_shared/informes-integridad.ts'
import { ETIQUETA_ORIGEN, leerOpinion, nombrePublico } from '../_shared/opiniones-estudio.ts'
import { type Consultas, manejarRecepcion, recepcionAudio, TIPOS_RECEPCION } from './recepcion.ts'
import { type Atribucion, describirOrigen, leerAtribucion, origenDeAtribucion } from '../_shared/web-atribucion.ts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any, any, any>

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const INGESTA_SECRET = Deno.env.get('WEB_INGEST_SECRET') ?? ''
const OWNER_ID = Deno.env.get('WEB_INGEST_OWNER_ID') ?? ''

const ESTADOS_CERRADOS = ['convertida', 'resuelta', 'descartada']
const VENTANA_DEDUP_DIAS = 60
const ROLES_AVISO = ['DIRECTOR', 'SECRETARIA']
const TZ = 'America/Argentina/Buenos_Aires'

// Áreas del sitio (webabogado-produccion/src/data/areas.ts) → tipo_asunto.
const AREAS_WEB: Record<string, { titulo: string; tipo: string }> = {
  'laboral-y-art': { titulo: 'Laboral y ART', tipo: 'laboral_trabajador' },
  'civil-y-danos': { titulo: 'Civil y daños', tipo: 'civil' },
  'penal': { titulo: 'Penal', tipo: 'penal' },
  'previsional': { titulo: 'Previsional', tipo: 'previsional' },
  'salud': { titulo: 'Salud', tipo: 'otro' },
  'empresas-y-sociedades': { titulo: 'Empresas y sociedades', tipo: 'otro' },
  'derecho-digital': { titulo: 'Derecho digital', tipo: 'otro' },
}

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

// ── Validación de entrada ──────────────────────────────────────────────────

function texto(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

function emailValido(v: unknown): string {
  const e = texto(v, 200).toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : ''
}

function fechaIso(v: unknown): string | null {
  const s = texto(v, 40)
  if (!s) return null
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

interface Reserva {
  evento: 'creada' | 'reprogramada' | 'cancelada'
  uid: string
  uid_anterior: string
  nombre: string
  email: string
  telefono: string
  inicio: string | null
  titulo: string
  respuestas: { label: string; value: string }[]
  area: string
  origen: string
  motivo: string
  atribucion: Atribucion | null
}

interface Contacto {
  nombre: string
  email: string
  telefono: string
  mensaje: string
  atribucion: Atribucion | null
}

// deno-lint-ignore no-explicit-any
function leerReserva(b: any): Reserva | string {
  const evento = b.evento
  if (evento !== 'creada' && evento !== 'reprogramada' && evento !== 'cancelada') return 'evento inválido'
  const uid = texto(b.uid, 200)
  if (!uid) return 'falta uid'
  const respuestas = Array.isArray(b.respuestas)
    ? b.respuestas.slice(0, 20)
      // deno-lint-ignore no-explicit-any
      .map((r: any) => ({ label: texto(r?.label, 120), value: texto(r?.value, 2000) }))
      .filter((r: { label: string; value: string }) => r.label && r.value)
    : []
  return {
    evento,
    uid,
    uid_anterior: texto(b.uid_anterior, 200),
    nombre: texto(b.nombre, 120) || 'Sin nombre',
    email: emailValido(b.email),
    telefono: texto(b.telefono, 40),
    inicio: fechaIso(b.inicio),
    titulo: texto(b.titulo, 200),
    respuestas,
    area: texto(b.area, 60),
    origen: texto(b.origen, 80),
    motivo: texto(b.motivo, 500),
    atribucion: leerAtribucion(b.atribucion),
  }
}

// deno-lint-ignore no-explicit-any
function leerContacto(b: any): Contacto | string {
  const nombre = texto(b.nombre, 120)
  const email = emailValido(b.email)
  const mensaje = texto(b.mensaje, 4000)
  const telefono = texto(b.telefono, 40)
  if (!nombre) return 'falta nombre'
  // El formulario manda mail; la recepción conversacional de la web (agentes › recepcion) puede traer solo teléfono.
  if (!email && telefono.replace(/\D/g, '').length < 8) return 'email inválido'
  if (!mensaje) return 'falta mensaje'
  return { nombre, email, telefono, mensaje, atribucion: leerAtribucion(b.atribucion) }
}

// ── Helpers de formato ─────────────────────────────────────────────────────

function dividirNombre(completo: string): { nombre: string; apellido: string | null } {
  const partes = completo.split(/\s+/).filter(Boolean)
  if (partes.length <= 1) return { nombre: partes[0] ?? 'Sin nombre', apellido: null }
  return { nombre: partes[0], apellido: partes.slice(1).join(' ') }
}

function fechaAR(iso: string | null): string {
  if (!iso) return 'sin fecha'
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso))
}

function bloqueNota(titulo: string, lineas: string[]): string {
  const sello = new Intl.DateTimeFormat('es-AR', {
    timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date())
  return [`— ${titulo} (${sello}) —`, ...lineas.filter((l) => l !== '')].join('\n')
}

function anexar(previas: string | null, bloque: string): string {
  return previas?.trim() ? `${previas.trim()}\n\n${bloque}` : bloque
}

function lineasReserva(d: Reserva): string[] {
  const area = AREAS_WEB[d.area]
  return [
    `Turno: ${fechaAR(d.inicio)}`,
    d.titulo ? `Evento: ${d.titulo}` : '',
    d.telefono ? `Teléfono: ${d.telefono}` : '',
    area ? `Área elegida en la web: ${area.titulo}` : '',
    d.origen ? `Reservó desde: ${d.origen}` : '',
    describirOrigen(d.atribucion),
    ...d.respuestas.map((r) => `${r.label}: ${r.value}`),
  ]
}

// ── Acceso a consultas ─────────────────────────────────────────────────────

interface ConsultaMin {
  id: string
  nombre: string
  apellido: string | null
  telefono: string | null
  estado: string
  fecha_turno: string | null
  notas_libres: string | null
  origen_web: Atribucion | null
  origen: string | null
}

const COLS = 'id, nombre, apellido, telefono, estado, fecha_turno, notas_libres, origen_web, origen'

async function porUid(admin: Admin, uid: string): Promise<ConsultaMin | null> {
  if (!uid) return null
  const { data, error } = await admin.from('consultas').select(COLS).eq('cal_booking_uid', uid).maybeSingle()
  if (error) throw error
  return data as ConsultaMin | null
}

async function abiertaPorEmail(admin: Admin, email: string): Promise<ConsultaMin | null> {
  if (!email) return null
  const desde = new Date(Date.now() - VENTANA_DEDUP_DIAS * 24 * 60 * 60 * 1000).toISOString()
  const patron = email.replace(/[\\%_]/g, (c) => `\\${c}`)
  const { data, error } = await admin.from('consultas')
    .select(COLS)
    .ilike('email', patron)
    .not('estado', 'in', `(${ESTADOS_CERRADOS.join(',')})`)
    .gte('created_at', desde)
    .order('created_at', { ascending: false })
    .limit(1)
  if (error) throw error
  return (data?.[0] as ConsultaMin | undefined) ?? null
}

// Los teléfonos se cargan con formatos distintos («+54 9 381 555-1234», «3815551234»): se comparan los
// últimos 10 dígitos (código de área y número, sin 0, 15 ni prefijo de país).
function digitosTelefono(t: string | null | undefined): string {
  const d = (t ?? '').replace(/\D/g, '')
  return d.length >= 8 ? d.slice(-10) : ''
}

async function abiertaPorTelefono(admin: Admin, telefono: string): Promise<ConsultaMin | null> {
  const buscado = digitosTelefono(telefono)
  if (!buscado) return null
  const desde = new Date(Date.now() - VENTANA_DEDUP_DIAS * 24 * 60 * 60 * 1000).toISOString()
  const { data, error } = await admin.from('consultas')
    .select(COLS)
    .not('telefono', 'is', null)
    .not('estado', 'in', `(${ESTADOS_CERRADOS.join(',')})`)
    .gte('created_at', desde)
    .order('created_at', { ascending: false })
    .limit(1000)
  if (error) throw error
  return ((data ?? []) as ConsultaMin[]).find((c) => {
    const t = digitosTelefono(c.telefono)
    // Con o sin el 15 del celular: alcanza con que coincidan los últimos 8 dígitos y el resto sea compatible.
    return t === buscado || (t.length >= 8 && buscado.slice(-8) === t.slice(-8))
  }) ?? null
}

/**
 * Borra los paquetes subidos por la extensión que no terminaron en una consulta (quedan en pruebas-extension/
 * hasta que prueba_consulta los mueve). Se llaman desde el servidor de la web cada 6 horas.
 */
async function limpiarPruebas(admin: Admin, horas = 48): Promise<number> {
  const limite = Date.now() - horas * 3_600_000
  const bucket = admin.storage.from(BUCKET_ADJUNTOS)
  const { data: carpetas, error } = await bucket.list(CARPETA_PRUEBAS, { limit: 1000 })
  if (error) throw error
  let borrados = 0
  for (const c of carpetas ?? []) {
    if (!/^\d{8}$/.test(c.name)) continue
    const { data: archivos } = await bucket.list(`${CARPETA_PRUEBAS}/${c.name}`, { limit: 1000 })
    const viejos = (archivos ?? [])
      .filter((a: { name: string; created_at?: string }) => a.name.endsWith('.zip') && Date.parse(a.created_at ?? '') < limite)
      .map((a: { name: string }) => `${CARPETA_PRUEBAS}/${c.name}/${a.name}`)
    if (viejos.length) {
      const { error: e } = await bucket.remove(viejos)
      if (e) console.error('[ingesta-web] limpiar pruebas:', e.message)
      else borrados += viejos.length
    }
  }
  return borrados
}

async function actualizar(admin: Admin, id: string, cambios: Record<string, unknown>) {
  const { error } = await admin.from('consultas')
    .update({ ...cambios, last_activity_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw error
}

async function insertar(admin: Admin, fila: Record<string, unknown>): Promise<string | null> {
  const ahora = new Date().toISOString()
  const { data, error } = await admin.from('consultas')
    .insert({ ...fila, estado: 'pendiente', created_by: OWNER_ID, last_activity_at: ahora })
    .select('id')
    .single()
  if (error) {
    if (error.code === '23505') return null // misma reserva cargada en paralelo
    throw error
  }
  return data.id as string
}

// ── Casos ──────────────────────────────────────────────────────────────────

interface Resultado {
  accion: 'creada' | 'actualizada' | 'duplicada' | 'sin_consulta'
  consulta_id?: string
  aviso?: { titulo: string; mensaje: string }
}

// Al sumar la novedad a una consulta existente, el origen que ya tenía manda.
function origenSiFalta(c: ConsultaMin, a: Atribucion | null): Record<string, unknown> {
  const out: Record<string, unknown> = !c.origen_web && a ? { origen_web: a } : {}
  const origen = origenDeAtribucion(a)
  if (!c.origen && origen) out.origen = origen
  return out
}

function nombreDe(c: { nombre: string; apellido: string | null }): string {
  return [c.nombre, c.apellido].filter(Boolean).join(' ')
}

async function reservaCreada(admin: Admin, d: Reserva): Promise<Resultado> {
  const previa = await porUid(admin, d.uid)
  if (previa) return { accion: 'duplicada', consulta_id: previa.id }

  // Cal.com a veces informa una reprogramación como BOOKING_CREATED + rescheduleUid.
  const anterior = await porUid(admin, d.uid_anterior)
  if (anterior) return reprogramar(admin, anterior, d)

  const bloque = bloqueNota('Turno reservado en la web', lineasReserva(d))
  const abierta = await abiertaPorEmail(admin, d.email)
  if (abierta) {
    await actualizar(admin, abierta.id, {
      fecha_turno: d.inicio,
      cal_booking_uid: d.uid,
      telefono: abierta.telefono ?? (d.telefono || null),
      notas_libres: anexar(abierta.notas_libres, bloque),
      ...origenSiFalta(abierta, d.atribucion),
    })
    return {
      accion: 'actualizada',
      consulta_id: abierta.id,
      aviso: { titulo: `Novedad web: ${nombreDe(abierta)}`, mensaje: `Reservó turno para el ${fechaAR(d.inicio)}.` },
    }
  }

  const { nombre, apellido } = dividirNombre(d.nombre)
  const tipo = AREAS_WEB[d.area]?.tipo ?? 'otro'
  const id = await insertar(admin, {
    nombre, apellido,
    email: d.email || null,
    telefono: d.telefono || null,
    canal: 'turno',
    tipo_asunto: tipo,
    areas_derecho: [tipo],
    notas_libres: bloque,
    fecha_turno: d.inicio,
    cal_booking_uid: d.uid,
    origen_web: d.atribucion,
    origen: origenDeAtribucion(d.atribucion),
  })
  if (!id) {
    const ya = await porUid(admin, d.uid)
    return { accion: 'duplicada', consulta_id: ya?.id }
  }
  return {
    accion: 'creada',
    consulta_id: id,
    aviso: { titulo: `Nueva consulta web: ${d.nombre}`, mensaje: `Reservó turno para el ${fechaAR(d.inicio)}.` },
  }
}

async function reprogramar(admin: Admin, c: ConsultaMin, d: Reserva): Promise<Resultado> {
  await actualizar(admin, c.id, {
    fecha_turno: d.inicio,
    cal_booking_uid: d.uid,
    notas_libres: anexar(c.notas_libres, bloqueNota('Turno reprogramado por el cliente', [
      `Antes: ${fechaAR(c.fecha_turno)}`,
      `Ahora: ${fechaAR(d.inicio)}`,
      d.motivo ? `Motivo: ${d.motivo}` : '',
    ])),
  })
  return { accion: 'actualizada', consulta_id: c.id }
}

async function reservaReprogramada(admin: Admin, d: Reserva): Promise<Resultado> {
  const c = (await porUid(admin, d.uid_anterior)) ?? (await porUid(admin, d.uid))
  // Si no la teníamos (reserva anterior a la integración), se carga como nueva.
  if (!c) return reservaCreada(admin, { ...d, uid_anterior: '' })
  return reprogramar(admin, c, d)
}

async function reservaCancelada(admin: Admin, d: Reserva): Promise<Resultado> {
  const c = (await porUid(admin, d.uid)) ?? (await porUid(admin, d.uid_anterior))
  if (!c) return { accion: 'sin_consulta' }
  const cambios: Record<string, unknown> = {
    fecha_turno: null,
    notas_libres: anexar(c.notas_libres, bloqueNota('Turno cancelado por el cliente en Cal.com', [
      `Era: ${fechaAR(c.fecha_turno)}`,
      d.motivo ? `Motivo: ${d.motivo}` : '',
    ])),
  }
  // Solo se descarta si nadie la tomó todavía; si ya está en curso, queda como está.
  if (c.estado === 'pendiente') {
    cambios.estado = 'descartada'
    cambios.estado_notas = 'Cancelada por el cliente en Cal.com'
    cambios.estado_changed_at = new Date().toISOString()
  }
  await actualizar(admin, c.id, cambios)
  return { accion: 'actualizada', consulta_id: c.id }
}

async function contacto(admin: Admin, d: Contacto): Promise<Resultado> {
  const bloque = bloqueNota('Mensaje desde el formulario web', [
    d.telefono ? `Teléfono: ${d.telefono}` : '',
    describirOrigen(d.atribucion),
    d.mensaje,
  ])
  const abierta = await abiertaPorEmail(admin, d.email)
  if (abierta) {
    await actualizar(admin, abierta.id, {
      telefono: abierta.telefono ?? (d.telefono || null),
      notas_libres: anexar(abierta.notas_libres, bloque),
      ...origenSiFalta(abierta, d.atribucion),
    })
    return {
      accion: 'actualizada',
      consulta_id: abierta.id,
      aviso: { titulo: `Novedad web: ${nombreDe(abierta)}`, mensaje: 'Mandó un mensaje nuevo desde el formulario del sitio.' },
    }
  }

  const { nombre, apellido } = dividirNombre(d.nombre)
  const id = await insertar(admin, {
    nombre, apellido,
    email: d.email || null,
    telefono: d.telefono || null,
    canal: 'web',
    tipo_asunto: 'otro',
    areas_derecho: ['otro'],
    notas_libres: bloque,
    origen_web: d.atribucion,
    origen: origenDeAtribucion(d.atribucion),
  })
  return {
    accion: 'creada',
    consulta_id: id ?? undefined,
    aviso: { titulo: `Nueva consulta web: ${d.nombre}`, mensaje: 'Dejó un mensaje en el formulario del sitio.' },
  }
}

// ── Extensión «Sellá tu prueba» ────────────────────────────────────────────

const BUCKET_ADJUNTOS = 'adjuntos'
const CARPETA_PRUEBAS = 'pruebas-extension'
const MAX_BYTES_PRUEBA = 52_428_800 // tope del bucket adjuntos (50 MB)
const NUMERO_INFORME = /^MR-\d{8}-[0-9A-Z]{8}$/
const SHA256_HEX = /^[0-9a-f]{64}$/
const RUTA_PRUEBA = /^pruebas-extension\/\d{8}\/[0-9a-f]{64}-[0-9a-z]{6}\.zip$/
const ATRIBUCION_EXTENSION: Atribucion = { fuente: 'extension', utm_source: 'extension' }

interface PruebaConsulta {
  nombre: string
  telefono: string
  email: string
  mensaje: string
  motivo: 'consulta' | 'acta'
  numero: string
  sha256: string
  ruta: string
  bytes: number | null
  atribucion: Atribucion | null // la que mandó la web; null = vino directo de la extensión
}

function bytesValidos(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_BYTES_PRUEBA ? v : null
}

function azar(n: number): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789'
  return Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => abc[b % abc.length]).join('')
}

function tamanoLegible(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

// deno-lint-ignore no-explicit-any
async function pruebaSubida(admin: Admin, b: any): Promise<{ estado: number; cuerpo: unknown }> {
  const sha256 = texto(b.sha256, 64).toLowerCase()
  if (!SHA256_HEX.test(sha256)) return { estado: 400, cuerpo: { ok: false, error: 'sha256 inválido' } }
  if (bytesValidos(b.bytes) === null) {
    return { estado: 400, cuerpo: { ok: false, error: 'El paquete tiene que pesar entre 1 byte y 50 MB' } }
  }
  const dia = new Date().toISOString().slice(0, 10).replaceAll('-', '')
  const ruta = `${CARPETA_PRUEBAS}/${dia}/${sha256}-${azar(6)}.zip`
  const { data, error } = await admin.storage.from(BUCKET_ADJUNTOS).createSignedUploadUrl(ruta)
  if (error || !data) {
    console.error('[ingesta-web] prueba_subida:', error?.message)
    return { estado: 500, cuerpo: { ok: false, error: 'No se pudo preparar la subida' } }
  }
  return { estado: 200, cuerpo: { ok: true, ruta, url: data.signedUrl, token: data.token } }
}

// deno-lint-ignore no-explicit-any
function leerPruebaConsulta(b: any): PruebaConsulta | string {
  const nombre = texto(b.nombre, 120)
  const telefono = texto(b.telefono, 40)
  const emailCrudo = texto(b.email, 200)
  const email = emailValido(b.email)
  const mensaje = texto(b.mensaje, 4000)
  const motivo = b.motivo
  if (!nombre) return 'falta nombre'
  if (emailCrudo && !email) return 'email inválido'
  if (!telefono && !email) return 'falta teléfono o email'
  if (!mensaje) return 'falta mensaje'
  if (motivo !== 'consulta' && motivo !== 'acta') return 'motivo inválido'

  const numero = texto(b.numero, 40).toUpperCase()
  if (numero && !NUMERO_INFORME.test(numero)) return 'número de informe inválido'
  const sha256 = texto(b.sha256, 64).toLowerCase()
  if (sha256 && !SHA256_HEX.test(sha256)) return 'sha256 inválido'
  const ruta = texto(b.ruta, 200)
  if (ruta && (ruta.includes('..') || !ruta.startsWith(`${CARPETA_PRUEBAS}/`) || !RUTA_PRUEBA.test(ruta))) {
    return 'ruta inválida'
  }
  let bytes: number | null = null
  if (b.bytes !== undefined && b.bytes !== null) {
    bytes = bytesValidos(b.bytes)
    if (bytes === null) return 'bytes inválido'
  }
  return { nombre, telefono, email, mensaje, motivo, numero, sha256, ruta, bytes, atribucion: leerAtribucion(b.atribucion) }
}

/** Tamaño del objeto en el bucket si existe, 0 si existe sin metadatos, null si no está. */
async function tamanoEnBucket(admin: Admin, ruta: string): Promise<number | null> {
  const corte = ruta.lastIndexOf('/')
  const carpeta = ruta.slice(0, corte)
  const archivo = ruta.slice(corte + 1)
  const { data, error } = await admin.storage.from(BUCKET_ADJUNTOS).list(carpeta, { search: archivo, limit: 10 })
  if (error) throw error
  const obj = (data ?? []).find((o) => o.name === archivo)
  if (!obj) return null
  const size = Number(obj.metadata?.size)
  return Number.isFinite(size) && size > 0 ? size : 0
}

/** Mueve el .zip de pruebas-extension/ a la carpeta de la consulta y lo carga en adjuntos. */
async function adjuntarPaquete(admin: Admin, consultaId: string, d: PruebaConsulta): Promise<string | null> {
  try {
    const tamano = await tamanoEnBucket(admin, d.ruta)
    if (tamano === null) return `No se encontró el paquete sellado en ${BUCKET_ADJUNTOS}/${d.ruta} (¿no se terminó de subir?).`
    const etiqueta = d.numero || d.sha256.slice(0, 12) || d.ruta.split('/').pop()!.slice(0, 12)
    const nombreArchivo = `prueba-${etiqueta}.zip`
    // Mismo patrón que useUploadAdjuntoConsulta: consultas/<id>/<ts>_<nombre>; la policy
    // adjuntos_consultas_select deja abrirlo desde la ficha a cualquier usuario del equipo.
    const destino = `consultas/${consultaId}/${Date.now()}_${nombreArchivo}`
    const { error: errMover } = await admin.storage.from(BUCKET_ADJUNTOS).move(d.ruta, destino)
    if (errMover) {
      console.error('[ingesta-web] prueba move:', errMover.message)
      return `No se pudo pasar el paquete sellado a la consulta: quedó en ${BUCKET_ADJUNTOS}/${d.ruta}.`
    }
    const { error: errFila } = await admin.from('adjuntos').insert({
      consulta_id: consultaId,
      nombre_archivo: nombreArchivo,
      tipo_mime: 'application/zip',
      tamano_bytes: tamano || d.bytes,
      storage_path: destino,
      categoria: null,
      descripcion: d.numero
        ? `Paquete sellado de la extensión, informe N.º ${d.numero}`
        : 'Paquete sellado de la extensión',
      uploaded_by: OWNER_ID,
    })
    if (errFila) {
      console.error('[ingesta-web] prueba adjunto:', errFila.message)
      return `El paquete sellado quedó en ${BUCKET_ADJUNTOS}/${destino}, pero no se pudo cargar en Adjuntos.`
    }
    return null
  } catch (e) {
    console.error('[ingesta-web] prueba archivo:', e instanceof Error ? e.message : e)
    return `No se pudo pasar el paquete sellado a la consulta: quedó en ${BUCKET_ADJUNTOS}/${d.ruta}.`
  }
}

async function pruebaConsulta(admin: Admin, d: PruebaConsulta): Promise<Resultado & { adjunto: boolean }> {
  const acta = d.motivo === 'acta'
  const atribucion = d.atribucion ?? ATRIBUCION_EXTENSION
  const origen = origenDeAtribucion(atribucion) ?? 'sitio'
  const lineas = [
    d.telefono ? `Teléfono: ${d.telefono}` : '',
    d.email ? `Email: ${d.email}` : '',
    d.numero ? `Informe de integridad: ${d.numero}` : '',
    d.sha256 ? `Huella SHA-256 del paquete: ${d.sha256}` : '',
    d.ruta ? `Paquete sellado: adjunto en la consulta${d.bytes ? ` (${tamanoLegible(d.bytes)})` : ''}` : '',
    d.atribucion ? describirOrigen(d.atribucion) : '',
    d.mensaje,
  ]
  const bloque = bloqueNota(
    acta ? 'Pedido de acta notarial desde la extensión' : 'Prueba sellada desde la extensión «Sellá tu prueba»',
    lineas,
  )
  const titulo = acta ? `Pedido de acta notarial: ${d.nombre}` : `Prueba sellada: ${d.nombre}`

  let accion: Resultado['accion']
  let consultaId: string
  let notas: string
  let aviso: string
  const abierta = (await abiertaPorEmail(admin, d.email)) ?? (await abiertaPorTelefono(admin, d.telefono))
  if (abierta) {
    notas = anexar(abierta.notas_libres, bloque)
    const cambios: Record<string, unknown> = {
      telefono: abierta.telefono ?? (d.telefono || null),
      notas_libres: notas,
    }
    if (!abierta.origen_web) cambios.origen_web = atribucion
    if (!abierta.origen) cambios.origen = origen
    await actualizar(admin, abierta.id, cambios)
    accion = 'actualizada'
    consultaId = abierta.id
    aviso = acta ? 'Pidió un acta notarial desde la extensión.' : 'Mandó una prueba sellada desde la extensión.'
  } else {
    const { nombre, apellido } = dividirNombre(d.nombre)
    notas = bloque
    const id = await insertar(admin, {
      nombre, apellido,
      email: d.email || null,
      telefono: d.telefono || null,
      canal: 'web',
      tipo_asunto: 'otro',
      areas_derecho: ['otro'],
      notas_libres: notas,
      origen_web: atribucion,
      origen,
    })
    if (!id) throw new Error('No se pudo crear la consulta')
    accion = 'creada'
    consultaId = id
    aviso = acta
      ? 'Pidió un acta notarial desde la extensión «Sellá tu prueba».'
      : 'Mandó una prueba sellada desde la extensión «Sellá tu prueba».'
  }

  let adjunto = false
  if (d.ruta) {
    const problema = await adjuntarPaquete(admin, consultaId, d)
    adjunto = problema === null
    if (problema) {
      // La consulta queda igual; la nota cuenta dónde está el archivo.
      await actualizar(admin, consultaId, { notas_libres: `${notas}\n${problema}` })
        .catch((e) => console.error('[ingesta-web] prueba nota:', e instanceof Error ? e.message : e))
    }
  }

  return { accion, consulta_id: consultaId, adjunto, aviso: { titulo, mensaje: aviso } }
}

// ── Aviso al equipo ────────────────────────────────────────────────────────

// En modo prueba (header x-ingesta-prueba: 1) solo se avisa al dueño.
async function destinatarios(admin: Admin, prueba: boolean): Promise<{ id: string }[]> {
  if (prueba) return [{ id: OWNER_ID }]
  const { data, error } = await admin.from('profiles')
    .select('id').in('rol', ROLES_AVISO).eq('activo', true)
  if (error) { console.error('[ingesta-web] perfiles:', error.message); return [] }
  return data ?? []
}

async function avisarEquipo(admin: Admin, consultaId: string, titulo: string, mensaje: string, prueba: boolean) {
  const perfiles = await destinatarios(admin, prueba)
  if (prueba) titulo = `[Prueba] ${titulo}`

  const url = `/consultas/${consultaId}`
  await Promise.allSettled(perfiles.map(async ({ id }) => {
    const { error: alertaErr } = await admin.from('alertas').insert({
      tipo: 'SEGUIMIENTO_PENDIENTE',
      titulo,
      mensaje,
      destinatario_id: id,
      prioridad: 'ALTA',
      payload: { consulta_id: consultaId, origen: 'web' },
    })
    if (alertaErr) console.error(`[ingesta-web] alerta ${id}:`, alertaErr.message)

    const r = await fetch(`${SUPABASE_URL}/functions/v1/dispatch-alert-notification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
      body: JSON.stringify({ tipo: 'SEGUIMIENTO_PENDIENTE', usuario_id: id, titulo, mensaje, url }),
    })
    if (!r.ok) console.error(`[ingesta-web] dispatch ${id}: HTTP ${r.status}`)
  }))
}

// ── Recepción de la web ────────────────────────────────────────────────────

function consultasDeRecepcion(admin: Admin, prueba: boolean): Consultas {
  return {
    ownerId: OWNER_ID,
    async abrir({ nombre, telefono, atribucion }) {
      const abierta = await abiertaPorTelefono(admin, telefono)
      if (abierta) {
        const cambios = origenSiFalta(abierta, atribucion)
        await actualizar(admin, abierta.id, cambios)
        return { id: abierta.id, nueva: false }
      }
      const partes = dividirNombre(nombre)
      const id = await insertar(admin, {
        ...partes, telefono, canal: 'web', tipo_asunto: 'otro', areas_derecho: ['otro'],
        notas_libres: bloqueNota('Recepción de la web', [
          'Está contando su caso en la web: la conversación se ve en la tarjeta «Recepción de la web».',
          describirOrigen(atribucion),
        ]),
        origen_web: atribucion, origen: origenDeAtribucion(atribucion),
      })
      if (!id) throw new Error('No se pudo crear la consulta')
      return { id, nueva: true }
    },
    async sumarNota(consultaId, titulo, lineas) {
      const { data, error } = await admin.from('consultas').select('notas_libres').eq('id', consultaId).single()
      if (error) throw error
      await actualizar(admin, consultaId, { notas_libres: anexar(data.notas_libres, bloqueNota(titulo, lineas)) })
    },
    async avisar(consultaId, titulo, mensaje) {
      const tarea = avisarEquipo(admin, consultaId, titulo, mensaje, prueba).catch((e) => console.error('[ingesta-web] aviso:', e))
      // deno-lint-ignore no-explicit-any
      const runtime = (globalThis as any).EdgeRuntime
      if (runtime?.waitUntil) runtime.waitUntil(tarea)
      else await tarea
    },
  }
}

// ── Opiniones ──────────────────────────────────────────────────────────────

async function opinionNueva(admin: Admin, body: Record<string, unknown>, prueba: boolean) {
  const d = leerOpinion(body)
  if (typeof d === 'string') return { estado: 400, cuerpo: { ok: false, error: d } }
  const { data, error } = await admin.from('opiniones_estudio').insert(d).select('id').single()
  if (error) throw new Error(error.message)
  const estrellas = '★'.repeat(d.estrellas) + '☆'.repeat(5 - d.estrellas)
  const titulo = `${prueba ? '[Prueba] ' : ''}Opinión nueva: ${estrellas}`
  const mensaje = `${d.nombre}, desde ${ETIQUETA_ORIGEN[d.origen]}${d.autoriza_publicar ? ' (autoriza publicarla)' : ' (no autoriza publicarla)'}`
    + (d.texto ? `: «${d.texto.slice(0, 300)}»` : '.')
  const tarea = fetch(`${SUPABASE_URL}/functions/v1/dispatch-alert-notification`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
    body: JSON.stringify({ tipo: 'SEGUIMIENTO_PENDIENTE', usuario_id: OWNER_ID, titulo, mensaje, url: '/contenidos?tab=resultados' }),
  }).then((r) => { if (!r.ok) console.error(`[ingesta-web] aviso opinión: HTTP ${r.status}`) })
    .catch((e) => console.error('[ingesta-web] aviso opinión:', e))
  // deno-lint-ignore no-explicit-any
  const runtime = (globalThis as any).EdgeRuntime
  if (runtime?.waitUntil) runtime.waitUntil(tarea)
  else await tarea
  return { estado: 200, cuerpo: { ok: true, id: data.id } }
}

async function opinionesPublicadas(admin: Admin) {
  const { data, error } = await admin.from('opiniones_estudio')
    .select('nombre, estrellas, texto, created_at, origen')
    .eq('estado', 'publicada').eq('autoriza_publicar', true)
    .order('created_at', { ascending: false }).limit(60)
  if (error) throw new Error(error.message)
  const filas = data ?? []
  const total = filas.length
  const promedio = total ? Math.round((filas.reduce((s, f) => s + f.estrellas, 0) / total) * 10) / 10 : null
  return {
    ok: true,
    total,
    promedio,
    opiniones: filas.map((f) => ({
      nombre: nombrePublico(f.nombre),
      estrellas: f.estrellas,
      texto: f.texto,
      fecha: String(f.created_at).slice(0, 10),
      origen: f.origen,
    })),
  }
}

// ── Handler ────────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, { error: 'Método no permitido' }, 405)
  if (!secretoIgual(req.headers.get('x-ingesta-secret'), INGESTA_SECRET)) return json(req, { error: 'No autorizado' }, 401)
  if (!OWNER_ID) return json(req, { error: 'WEB_INGEST_OWNER_ID no configurado' }, 500)

  const admin: Admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)

  // El único multipart es el audio de la recepción de la web.
  if (req.headers.get('content-type')?.includes('multipart/form-data')) {
    try {
      const r = await recepcionAudio(admin, await req.formData(), OWNER_ID)
      return json(req, r.cuerpo, r.estado)
    } catch (e) {
      console.error('[ingesta-web] recepcion_audio:', e instanceof Error ? e.message : e)
      return json(req, { ok: false, error: 'No pudimos procesar el audio.' }, 500)
    }
  }

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return json(req, { error: 'Body inválido' }, 400)

  if (TIPOS_RECEPCION.has(body.tipo)) {
    try {
      const r = await manejarRecepcion(admin, body, consultasDeRecepcion(admin, req.headers.get('x-ingesta-prueba') === '1'))
      return json(req, r.cuerpo, r.estado)
    } catch (e) {
      console.error(`[ingesta-web] ${body.tipo}:`, e instanceof Error ? e.message : e)
      return json(req, { ok: false, error: 'Error interno' }, 500)
    }
  }

  // Registro de informes del hasheador: aparte del circuito de consultas.
  if (TIPOS_INFORME.has(body.tipo)) {
    try {
      const r = await manejarInforme(admin, body)
      return json(req, r.cuerpo, r.estado)
    } catch (e) {
      console.error('[ingesta-web] informe:', e instanceof Error ? e.message : e)
      return json(req, { ok: false, error: 'Error interno' }, 500)
    }
  }

  if (body.tipo === 'opinion' || body.tipo === 'opiniones_publicadas') {
    try {
      if (body.tipo === 'opiniones_publicadas') return json(req, await opinionesPublicadas(admin))
      const r = await opinionNueva(admin, body, req.headers.get('x-ingesta-prueba') === '1')
      return json(req, r.cuerpo, r.estado)
    } catch (e) {
      console.error(`[ingesta-web] ${body.tipo}:`, e instanceof Error ? e.message : e)
      return json(req, { ok: false, error: 'Error interno' }, 500)
    }
  }

  if (body.tipo === 'prueba_limpiar') {
    try {
      const borrados = await limpiarPruebas(admin)
      if (borrados) console.log(`[ingesta-web] prueba_limpiar: ${borrados} paquetes sin consulta borrados`)
      return json(req, { ok: true, borrados })
    } catch (e) {
      console.error('[ingesta-web] prueba_limpiar:', e instanceof Error ? e.message : e)
      return json(req, { ok: false, error: 'Error interno' }, 500)
    }
  }

  if (body.tipo === 'prueba_subida') {
    try {
      const r = await pruebaSubida(admin, body)
      return json(req, r.cuerpo, r.estado)
    } catch (e) {
      console.error('[ingesta-web] prueba_subida:', e instanceof Error ? e.message : e)
      return json(req, { ok: false, error: 'Error interno' }, 500)
    }
  }

  try {
    let r: Resultado & { adjunto?: boolean }
    if (body.tipo === 'reserva') {
      const d = leerReserva(body)
      if (typeof d === 'string') return json(req, { error: d }, 400)
      r = d.evento === 'creada' ? await reservaCreada(admin, d)
        : d.evento === 'reprogramada' ? await reservaReprogramada(admin, d)
        : await reservaCancelada(admin, d)
    } else if (body.tipo === 'contacto') {
      const d = leerContacto(body)
      if (typeof d === 'string') return json(req, { error: d }, 400)
      r = await contacto(admin, d)
    } else if (body.tipo === 'prueba_consulta') {
      const d = leerPruebaConsulta(body)
      if (typeof d === 'string') return json(req, { error: d }, 400)
      r = await pruebaConsulta(admin, d)
    } else {
      return json(req, { error: 'tipo inválido' }, 400)
    }

    if (r.aviso && r.consulta_id) {
      const prueba = req.headers.get('x-ingesta-prueba') === '1'
      const tarea = avisarEquipo(admin, r.consulta_id, r.aviso.titulo, r.aviso.mensaje, prueba)
        .catch((e) => console.error('[ingesta-web] aviso:', e))
      // Responder sin esperar push/email; el runtime mantiene viva la tarea.
      // deno-lint-ignore no-explicit-any
      const runtime = (globalThis as any).EdgeRuntime
      if (runtime?.waitUntil) runtime.waitUntil(tarea)
      else await tarea
    }

    console.log(`[ingesta-web] ${body.tipo}/${body.evento ?? '-'} → ${r.accion} ${r.consulta_id ?? ''}`)
    return json(req, {
      ok: true,
      accion: r.accion,
      consulta_id: r.consulta_id,
      ...(r.adjunto !== undefined ? { adjunto: r.adjunto } : {}),
    })
  } catch (e) {
    console.error('[ingesta-web] error:', e instanceof Error ? e.message : e)
    return json(req, { error: 'Error interno' }, 500)
  }
})
