// Registro de los informes de integridad que genera el hasheador de
// marcorossi.com.ar/herramientas (repo webabogado-produccion, api/informes.ts).
// Lo atiende ingesta-web (misma clave x-ingesta-secret, server-to-server).
// Con el registro, cualquiera verifica un informe online en
// marcorossi.com.ar/verificar?n=MR-… y un PDF falsificado con otra huella no
// aparece. Guarda solo número, huella SHA-256, tipo, fecha y los sellos de
// tiempo RFC 3161: nada de nombres de archivo, contenido ni datos personales.
//
// { tipo: 'informe_registrar', numero, sha256, tipo_informe, sellos: [{ servicio, hora, serie, politica, firmante, tsr }] }
//   → { ok: true } | 409 si el número ya existe
// { tipo: 'informe_consultar', numero }  → { ok, informe: { numero, sha256, tipo, creado, sellos } | null }
// { tipo: 'informe_consultar', sha256 }  → { ok, informes: [{ numero, tipo, creado }] } (hasta 20, más nuevos primero)
//
// Sello en Bitcoin (OpenTimestamps) y resellado a largo plazo (extensión «Sellá tu prueba»):
// informe_registrar acepta además, opcionales, `origen` ('web' | 'extension'), `ots` (comprobante .ots en base64, hasta 20.000
// caracteres) y `proximo_resello` (ISO). informe_consultar por número devuelve también
// ots, ots_bloque, ots_hora y resellos.
// { tipo: 'informe_ots_pendientes', limite? }
//   → { ok, informes: [{ numero, ots }] } con ots y sin bloque, creados hace más de 1 hora y
//     menos de 60 días, más viejos primero (hasta 50). Los completa un control periódico.
// { tipo: 'informe_ots_guardar', numero, ots, bloque?, hora? }
//   → { ok } reemplaza el comprobante (el completo) y anota bloque (entero > 0) y hora (ISO). 404 si no existe.
// { tipo: 'informe_resello_pendientes', limite? }
//   → { ok, informes: [{ numero, sha256, sellos, resellos }] } con proximo_resello vencido (hasta 20).
// { tipo: 'informe_resello_guardar', numero, resello: { hora, huella, sellos, ots? }, proximo_resello? }
//   → { ok } agrega el resello al final de `resellos` (hasta 50; 409 si ya hay 50) y fija
//     proximo_resello (ISO, o null para no programar otro; si no viene, no se toca). 404 si no existe.
// { tipo: 'informe_aviso_guardar', numero, email }
//   → { ok, guardado } Mail de quien pidió «tu informe y qué hacer ahora» y además selló en Bitcoin: se guarda solo
//     para avisarle cuando se confirme el bloque (aviso_email, vence a los 30 días: aviso_hasta). guardado = false si
//     el informe no tiene comprobante pendiente. 404 si no existe.
//     informe_ots_guardar, cuando anota el bloque, devuelve `aviso` con ese mail (si no venció) y lo borra.
// { tipo: 'informe_contacto_guardar', numero, email, novedades?, origen? }
//   → { ok, baja } Registra el pedido del mail en herramientas_contactos (la base del estudio; novedades = casilla
//     aparte y sin marcar). `baja` es el token para el link de baja de cada mail.
// { tipo: 'contacto_baja', token }
//   → { ok, email? } Da de baja las novedades de ese mail (todas sus filas). Idempotente.
//
// La verificación criptográfica de los sellos la hace el servidor de la web
// con OpenSSL al mostrarlos; acá solo se guardan.

// deno-lint-ignore no-explicit-any
type Admin = any

const NUMERO = /^MR-\d{8}-[0-9A-Z]{8}$/
const SHA256 = /^[0-9a-f]{64}$/
// «web»: captura de una página web (el servidor de la web arma el .zip y calcula la huella).
const TIPOS = new Set(['archivo', 'texto', 'chat', 'web'])

export const TIPOS_INFORME = new Set([
  'informe_registrar',
  'informe_consultar',
  'informe_ots_pendientes',
  'informe_ots_guardar',
  'informe_resello_pendientes',
  'informe_resello_guardar',
  'informe_aviso_guardar',
  'informe_contacto_guardar',
  'contacto_baja',
])

const EMAIL = /^[^\s@<>()[\],;:"]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
const MAX_OTS = 20_000
const MAX_RESELLOS = 50
const HORA_MS = 60 * 60 * 1000
const DIA_MS = 24 * HORA_MS

interface Sello {
  servicio: string
  hora: string
  serie: string
  politica: string
  firmante: string
  tsr: string
}

const texto = (v: unknown, max: number) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null)

