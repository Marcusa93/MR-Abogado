// Expediente LM: arma el contexto del expediente que el modelo recibe precargado.
//
// Todo se lee con el cliente del usuario, así la visibilidad la decide RLS (can_view_expediente).
// Cada ítem lleva una referencia corta y estable dentro de la conversación (A12, N3, T2…) que el
// modelo usa para citar; `refs` traduce cada referencia a la fila real.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { datosDeFicha, type FichaDatos } from '../_shared/ficha-cambios.ts'

export type TipoFuente = 'actuacion' | 'notificacion' | 'tarea' | 'audiencia' | 'escrito' | 'documento' | 'ficha' | 'miembro'
export interface Fuente { tipo: TipoFuente; id: string }

export interface Contexto {
  texto: string
  refs: Record<string, Fuente>
  ficha: FichaDatos
  fichaExiste: boolean
  /** profile_id por ref de miembro (M1…). */
  miembros: Record<string, string>
  /** id de actuación → ref, para las fuentes que el usuario marcó. */
  refPorActuacion: Record<string, string>
  caratula: string
}

// Tope del contexto: por encima, las actuaciones más viejas quedan solo con fecha y título.
const MAX_CONTEXTO = 140_000

export function fechaAr(iso: string | null | undefined): string {
  if (!iso) return 's/f'
  const d = iso.slice(0, 10).split('-')
  return d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : iso
}

export function hoyTucuman(): string {
  return new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)
}

