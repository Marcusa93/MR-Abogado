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
  /** id de actuación → ref. */
  refPorActuacion: Record<string, string>
  caratula: string
  /** Refs de las fuentes que el usuario dejó afuera (modo foco). */
  fuera: Set<string>
  /** Fuentes incluidas / total, si el usuario acotó las fuentes. */
  foco: { incluidas: number; total: number } | null
}

/**
 * Fuentes que el usuario tildó, como en NotebookLM. `todas` + ids: todas menos esas;
 * `solo` + ids: solo esas. Las refs (A12, N3…) no cambian con el foco: siguen numeradas sobre el total.
 */
export interface Foco { modo: 'todas' | 'solo'; ids: Set<string> }

export function leerFoco(x: unknown): Foco | null {
  const f = x as { modo?: unknown; ids?: unknown } | null
  if (!f || (f.modo !== 'todas' && f.modo !== 'solo') || !Array.isArray(f.ids)) return null
  const ids = new Set(f.ids.slice(0, 3000).map(String))
  if (f.modo === 'todas' && !ids.size) return null
  return { modo: f.modo, ids }
}

const incluida = (foco: Foco | null, id: string) => !foco || (foco.modo === 'todas' ? !foco.ids.has(id) : foco.ids.has(id))

// Tope del contexto: por encima, las actuaciones más viejas quedan solo con fecha y título.
const MAX_CONTEXTO = 140_000
// Con foco, las fuentes elegidas van con el texto completo (actuación + PDF) hasta este tope;
// las que no entran quedan con el resumen y se leen con leer_actuacion.
// Solo cuando el foco es real (pocas elegidas): si se dejan afuera unas pocas de 200, alcanza el resumen.
const MAX_TEXTO_FOCO = 200_000
const MAX_POR_FUENTE = 120_000
const MAX_ELEGIDAS_TEXTO = 40
const MAX_ESCRITOS_TEXTO = 5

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