function leerSellos(valor: unknown): Sello[] | null {
  if (!Array.isArray(valor) || valor.length > 3) return null
  const sellos: Sello[] = []
  for (const s of valor) {
    const servicio = texto(s?.servicio, 40)
    const hora = texto(s?.hora, 40)
    const serie = texto(s?.serie, 120) ?? ''
    const politica = texto(s?.politica, 120) ?? ''
    const firmante = texto(s?.firmante, 200)
    const tsr = texto(s?.tsr, 24_000)
    if (!servicio || !hora || Number.isNaN(Date.parse(hora)) || !firmante || !tsr || !/^[A-Za-z0-9+/=]+$/.test(tsr)) {
      return null
    }
    sellos.push({ servicio, hora, serie, politica, firmante, tsr })
  }
  return sellos
}

/** Comprobante OTS en base64: string si es válido, null si es inválido. */
function leerOts(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_OTS && BASE64.test(v) ? v : null
}

/** Fecha ISO válida, normalizada; null si no lo es. */
function leerIso(v: unknown): string | null {
  if (typeof v !== 'string' || v.length === 0 || v.length > 40) return null
  const t = Date.parse(v)
  return Number.isNaN(t) ? null : new Date(t).toISOString()
}

function leerLimite(v: unknown, max: number): number {
  const n = typeof v === 'number' ? Math.floor(v) : Number.parseInt(String(v ?? ''), 10)
  return Number.isFinite(n) && n >= 1 ? Math.min(n, max) : max
}

const invalido = { estado: 400, cuerpo: { ok: false, error: 'Datos inválidos' } }
const noExiste = { estado: 404, cuerpo: { ok: false, error: 'El informe no existe' } }
const fallo = (que: string) => ({ estado: 500, cuerpo: { ok: false, error: `No se pudo ${que}` } })

async function otsPendientes(admin: Admin, body: Record<string, unknown>) {
  const ahora = Date.now()
  // Los mails para el aviso de Bitcoin no se guardan más de 30 días.
  await admin.from('informes_integridad').update({ aviso_email: null, aviso_hasta: null })
    .not('aviso_email', 'is', null).lt('aviso_hasta', new Date(ahora).toISOString())
  const { data, error } = await admin
    .from('informes_integridad')
    .select('numero, ots')
    .not('ots', 'is', null)
    .is('ots_bloque', null)
    .lt('creado', new Date(ahora - HORA_MS).toISOString())
    .gt('creado', new Date(ahora - 60 * DIA_MS).toISOString())
    .order('creado', { ascending: true })
    .limit(leerLimite(body.limite, 50))
  if (error) return fallo('consultar')
  return { estado: 200, cuerpo: { ok: true, informes: data ?? [] } }
}

async function otsGuardar(admin: Admin, body: Record<string, unknown>) {
  const numero = String(body.numero ?? '').toUpperCase()
  const ots = leerOts(body.ots)
  if (!NUMERO.test(numero) || !ots) return invalido
  const cambios: Record<string, unknown> = { ots }
  if (body.bloque !== undefined && body.bloque !== null) {
    const b = body.bloque
    if (typeof b !== 'number' || !Number.isInteger(b) || b <= 0 || b > 2_147_483_647) return invalido
    cambios.ots_bloque = b
  }
  if (body.hora !== undefined && body.hora !== null) {
    const hora = leerIso(body.hora)
    if (!hora) return invalido
    cambios.ots_hora = hora
  }
  const { data, error } = await admin
    .from('informes_integridad')
    .update(cambios)
    .eq('numero', numero)
    .select('numero')
  if (error) {
    console.error('[ingesta-web] informe ots:', error.message)
    return fallo('guardar')
  }
  if (!data?.length) return noExiste
  console.log(`[ingesta-web] informe ${numero}: ots ${cambios.ots_bloque ? `en el bloque ${cambios.ots_bloque}` : 'actualizado'}`)
  // Confirmado en Bitcoin: si alguien pidió el aviso, la web lo manda y el mail se borra acá mismo.
  let aviso: string | null = null
  if (cambios.ots_bloque) {
    const { data: a } = await admin.from('informes_integridad').select('aviso_email')
      .eq('numero', numero).gt('aviso_hasta', new Date().toISOString()).maybeSingle()
    const email = (a as { aviso_email?: string | null } | null)?.aviso_email ?? null
    if (email) {
      // Se borra solo si sigue siendo el mismo: dos controles a la vez no mandan dos avisos.
      const { data: borrado } = await admin.from('informes_integridad').update({ aviso_email: null, aviso_hasta: null })
        .eq('numero', numero).eq('aviso_email', email).select('numero')
      if (borrado?.length) aviso = email
    }
  }
  return { estado: 200, cuerpo: { ok: true, ...(aviso ? { aviso } : {}) } }
}

