// Recepción de la web (25/12/2026): nombre y WhatsApp primero; después, el caso por escrito o por audio.
//
// POST { tipo: 'recepcion_inicio', nombre, telefono, acepta: true, atribucion? } → { ok, id, codigo }
// POST multipart (id, audio) → { ok, texto, segundos }: guarda el audio como pendiente y lo transcribe.
// POST { tipo: 'recepcion_audio_descartar', id } → borra el audio que la persona no quiso mandar.
// POST { tipo: 'recepcion_turno', id, mensajes, datos, completo, con_audio } → { ok, consulta_id, completada, nombre, telefono }
//   Con el primer mensaje crea la consulta (o usa la abierta con el mismo teléfono). `completada` es true una sola vez.
// POST { tipo: 'recepcion_mantenimiento' } (la web lo llama cada 15 minutos): avisa las que quedaron a medias
//   (las devuelve en `cortadas` y la web manda el Telegram) y borra los audios sin enviar de más de 24 h, los de más de
//   30 días de quien no pasó a ser cliente y las recepciones vacías.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { checkLlmGuard, logLlmCall } from '../_shared/llm-guard.ts'
import { registrarCosto } from '../_shared/openrouter.ts'
import { type Atribucion, leerAtribucion } from '../_shared/web-atribucion.ts'
import {
  codigoRecepcion, datosAviso, DIAS_AUDIO, leerInicio, leerMensajes, lineasNota, MAX_AUDIOS_POR_RECEPCION, MAX_BYTES_AUDIO,
  MAX_SEGUNDOS_AUDIO, MINUTOS_A_MEDIAS, PREFIJO_AUDIO, textoDeSegmentos, tipoAudio,
} from '../_shared/recepcion-web.ts'

// deno-lint-ignore no-explicit-any
type Any = any
type Admin = SupabaseClient<Any, Any, Any>
export type Salida = { estado: number; cuerpo: Record<string, unknown> }

/** Lo que ingesta-web ya sabe hacer con las consultas. */
export interface Consultas {
  ownerId: string
  /** Consulta abierta con ese teléfono, o una nueva. */
  abrir(d: { nombre: string; telefono: string; atribucion: Atribucion | null }): Promise<{ id: string; nueva: boolean }>
  sumarNota(consultaId: string, titulo: string, lineas: string[]): Promise<void>
  avisar(consultaId: string, titulo: string, mensaje: string): Promise<void>
}

const BUCKET = 'adjuntos'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const TIPOS_RECEPCION = new Set(['recepcion_inicio', 'recepcion_audio_descartar', 'recepcion_turno', 'recepcion_mantenimiento'])

const mal = (error: string, estado = 400): Salida => ({ estado, cuerpo: { ok: false, error } })
const ahora = () => new Date().toISOString()
const hace = (ms: number) => new Date(Date.now() - ms).toISOString()