function limpiar(s: unknown, max = 600): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max)}…` : t
}

function nombre(p: { nombre?: string | null; apellido?: string | null } | null | undefined): string {
  if (!p) return ''
  return [p.nombre, p.apellido].filter(Boolean).join(' ')
}

// deno-lint-ignore no-explicit-any
type Any = any

export async function armarContexto(db: SupabaseClient, expedienteId: string, userId: string): Promise<Contexto | null> {
  const { data: exp } = await db.from('expedientes')
    .select('id, numero, numero_sae, caratula, fuero, estado_interno, estado_sae, estado_organismo, fecha_inicio_proceso, fecha_alta, fecha_cierre, ultima_sincronizacion_sae, observaciones, abogado_responsable_id, clientes:clientes(nombre, apellido)')
    .eq('id', expedienteId).is('deleted_at', null).maybeSingle()
  if (!exp) return null
  const e = exp as Any

  const [mov, notif, tar, aud, esc, adj, fic, miem] = await Promise.all([
    db.from('sae_movements')
      .select('id, fecha, titulo, tipo_movimiento, ai_summary, ai_extracted, is_key, is_audiencia, tiene_documentos, docs_leidos_at, cuerpo')
      .eq('expediente_id', expedienteId).order('fecha', { ascending: true }).order('created_at', { ascending: true }).limit(600),
    db.from('sae_notificaciones')
      .select('id, titulo, tipo, oficina, fecha_emision, ia_resumen, leida, plazo_estimado_dias')
      .eq('expediente_id', expedienteId).order('fecha_emision', { ascending: true }).limit(60),
    db.from('tareas')
      .select('id, titulo, descripcion, fecha_vencimiento, prioridad, estado, completada_at, asignado:profiles!tareas_asignado_a_fkey(nombre, apellido)')
      .eq('expediente_id', expedienteId).neq('estado', 'CANCELADA').order('created_at', { ascending: true }).limit(80),
    db.from('audiencias')
      .select('id, fecha, hora, estado, notas, resultado')
      .eq('expediente_id', expedienteId).order('fecha', { ascending: true }).limit(40),
    db.from('escritos')
      .select('id, titulo, tipo, estado, created_at, presentado_sae_at')
      .eq('expediente_id', expedienteId).order('created_at', { ascending: true }).limit(60),
    db.from('adjuntos')
      .select('id, nombre_archivo, categoria, descripcion, created_at')
      .eq('expediente_id', expedienteId).is('deleted_at', null).order('created_at', { ascending: true }).limit(60),
    db.from('expediente_fichas').select('*').eq('expediente_id', expedienteId).maybeSingle(),
    db.from('expediente_miembros')
      .select('profile_id, rol, profile:profiles(nombre, apellido)')
      .eq('expediente_id', expedienteId).eq('activo', true),
  ])

  const refs: Record<string, Fuente> = {}
  const miembros: Record<string, string> = {}
  const refPorActuacion: Record<string, string> = {}
  const partes: string[] = []

  // ── Expediente ──────────────────────────────────────────────────────────
  const cliente = nombre(e.clientes)
  partes.push([
    '## EXPEDIENTE',
    `Carátula: ${e.caratula ?? '(sin carátula)'}`,
    `Número: ${e.numero}${e.numero_sae ? ` · SAE ${e.numero_sae}` : ''}`,
    cliente ? `Cliente del estudio: ${cliente}` : '',
    e.fuero ? `Fuero: ${e.fuero}` : '',
    `Estado interno: ${e.estado_interno}${e.estado_sae ? ` · Estado en SAE: ${e.estado_sae}` : ''}${e.estado_organismo ? ` · En el organismo: ${e.estado_organismo}` : ''}`,
    `Inicio del proceso: ${fechaAr(e.fecha_inicio_proceso ?? e.fecha_alta)}${e.fecha_cierre ? ` · Cierre: ${fechaAr(e.fecha_cierre)}` : ''}`,
    `Última sincronización con SAE: ${e.ultima_sincronizacion_sae ? `${fechaAr(e.ultima_sincronizacion_sae)} ${String(e.ultima_sincronizacion_sae).slice(11, 16)} UTC` : 'nunca'}`,
    e.observaciones ? `Observaciones internas: ${limpiar(e.observaciones, 800)}` : '',
  ].filter(Boolean).join('\n'))

  // ── Equipo ──────────────────────────────────────────────────────────────
  const equipo: string[] = []
  let m = 0
  for (const x of (miem.data ?? []) as Any[]) {
    m++
    const ref = `M${m}`
    miembros[ref] = x.profile_id
    refs[ref] = { tipo: 'miembro', id: x.profile_id }
    equipo.push(`[${ref}] ${nombre(x.profile)} (${x.rol})${x.profile_id === userId ? ' ← es quien escribe' : ''}`)
  }
  if (equipo.length) partes.push(`## EQUIPO DEL EXPEDIENTE\n${equipo.join('\n')}`)

  // ── Ficha procesal ──────────────────────────────────────────────────────
  const ficha = datosDeFicha(fic.data as Record<string, unknown> | null)
  refs.F = { tipo: 'ficha', id: expedienteId }
  const fichaTxt: string[] = ['## FICHA PROCESAL [F]']
  if (!fic.data) fichaTxt.push('(Todavía no hay ficha armada.)')
  else {
    if (ficha.resumen) fichaTxt.push(`De qué trata: ${ficha.resumen}`)
    if (ficha.demanda) fichaTxt.push(`Demanda: ${ficha.demanda}`)
    if (ficha.contestacion) fichaTxt.push(`Contestación: ${ficha.contestacion}`)
    if (ficha.prueba.length) fichaTxt.push(`Prueba:\n${ficha.prueba.map((p) => `- (${p.id}) ${p.medio}: ${p.detalle} [${p.estado}]`).join('\n')}`)
    if (ficha.resoluciones.length) fichaTxt.push(`Resoluciones:\n${ficha.resoluciones.map((r) => `- ${r.fecha}: ${r.texto}`).join('\n')}`)
    if (ficha.proximo_paso) fichaTxt.push(`Próximo paso: ${ficha.proximo_paso}`)
    if (!(fic.data as Any).revisada) fichaTxt.push('(La armó la IA y nadie la revisó todavía.)')
  }
  partes.push(fichaTxt.join('\n'))

  // ── Actuaciones ─────────────────────────────────────────────────────────
  const movs = (mov.data ?? []) as Any[]
  const lineas: string[] = []
  movs.forEach((x, i) => {
    const ref = `A${i + 1}`
    refs[ref] = { tipo: 'actuacion', id: x.id }
    refPorActuacion[x.id] = ref
    const marcas = [x.is_key ? 'clave' : '', x.is_audiencia ? 'audiencia' : '', x.tiene_documentos ? (x.docs_leidos_at ? 'PDF leído' : 'PDF sin leer') : ''].filter(Boolean).join(', ')
    const plazos = Array.isArray(x.ai_extracted?.plazos) && x.ai_extracted.plazos.length
      ? ` · Plazos que la IA detectó (estimación, sin verificar): ${x.ai_extracted.plazos.map((p: Any) => `${p.dias ?? '?'} días ${p.habiles === false ? 'corridos' : 'hábiles'} — ${limpiar(p.descripcion, 120)}`).join('; ')}`
      : ''
    lineas.push(`[${ref}] ${fechaAr(x.fecha)} · ${limpiar(x.titulo, 200)}${x.tipo_movimiento ? ` (${x.tipo_movimiento})` : ''}${marcas ? ` [${marcas}]` : ''}` +
      `${x.ai_summary ? `\n    Resumen: ${limpiar(x.ai_summary, 700)}` : x.cuerpo ? `\n    Texto: ${limpiar(x.cuerpo, 400)}` : ''}${plazos}`)
  })

  // ── Notificaciones ──────────────────────────────────────────────────────
  const notifs = ((notif.data ?? []) as Any[]).map((x, i) => {
    const ref = `N${i + 1}`
    refs[ref] = { tipo: 'notificacion', id: x.id }
    return `[${ref}] ${fechaAr(x.fecha_emision)} · ${limpiar(x.titulo ?? x.tipo, 200)}${x.oficina ? ` · ${limpiar(x.oficina, 80)}` : ''}${x.leida ? '' : ' [sin leer]'}` +
      `${x.ia_resumen ? `\n    Resumen: ${limpiar(x.ia_resumen, 500)}` : ''}`
  })

  // ── Tareas ──────────────────────────────────────────────────────────────
  const tareas = ((tar.data ?? []) as Any[]).map((x, i) => {
    const ref = `T${i + 1}`
    refs[ref] = { tipo: 'tarea', id: x.id }
    return `[${ref}] ${x.estado} · ${limpiar(x.titulo, 200)}${x.fecha_vencimiento ? ` · vence ${fechaAr(x.fecha_vencimiento)}` : ''} · prioridad ${x.prioridad}${x.asignado ? ` · asignada a ${nombre(x.asignado)}` : ''}${x.descripcion ? `\n    ${limpiar(x.descripcion, 300)}` : ''}`
  })

  // ── Audiencias ──────────────────────────────────────────────────────────
  const audiencias = ((aud.data ?? []) as Any[]).map((x, i) => {
    const ref = `H${i + 1}`
    refs[ref] = { tipo: 'audiencia', id: x.id }
    return `[${ref}] ${fechaAr(x.fecha)}${x.hora ? ` ${String(x.hora).slice(0, 5)}` : ''} · ${x.estado}${x.notas ? ` · ${limpiar(x.notas, 300)}` : ''}${x.resultado ? ` · Resultado: ${limpiar(x.resultado, 300)}` : ''}`
  })

  // ── Escritos y documentos ───────────────────────────────────────────────
  const escritos = ((esc.data ?? []) as Any[]).map((x, i) => {
    const ref = `E${i + 1}`
    refs[ref] = { tipo: 'escrito', id: x.id }
    return `[${ref}] ${fechaAr(x.created_at)} · ${limpiar(x.titulo, 200)} (${x.tipo}) · ${x.estado}${x.presentado_sae_at ? ` · presentado en SAE el ${fechaAr(x.presentado_sae_at)}` : ''}`
  })
  const documentos = ((adj.data ?? []) as Any[]).map((x, i) => {
    const ref = `D${i + 1}`
    refs[ref] = { tipo: 'documento', id: x.id }
    return `[${ref}] ${fechaAr(x.created_at)} · ${limpiar(x.nombre_archivo, 160)}${x.categoria ? ` (${x.categoria})` : ''}${x.descripcion ? ` · ${limpiar(x.descripcion, 200)}` : ''}`
  })

  const resto = [
    `## NOTIFICACIONES\n${notifs.length ? notifs.join('\n') : '(ninguna)'}`,
    `## TAREAS\n${tareas.length ? tareas.join('\n') : '(ninguna)'}`,
    `## AUDIENCIAS\n${audiencias.length ? audiencias.join('\n') : '(ninguna)'}`,
    `## ESCRITOS DEL ESTUDIO\n${escritos.length ? escritos.join('\n') : '(ninguno)'}`,
    `## DOCUMENTOS\n${documentos.length ? documentos.join('\n') : '(ninguno)'}`,
  ]

  // Si no entra todo, las actuaciones más viejas quedan con fecha y título.
  let actuaciones = lineas
  const medida = () => partes.join('\n\n').length + resto.join('\n\n').length + actuaciones.join('\n').length
  if (medida() > MAX_CONTEXTO) {
    actuaciones = [...lineas]
    for (let i = 0; i < actuaciones.length && medida() > MAX_CONTEXTO; i++) {
      actuaciones[i] = actuaciones[i].split('\n')[0]
    }
  }
  partes.push(`## ACTUACIONES (de la más vieja a la más nueva; ${movs.length} en total)\n${actuaciones.length ? actuaciones.join('\n') : '(ninguna)'}`)
  partes.push(...resto)

  return {
    texto: partes.join('\n\n'),
    refs,
    ficha,
    fichaExiste: !!fic.data,
    miembros,
    refPorActuacion,
    caratula: e.caratula ?? e.numero,
  }
}