async function reselloPendientes(admin: Admin, body: Record<string, unknown>) {
  const { data, error } = await admin
    .from('informes_integridad')
    .select('numero, sha256, sellos, resellos')
    .lte('proximo_resello', new Date().toISOString())
    .order('proximo_resello', { ascending: true })
    .limit(leerLimite(body.limite, 20))
  if (error) return fallo('consultar')
  return { estado: 200, cuerpo: { ok: true, informes: data ?? [] } }
}

async function reselloGuardar(admin: Admin, body: Record<string, unknown>) {
  const numero = String(body.numero ?? '').toUpperCase()
  const r = body.resello as Record<string, unknown> | null | undefined
  if (!NUMERO.test(numero) || !r || typeof r !== 'object' || Array.isArray(r)) return invalido
  const hora = leerIso(r.hora)
  const huella = String(r.huella ?? '').toLowerCase()
  const sellos = leerSellos(r.sellos ?? [])
  if (!hora || !SHA256.test(huella) || !sellos) return invalido
  const resello: Record<string, unknown> = { hora, huella, sellos }
  if (r.ots !== undefined && r.ots !== null) {
    const ots = leerOts(r.ots)
    if (!ots) return invalido
    resello.ots = ots
  }
  // proximo_resello: ausente = no se toca; null = no programar otro; ISO = fecha.
  let proximo: string | null | undefined
  if (body.proximo_resello === null) proximo = null
  else if (body.proximo_resello !== undefined) {
    proximo = leerIso(body.proximo_resello)
    if (!proximo) return invalido
  }

  const { data: actual, error: errLeer } = await admin
    .from('informes_integridad')
    .select('resellos')
    .eq('numero', numero)
    .maybeSingle()
  if (errLeer) return fallo('consultar')
  if (!actual) return noExiste
  const previos: unknown[] = Array.isArray(actual.resellos) ? actual.resellos : []
  if (previos.length >= MAX_RESELLOS) {
    return { estado: 409, cuerpo: { ok: false, error: `El informe ya tiene ${MAX_RESELLOS} resellos` } }
  }
  const cambios: Record<string, unknown> = { resellos: [...previos, resello] }
  if (proximo !== undefined) cambios.proximo_resello = proximo
  const { error } = await admin.from('informes_integridad').update(cambios).eq('numero', numero)
  if (error) {
    console.error('[ingesta-web] informe resello:', error.message)
    return fallo('guardar')
  }
  console.log(`[ingesta-web] informe ${numero}: resello ${previos.length + 1} (${sellos.length} sellos)`)
  return { estado: 200, cuerpo: { ok: true } }
}

async function avisoGuardar(admin: Admin, body: Record<string, unknown>) {
  const numero = String(body.numero ?? '').toUpperCase()
  const email = String(body.email ?? '').trim().toLowerCase()
  if (!NUMERO.test(numero) || email.length > 254 || !EMAIL.test(email)) return invalido
  const { data, error } = await admin.from('informes_integridad').select('ots, ots_bloque').eq('numero', numero).maybeSingle()
  if (error) return fallo('consultar')
  if (!data) return noExiste
  const f = data as { ots: string | null; ots_bloque: number | null }
  if (!f.ots || f.ots_bloque) return { estado: 200, cuerpo: { ok: true, guardado: false } }
  const { error: e2 } = await admin.from('informes_integridad')
    .update({ aviso_email: email, aviso_hasta: new Date(Date.now() + 30 * DIA_MS).toISOString() }).eq('numero', numero)
  if (e2) return fallo('guardar')
  console.log(`[ingesta-web] informe ${numero}: aviso de Bitcoin pedido`)
  return { estado: 200, cuerpo: { ok: true, guardado: true } }
}

async function contactoGuardar(admin: Admin, body: Record<string, unknown>) {
  const numero = String(body.numero ?? '').toUpperCase()
  const email = String(body.email ?? '').trim().toLowerCase()
  if (!NUMERO.test(numero) || email.length > 254 || !EMAIL.test(email)) return invalido
  const { data: inf } = await admin.from('informes_integridad').select('tipo').eq('numero', numero).maybeSingle()
  if (!inf) return noExiste
  const origen = body.origen === 'extension' ? 'extension' : body.origen === 'web' ? 'web' : null
  // Quien ya se dio de baja no vuelve a quedar suscripto por pedir otro informe, salvo que vuelva a tildar la casilla.
  const novedades = body.novedades === true
  const { data, error } = await admin.from('herramientas_contactos')
    .insert({ email, numero, tipo_informe: (inf as { tipo: string }).tipo, origen, novedades })
    .select('baja_token').single()
  if (error) {
    console.error('[ingesta-web] contacto:', error.message)
    return fallo('guardar')
  }
  if (novedades) await admin.from('herramientas_contactos').update({ baja_at: null }).ilike('email', email).not('baja_at', 'is', null)
  console.log(`[ingesta-web] informe ${numero}: contacto guardado${novedades ? ' (con novedades)' : ''}`)
  return { estado: 200, cuerpo: { ok: true, baja: (data as { baja_token: string }).baja_token } }
}