async function buscar(admin: Admin, id: unknown): Promise<Any | null> {
  if (typeof id !== 'string' || !UUID.test(id)) return null
  const { data, error } = await admin.from('recepciones_web').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

async function cambiar(admin: Admin, id: string, cambios: Record<string, unknown>) {
  const { error } = await admin.from('recepciones_web').update({ ...cambios, updated_at: ahora() }).eq('id', id)
  if (error) throw new Error(error.message)
}

async function inicio(admin: Admin, b: Any): Promise<Salida> {
  const d = leerInicio(b)
  if (typeof d === 'string') return mal(d)
  for (let i = 0; i < 3; i++) {
    const codigo = codigoRecepcion(crypto.getRandomValues(new Uint8Array(5)))
    const { data, error } = await admin.from('recepciones_web')
      .insert({ ...d, codigo, atribucion: leerAtribucion(b.atribucion) }).select('id').single()
    if (!error) return { estado: 200, cuerpo: { ok: true, id: data.id, codigo } }
    if (error.code !== '23505') throw new Error(error.message) // 23505: código repetido, se sortea otro
  }
  throw new Error('No se pudo generar el código')
}

async function borrarPendiente(admin: Admin, r: Any) {
  if (!r.audio_pendiente?.ruta) return
  const { error } = await admin.storage.from(BUCKET).remove([r.audio_pendiente.ruta])
  if (error) throw new Error(error.message)
}

async function transcribir(audio: Blob, ext: string): Promise<{ texto: string; segundos: number | null }> {
  const proveedores = [
    { url: 'https://api.groq.com/openai/v1/audio/transcriptions', key: Deno.env.get('GROQ_API_KEY'), model: 'whisper-large-v3-turbo', seg: 0.04 / 3600 },
    { url: 'https://api.openai.com/v1/audio/transcriptions', key: Deno.env.get('OPENAI_API_KEY'), model: 'whisper-1', seg: 0.0001 },
  ]
  let ultimo = 'sin proveedor de transcripción'
  for (const p of proveedores) {
    if (!p.key) continue
    const f = new FormData()
    f.append('file', audio, `audio.${ext}`)
    f.append('model', p.model)
    f.append('language', 'es')
    f.append('response_format', 'verbose_json')
    f.append('temperature', '0')
    try {
      const r = await fetch(p.url, { method: 'POST', headers: { Authorization: `Bearer ${p.key}` }, body: f, signal: AbortSignal.timeout(40_000) })
      if (!r.ok) { ultimo = `${p.model} ${r.status}`; continue }
      const d = await r.json() as Any
      const segundos = typeof d.duration === 'number' ? d.duration : null
      if (segundos) registrarCosto('recepcion-web-audio', p.model, { costo_usd: segundos * p.seg })
      return { texto: textoDeSegmentos(d.segments?.length ? d.segments : [{ text: d.text ?? '' }]), segundos }
    } catch (e) { ultimo = `${p.model}: ${e instanceof Error ? e.message : e}` }
  }
  throw new Error(`transcripción: ${ultimo}`)
}

export async function recepcionAudio(admin: Admin, form: FormData, ownerId: string): Promise<Salida> {
  const r = await buscar(admin, form.get('id'))
  if (!r) return mal('No encontramos tu consulta. Actualizá la página.', 404)
  if (r.completa_at) return mal('Tu consulta ya está enviada.', 409)
  const audio = form.get('audio')
  if (!(audio instanceof Blob) || audio.size < 500) return mal('El audio llegó vacío. Grabalo de nuevo.')
  if (audio.size > MAX_BYTES_AUDIO) return mal('El audio es muy largo. Grabá hasta 3 minutos.', 413)
  const tipo = tipoAudio(audio.type)
  if (!tipo) return mal('Tu navegador graba en un formato que no podemos leer. Contalo por escrito.', 415)
  if (r.audios_subidos >= MAX_AUDIOS_POR_RECEPCION) return mal('Ya recibimos varios audios tuyos. Seguí por escrito.', 429)
  // Tope por minuto de todo el estudio; el audio cuenta como una llamada.
  const guard = await checkLlmGuard(admin, ownerId, 'recepcion-web-audio', 1000)
  if (!guard.ok) return mal('Estamos recibiendo muchos audios. Probá en un minuto o contalo por escrito.', guard.status)
  logLlmCall(admin, ownerId, 'recepcion-web-audio', 1000)

  await borrarPendiente(admin, r)
  await cambiar(admin, r.id, { audio_pendiente: null, audios_subidos: r.audios_subidos + 1 })

  const { texto, segundos } = await transcribir(audio, tipo.ext)
  if (segundos && segundos > MAX_SEGUNDOS_AUDIO + 10) return mal('El audio es muy largo. Grabá hasta 3 minutos.', 413)
  if (!texto) return mal('No se escuchó bien. Probá de nuevo más cerca del micrófono, o contalo por escrito.', 422)

  const ruta = `recepcion-web/${r.id}/${Date.now()}.${tipo.ext}`
  const { error } = await admin.storage.from(BUCKET).upload(ruta, audio, { contentType: tipo.mime })
  // Si no se pudo guardar el audio, el texto sirve igual.
  if (error) console.error('[recepcion] guardar audio:', error.message)
  else await cambiar(admin, r.id, { audio_pendiente: { ruta, mime: tipo.mime, bytes: audio.size, segundos, texto, subido_at: ahora() } })
  return { estado: 200, cuerpo: { ok: true, texto: texto.slice(0, 4000), segundos } }
}

/** Pasa el audio enviado a los adjuntos de la consulta, con su transcripción. */
async function adjuntarAudio(admin: Admin, r: Any, consultaId: string, ownerId: string) {
  const a = r.audio_pendiente
  if (!a?.ruta) return
  const ext = String(a.ruta).split('.').pop()
  const nombre = `${PREFIJO_AUDIO}${r.codigo}-${Date.now()}.${ext}`
  const destino = `consultas/${consultaId}/${nombre}`
  const { error } = await admin.storage.from(BUCKET).move(a.ruta, destino)
  if (error) throw new Error(`mover audio: ${error.message}`)
  await cambiar(admin, r.id, { audio_pendiente: null })
  const { error: e } = await admin.from('adjuntos').insert({
    consulta_id: consultaId, nombre_archivo: nombre, tipo_mime: a.mime, tamano_bytes: a.bytes, storage_path: destino,
    categoria: null, descripcion: `Audio de la recepción de la web. Se borra a los ${DIAS_AUDIO} días si no pasa a ser cliente.`,
    uploaded_by: ownerId, ai_full_text: a.texto, ai_analyzed_at: ahora(),
  })
  if (e) {
    // Sin fila en adjuntos nadie lo vería ni se borraría a los 30 días: no se deja suelto.
    await admin.storage.from(BUCKET).remove([destino])
    throw new Error(`adjunto: ${e.message}`)
  }
}

async function turno(admin: Admin, b: Any, c: Consultas): Promise<Salida> {
  const r = await buscar(admin, b.id)
  if (!r) return mal('Recepción inexistente', 404)
  if (r.completa_at) return { estado: 200, cuerpo: { ok: true, consulta_id: r.consulta_id, completada: false, nombre: r.nombre, telefono: r.telefono } }
  const mensajes = leerMensajes(b.mensajes)
  if (!mensajes.some((m) => m.role === 'user')) return mal('Falta el mensaje')
  const datos = b.datos && typeof b.datos === 'object' ? b.datos : r.datos

  let consultaId: string | null = r.consulta_id
  if (!consultaId) {
    const abierta = await c.abrir({ nombre: r.nombre, telefono: r.telefono, atribucion: r.atribucion })
    consultaId = abierta.id
  }
  await cambiar(admin, r.id, { consulta_id: consultaId, mensajes, datos })

  if (b.con_audio === true) {
    // La consulta ya está guardada: un problema con el archivo no la frena.
    await adjuntarAudio(admin, r, consultaId, c.ownerId).catch((e) => console.error('[recepcion]', e instanceof Error ? e.message : e))
  }

  let completada = false
  if (b.completo === true) {
    const { data, error } = await admin.from('recepciones_web').update({ completa_at: ahora() })
      .eq('id', r.id).is('completa_at', null).select('id')
    if (error) throw new Error(error.message)
    completada = (data ?? []).length > 0
    if (completada) {
      await c.sumarNota(consultaId, 'Contó su caso en la recepción de la web', lineasNota({ ...r, mensajes, datos }, true))
      await c.avisar(consultaId, `${datos?.urgente === true ? 'URGENTE · ' : ''}Consulta web: ${r.nombre}`, 'Contó su caso en la recepción de la web.')
    }
  }
  return { estado: 200, cuerpo: { ok: true, consulta_id: consultaId, completada, nombre: r.nombre, telefono: r.telefono } }
}

async function mantenimiento(admin: Admin, c: Consultas): Promise<Salida> {
  // La web manda por Telegram las que vienen en `cortadas` (server/conservacion.ts): el bot de avisos es suyo.
  const avisos: ReturnType<typeof datosAviso>[] = []
  const hecho = { a_medias: 0, audios_sin_enviar: 0, audios_vencidos: 0, vacias: 0 }

  const { data: cortadas, error } = await admin.from('recepciones_web').select('*')
    .is('completa_at', null).is('avisada_at', null).not('consulta_id', 'is', null)
    .lt('updated_at', hace(MINUTOS_A_MEDIAS * 60_000)).limit(20)
  if (error) throw new Error(error.message)
  for (const r of cortadas ?? []) {
    const { data: mia } = await admin.from('recepciones_web').update({ avisada_at: ahora() })
      .eq('id', r.id).is('avisada_at', null).select('id')
    if (!mia?.length) continue
    avisos.push(datosAviso(r)) // ya quedó marcada como avisada: no se repite
    try {
      await c.sumarNota(r.consulta_id, 'Recepción de la web a medias', lineasNota(r, false))
      await c.avisar(r.consulta_id, `Consulta web a medias: ${r.nombre}`, 'Empezó a contar su caso y se fue antes de terminar. Dejó su WhatsApp.')
    } catch (e) { console.error('[recepcion] a medias:', e instanceof Error ? e.message : e) } // que no se pierda el Telegram
    hecho.a_medias++
  }

  const { data: sueltos } = await admin.from('recepciones_web').select('id, audio_pendiente')
    .not('audio_pendiente', 'is', null).lt('updated_at', hace(24 * 3_600_000)).limit(50)
  for (const r of sueltos ?? []) {
    await borrarPendiente(admin, r)
    await admin.from('recepciones_web').update({ audio_pendiente: null }).eq('id', r.id)
    hecho.audios_sin_enviar++
  }

  // Al convertir la consulta, sus adjuntos pasan al expediente (consulta_id queda en null): esos no se tocan.
  const { data: viejos, error: e2 } = await admin.from('adjuntos').select('id, storage_path, consulta_id')
    .like('storage_path', `consultas/%/${PREFIJO_AUDIO}%`).is('deleted_at', null).is('expediente_id', null)
    .lt('created_at', hace(DIAS_AUDIO * 86_400_000)).limit(500)
  if (e2) throw new Error(e2.message)
  const { data: clientes, error: e3 } = await admin.from('consultas').select('id')
    .in('id', [...new Set((viejos ?? []).map((a) => a.consulta_id).filter(Boolean))]).not('convertida_expediente_id', 'is', null)
  if (e3) throw new Error(e3.message)
  const convertidas = new Set((clientes ?? []).map((c) => c.id))
  const vencidos = (viejos ?? []).filter((a) => a.consulta_id && !convertidas.has(a.consulta_id))
  for (const a of vencidos) {
    const { error: e } = await admin.storage.from(BUCKET).remove([a.storage_path])
    if (e) { console.error('[recepcion] borrar audio:', e.message); continue }
    // La transcripción queda en la conversación; en el adjunto se limpia junto con el archivo.
    await admin.from('adjuntos').update({ deleted_at: ahora(), ai_full_text: null }).eq('id', a.id)
    hecho.audios_vencidos++
  }

  // Dejaron nombre y WhatsApp pero no contaron nada: no hay consulta que atender.
  const { data: vacias } = await admin.from('recepciones_web').delete()
    .is('consulta_id', null).is('audio_pendiente', null).lt('created_at', hace(7 * 86_400_000)).select('id')
  hecho.vacias = vacias?.length ?? 0
  return { estado: 200, cuerpo: { ok: true, ...hecho, cortadas: avisos } }
}

export async function manejarRecepcion(admin: Admin, b: Any, c: Consultas): Promise<Salida> {
  if (b.tipo === 'recepcion_inicio') return await inicio(admin, b)
  if (b.tipo === 'recepcion_turno') return await turno(admin, b, c)
  if (b.tipo === 'recepcion_mantenimiento') return await mantenimiento(admin, c)
  const r = await buscar(admin, b.id)
  if (!r) return mal('Recepción inexistente', 404)
  await borrarPendiente(admin, r)
  await cambiar(admin, r.id, { audio_pendiente: null })
  return { estado: 200, cuerpo: { ok: true } }
}