export async function armarContexto(db: SupabaseClient, expedienteId: string, userId: string, foco: Foco | null = null): Promise<Contexto | null> {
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
      .select(`id, titulo, tipo, estado, created_at, presentado_sae_at${foco ? ', contenido' : ''}`)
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
  const fuera = new Set<string>()
  let totalFuentes = 0
  let incluidasFuentes = 0
  const cuenta = (ref: string, id: string) => {
    totalFuentes++
    if (incluida(foco, id)) { incluidasFuentes++; return true }
    fuera.add(ref)
    return false
  }

  // Con foco: texto completo de las elegidas, de la más nueva a la más vieja, hasta el tope.
  const completo: Record<string, string> = {}
  const elegidas = foco ? movs.filter((x) => incluida(foco, x.id)).reverse() : []
  if (foco && elegidas.length <= MAX_ELEGIDAS_TEXTO) {
    const conPdf = elegidas.filter((x) => x.tiene_documentos && x.docs_leidos_at).slice(0, 40).map((x) => x.id)
    const pdfs: Record<string, { file_name: string; texto: string }[]> = {}
    if (conPdf.length) {
      const { data } = await db.from('sae_documento_textos')
        .select('movement_id, file_name, texto').in('movement_id', conPdf).eq('estado', 'ok').order('created_at')
      for (const r of (data ?? []) as Any[]) (pdfs[r.movement_id] ??= []).push({ file_name: r.file_name, texto: String(r.texto ?? '') })
    }
    let resto = MAX_TEXTO_FOCO
    for (const x of elegidas) {
      const partesTxt: string[] = []
      const cuerpo = String(x.cuerpo ?? '').replace(/\s+/g, ' ').trim()
      if (cuerpo) partesTxt.push(`    Texto de la actuación: ${cuerpo}`)
      for (const p of pdfs[x.id] ?? []) {
        partesTxt.push(`    PDF «${p.file_name}»:\n${p.texto.replace(/\n{3,}/g, '\n\n').trim()}`)
      }
      let t = partesTxt.join('\n')
      if (!t) continue
      if (t.length > MAX_POR_FUENTE) t = `${t.slice(0, MAX_POR_FUENTE)}\n    [… sigue: el resto con leer_actuacion …]`
      if (t.length > resto) continue
      completo[x.id] = t
      resto -= t.length
    }
  }

  const lineas: string[] = []
  movs.forEach((x, i) => {
    const ref = `A${i + 1}`
    refs[ref] = { tipo: 'actuacion', id: x.id }
    refPorActuacion[x.id] = ref
    if (!cuenta(ref, x.id)) return
    const marcas = [x.is_key ? 'clave' : '', x.is_audiencia ? 'audiencia' : '', x.tiene_documentos ? (x.docs_leidos_at ? 'PDF leído' : 'PDF sin leer') : ''].filter(Boolean).join(', ')
    const plazos = Array.isArray(x.ai_extracted?.plazos) && x.ai_extracted.plazos.length
      ? ` · Plazos que la IA detectó (estimación, sin verificar): ${x.ai_extracted.plazos.map((p: Any) => `${p.dias ?? '?'} días ${p.habiles === false ? 'corridos' : 'hábiles'} — ${limpiar(p.descripcion, 120)}`).join('; ')}`
      : ''
    const cabecera = `[${ref}] ${fechaAr(x.fecha)} · ${limpiar(x.titulo, 200)}${x.tipo_movimiento ? ` (${x.tipo_movimiento})` : ''}${marcas ? ` [${marcas}]` : ''}`
    if (completo[x.id]) {
      lineas.push(`${cabecera}${plazos}\n${completo[x.id]}`)
      return
    }
    lineas.push(cabecera +
      `${x.ai_summary ? `\n    Resumen: ${limpiar(x.ai_summary, 700)}` : x.cuerpo ? `\n    Texto: ${limpiar(x.cuerpo, 400)}` : ''}${plazos}`)
  })

  // ── Notificaciones ──────────────────────────────────────────────────────
  const notifs = ((notif.data ?? []) as Any[]).flatMap((x, i) => {
    const ref = `N${i + 1}`
    refs[ref] = { tipo: 'notificacion', id: x.id }
    if (!cuenta(ref, x.id)) return []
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
  const escritosConTexto = !!foco && ((esc.data ?? []) as Any[]).filter((x) => incluida(foco, x.id)).length <= MAX_ESCRITOS_TEXTO
  const escritos = ((esc.data ?? []) as Any[]).flatMap((x, i) => {
    const ref = `E${i + 1}`
    refs[ref] = { tipo: 'escrito', id: x.id }
    if (!cuenta(ref, x.id)) return []
    const linea = `[${ref}] ${fechaAr(x.created_at)} · ${limpiar(x.titulo, 200)} (${x.tipo}) · ${x.estado}${x.presentado_sae_at ? ` · presentado en SAE el ${fechaAr(x.presentado_sae_at)}` : ''}`
    const cuerpo = escritosConTexto ? textoEscrito(x.contenido) : ''
    return [cuerpo ? `${linea}\n    Texto del escrito:\n${cuerpo.slice(0, 30_000)}` : linea]
  })
  const documentos = ((adj.data ?? []) as Any[]).flatMap((x, i) => {
    const ref = `D${i + 1}`
    refs[ref] = { tipo: 'documento', id: x.id }
    if (!cuenta(ref, x.id)) return []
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
  const tope = MAX_CONTEXTO + (Object.keys(completo).length ? MAX_TEXTO_FOCO : 0)
  if (medida() > tope) {
    actuaciones = [...lineas]
    for (let i = 0; i < actuaciones.length && medida() > tope; i++) {
      actuaciones[i] = actuaciones[i].split('\n')[0]
    }
  }
  const enFoco = foco && incluidasFuentes < totalFuentes
  if (enFoco) {
    partes.push([
      `## FOCO: EL USUARIO ELIGIÓ ${incluidasFuentes} DE ${totalFuentes} FUENTES`,
      'Respondé solo con las fuentes que figuran abajo (las elegidas van con su texto completo cuando entra). Las demás actuaciones, notificaciones, escritos y documentos quedaron afuera a propósito: no las uses ni las supongas.',
      'Si la respuesta necesita algo que no está en las elegidas, decí "no consta en las fuentes seleccionadas" y, si sirve, sugerí cuál sumar.',
      'La ficha, el equipo, las tareas y las audiencias son datos operativos y siempre están.',
    ].join('\n'))
  }
  partes.push(`## ACTUACIONES (de la más vieja a la más nueva; ${enFoco ? `${lineas.length} elegidas de ${movs.length}` : `${movs.length} en total`})\n${actuaciones.length ? actuaciones.join('\n') : '(ninguna)'}`)
  partes.push(...resto)

  return {
    texto: partes.join('\n\n'),
    refs,
    ficha,
    fichaExiste: !!fic.data,
    miembros,
    refPorActuacion,
    caratula: e.caratula ?? e.numero,
    fuera,
    foco: enFoco ? { incluidas: incluidasFuentes, total: totalFuentes } : null,
  }
}

/** Texto plano de un escrito del estudio ({ titulo, secciones: [{ titulo, parrafos }] }). */
function textoEscrito(c: Any): string {
  if (!c || typeof c !== 'object' || !Array.isArray(c.secciones)) return ''
  return c.secciones.map((s: Any) => [s?.titulo ? String(s.titulo).toUpperCase() : '', ...(Array.isArray(s?.parrafos) ? s.parrafos.map(String) : [])]
    .filter(Boolean).join('\n')).filter(Boolean).join('\n\n').trim()
}