async function contactoBaja(admin: Admin, body: Record<string, unknown>) {
  const token = String(body.token ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(token)) return invalido
  const { data } = await admin.from('herramientas_contactos').select('email').eq('baja_token', token).maybeSingle()
  const email = (data as { email?: string } | null)?.email
  if (!email) return noExiste
  const { error } = await admin.from('herramientas_contactos').update({ novedades: false, baja_at: new Date().toISOString() })
    .ilike('email', email).is('baja_at', null)
  if (error) return fallo('guardar')
  // Tampoco recibe el aviso de Bitcoin pendiente.
  await admin.from('informes_integridad').update({ aviso_email: null, aviso_hasta: null }).eq('aviso_email', email)
  console.log('[ingesta-web] contacto dado de baja')
  return { estado: 200, cuerpo: { ok: true } }
}

export async function manejarInforme(
  admin: Admin,
  body: Record<string, unknown>,
): Promise<{ estado: number; cuerpo: unknown }> {
  if (body.tipo === 'informe_ots_pendientes') return otsPendientes(admin, body)
  if (body.tipo === 'informe_ots_guardar') return otsGuardar(admin, body)
  if (body.tipo === 'informe_aviso_guardar') return avisoGuardar(admin, body)
  if (body.tipo === 'informe_contacto_guardar') return contactoGuardar(admin, body)
  if (body.tipo === 'contacto_baja') return contactoBaja(admin, body)
  if (body.tipo === 'informe_resello_pendientes') return reselloPendientes(admin, body)
  if (body.tipo === 'informe_resello_guardar') return reselloGuardar(admin, body)

  if (body.tipo === 'informe_consultar') {
    const numero = String(body.numero ?? '').toUpperCase()
    const sha256 = String(body.sha256 ?? '').toLowerCase()
    if (NUMERO.test(numero)) {
      const { data, error } = await admin
        .from('informes_integridad')
        .select('numero, sha256, tipo, creado, sellos, ots, ots_bloque, ots_hora, resellos')
        .eq('numero', numero)
        .maybeSingle()
      if (error) return { estado: 500, cuerpo: { ok: false, error: 'No se pudo consultar' } }
      return { estado: 200, cuerpo: { ok: true, informe: data ?? null } }
    }
    if (SHA256.test(sha256)) {
      const { data, error } = await admin
        .from('informes_integridad')
        .select('numero, tipo, creado')
        .eq('sha256', sha256)
        .order('creado', { ascending: false })
        .limit(20)
      if (error) return { estado: 500, cuerpo: { ok: false, error: 'No se pudo consultar' } }
      return { estado: 200, cuerpo: { ok: true, informes: data ?? [] } }
    }
    return { estado: 400, cuerpo: { ok: false, error: 'Falta numero o sha256 válidos' } }
  }

  const numero = String(body.numero ?? '')
  const sha256 = String(body.sha256 ?? '')
  const tipo = String(body.tipo_informe ?? '')
  const sellos = leerSellos(body.sellos ?? [])
  if (!NUMERO.test(numero) || !SHA256.test(sha256) || !TIPOS.has(tipo) || !sellos) return invalido
  const fila: Record<string, unknown> = { numero, sha256, tipo, sellos }
  if (body.ots !== undefined && body.ots !== null) {
    const ots = leerOts(body.ots)
    if (!ots) return invalido
    fila.ots = ots
  }
  if (body.proximo_resello !== undefined && body.proximo_resello !== null) {
    const proximo = leerIso(body.proximo_resello)
    if (!proximo) return invalido
    fila.proximo_resello = proximo
  }
  // De dónde salió el informe (para medir el uso): la web (/herramientas) o la extensión.
  if (body.origen === 'web' || body.origen === 'extension') fila.origen = body.origen
  const { error } = await admin.from('informes_integridad').insert(fila)
  if (error) {
    if (error.code === '23505') return { estado: 409, cuerpo: { ok: false, error: 'El número ya existe' } }
    console.error('[ingesta-web] informe:', error.message)
    return { estado: 500, cuerpo: { ok: false, error: 'No se pudo registrar' } }
  }
  console.log(`[ingesta-web] informe ${numero} registrado (${tipo}, ${sellos.length} sellos${fila.ots ? ', ots' : ''})`)
  return { estado: 200, cuerpo: { ok: true } }
}
