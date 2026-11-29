// Expediente LM: herramientas del motor. Todas actúan sobre el expediente abierto, nada más.
//
// Las escrituras van con el cliente del usuario (RLS decide). Cada una devuelve una `Accion`
// que queda en el mensaje del asistente con lo necesario para deshacerla, y deja rastro en audit_log.
// No hay herramientas para presentar, firmar, borrar ni escribirle al cliente.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import type { Contexto } from './contexto.ts'
import { fechaAr } from './contexto.ts'
import { leerActuacion as leerDocumentos, textosGuardados, type EntornoLectura } from './documentos.ts'
import {
  aplicarCambiosFicha, datosDeFicha, describirCambios, validarCambios, type FichaDatos,
} from '../_shared/ficha-cambios.ts'

export type TipoAccion = 'crear_tarea' | 'completar_tarea' | 'agendar_audiencia' | 'anotar_ficha'

export interface Accion {
  tipo: TipoAccion
  estado: 'hecha' | 'deshecha' | 'error'
  resumen: string
  registro_id?: string
  previo?: unknown
  error?: string
}

export const HERRAMIENTAS = [
  {
    type: 'function',
    function: {
      name: 'leer_actuacion',
      description: 'Lee el texto completo de una actuación del SAE, incluidos sus PDF adjuntos (escritos de las partes, cédulas, resoluciones). El contexto solo trae el resumen. Usala cuando la pregunta necesita el detalle: qué dispuso exactamente, qué pidió o alegó una parte, qué dice el escrito. Si el PDF todavía no se leyó, lo lee ahora (tarda unos segundos).',
      parameters: {
        type: 'object',
        properties: { ref: { type: 'string', description: 'Referencia de la actuación, p. ej. "A12".' } },
        required: ['ref'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'crear_tarea',
      description: 'Crea una tarea del estudio en este expediente. Usala cuando el abogado pide agendar, recordar, controlar o hacer algo ("agendá controlar la contestación el viernes", "que se reitere el oficio").',
      parameters: {
        type: 'object',
        properties: {
          titulo: { type: 'string', description: 'Qué hay que hacer, en una línea, empezando con un verbo.' },
          descripcion: { type: 'string', description: 'Detalle opcional: puntos a tener en cuenta, referencias.' },
          fecha_vencimiento: { type: 'string', description: 'AAAA-MM-DD. Solo si el abogado dio una fecha o un día concreto; convertí "el viernes" a fecha usando HOY. No calcules plazos procesales.' },
          prioridad: { type: 'string', enum: ['BAJA', 'MEDIA', 'ALTA', 'URGENTE'] },
          asignado_ref: { type: 'string', description: 'Ref del miembro del equipo (M1, M2…) si el abogado nombró a alguien. Si no, se asigna a quien escribe.' },
        },
        required: ['titulo'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'completar_tarea',
      description: 'Marca como completada una tarea existente de este expediente.',
      parameters: {
        type: 'object',
        properties: { ref: { type: 'string', description: 'Ref de la tarea, p. ej. "T3".' } },
        required: ['ref'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'agendar_audiencia',
      description: 'Agenda una audiencia de este expediente cuando el abogado informa fecha (y hora si la dice).',
      parameters: {
        type: 'object',
        properties: {
          fecha: { type: 'string', description: 'AAAA-MM-DD' },
          hora: { type: 'string', description: 'HH:MM, opcional' },
          notas: { type: 'string', description: 'Tipo de audiencia y puntos a tener en cuenta.' },
        },
        required: ['fecha', 'notas'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'anotar_ficha',
      description: 'Anota en la ficha procesal lo que el abogado informa sobre el trámite: próximo paso, resoluciones, estado de la prueba, lo que trata la demanda o la contestación. No la uses para lo que ya figura igual.',
      parameters: {
        type: 'object',
        properties: {
          cambios: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                campo: { type: 'string', enum: ['resumen', 'demanda', 'contestacion', 'proximo_paso', 'prueba', 'resolucion'] },
                modo: { type: 'string', enum: ['agregar', 'reemplazar'], description: 'Para campos de texto. "reemplazar" solo si lo nuevo deja sin efecto lo anterior (típico en proximo_paso).' },
                texto: { type: 'string', description: 'Texto para campos de texto y resoluciones.' },
                fecha: { type: 'string', description: 'dd/mm/aaaa, para resoluciones.' },
                medio: { type: 'string', description: 'Para prueba: medio (pericial contable, testimonial…).' },
                detalle: { type: 'string', description: 'Para prueba: detalle.' },
                estado: { type: 'string', enum: ['ofrecida', 'pendiente', 'producida', 'desistida'] },
                prueba_id: { type: 'string', description: 'Para actualizar una prueba que ya está en la ficha: su id.' },
              },
              required: ['campo'],
            },
          },
        },
        required: ['cambios'],
      },
    },
  },
] as const

// deno-lint-ignore no-explicit-any
type Any = any

export interface Ctx {
  db: SupabaseClient
  admin: SupabaseClient
  userId: string
  expedienteId: string
  contexto: Contexto
  /** Para leer PDF adjuntos que todavía no se leyeron. */
  lectura?: EntornoLectura
}

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/

function auditar(c: Ctx, accion: 'INSERT' | 'UPDATE', registroId: string, datos: Record<string, unknown>) {
  c.admin.from('audit_log').insert({
    tabla: 'expediente_lm', registro_id: registroId, accion, user_id: c.userId,
    datos_nuevos: { expediente_id: c.expedienteId, ...datos },
  }).then(({ error }) => { if (error) console.warn('[expediente-lm] audit_log:', error.message) })
}

export interface Resultado { paraModelo: unknown; accion?: Accion }

export async function ejecutar(c: Ctx, nombre: string, args: Any): Promise<Resultado> {
  try {
    switch (nombre) {
      case 'leer_actuacion': return await leerActuacion(c, args)
      case 'crear_tarea': return await crearTarea(c, args)
      case 'completar_tarea': return await completarTarea(c, args)
      case 'agendar_audiencia': return await agendarAudiencia(c, args)
      case 'anotar_ficha': return await anotarFicha(c, args)
      default: return { paraModelo: { error: `Herramienta desconocida: ${nombre}` } }
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error(`[expediente-lm] ${nombre}:`, msg)
    return { paraModelo: { error: msg } }
  }
}

async function leerActuacion(c: Ctx, args: Any): Promise<Resultado> {
  const ref = String(args?.ref ?? '').trim()
  const f = c.contexto.refs[ref]
  if (!f || f.tipo !== 'actuacion') return { paraModelo: { error: 'Esa referencia no es una actuación de este expediente.' } }
  if (c.contexto.fuera.has(ref)) return { paraModelo: { error: 'Esa actuación quedó fuera de las fuentes que eligió el usuario. No la uses; si hace falta, sugerí sumarla.' } }
  const { data } = await c.db.from('sae_movements')
    .select('id, expediente_id, fecha, titulo, cuerpo, tipo_movimiento, ai_summary, ai_extracted, tiene_documentos, docs_leidos_at, raw_payload')
    .eq('id', f.id).maybeSingle()
  if (!data) return { paraModelo: { error: 'No encontré la actuación.' } }
  const d = data as Any
  let nota: string | null = null
  if (d.tiene_documentos && !d.docs_leidos_at && c.lectura) {
    const r = await leerDocumentos(c.lectura, d)
    if (r.estado === 'error') nota = `No se pudieron bajar los PDF del SAE (${r.error}).`
    else if (r.estado === 'sin_texto') nota = 'Los adjuntos no tienen texto legible (posiblemente escaneados).'
    else if (r.estado === 'transcribiendo') nota = 'El audio o video de la audiencia se está transcribiendo ahora (tarda 1 a 3 minutos). Decile al usuario que vuelva a preguntar en un rato.'
  }
  const documentos = d.tiene_documentos ? await textosGuardados(c.db, d.id) : []
  const cuerpo = String(d.cuerpo ?? '').trim()
  return {
    paraModelo: {
      fecha: fechaAr(d.fecha), titulo: d.titulo,
      texto: cuerpo ? cuerpo.slice(0, 15000) : '(sin texto en el cuerpo de la actuación)',
      documentos_adjuntos: documentos,
      nota,
      datos_extraidos: d.ai_extracted ?? null,
    },
  }
}

async function crearTarea(c: Ctx, args: Any): Promise<Resultado> {
  const titulo = String(args?.titulo ?? '').trim().slice(0, 300)
  if (!titulo) return { paraModelo: { error: 'Falta el título.' } }
  const fecha = typeof args?.fecha_vencimiento === 'string' && RE_FECHA.test(args.fecha_vencimiento) ? args.fecha_vencimiento : null
  const prioridad = ['BAJA', 'MEDIA', 'ALTA', 'URGENTE'].includes(args?.prioridad) ? args.prioridad : 'MEDIA'
  const asignado = (args?.asignado_ref && c.contexto.miembros[args.asignado_ref]) || c.userId
  const { data, error } = await c.db.from('tareas').insert({
    titulo, descripcion: args?.descripcion ? String(args.descripcion).slice(0, 2000) : null,
    fecha_vencimiento: fecha, prioridad, estado: 'PENDIENTE',
    expediente_id: c.expedienteId, asignado_a: asignado, created_by: c.userId,
  }).select('id').single()
  if (error || !data) return { paraModelo: { error: error?.message ?? 'No se pudo crear la tarea.' }, accion: { tipo: 'crear_tarea', estado: 'error', resumen: titulo, error: error?.message } }
  const id = (data as Any).id as string
  auditar(c, 'INSERT', id, { herramienta: 'crear_tarea', titulo, fecha_vencimiento: fecha })
  const resumen = `Tarea: ${titulo}${fecha ? ` · vence ${fechaAr(fecha)}` : ''}${asignado !== c.userId ? ' · asignada a otro miembro' : ''}`
  return { paraModelo: { ok: true, tarea_id: id }, accion: { tipo: 'crear_tarea', estado: 'hecha', resumen, registro_id: id } }
}

async function completarTarea(c: Ctx, args: Any): Promise<Resultado> {
  const f = c.contexto.refs[String(args?.ref ?? '').trim()]
  if (!f || f.tipo !== 'tarea') return { paraModelo: { error: 'Esa referencia no es una tarea de este expediente.' } }
  const { data: previa } = await c.db.from('tareas').select('titulo, estado').eq('id', f.id).maybeSingle()
  if (!previa) return { paraModelo: { error: 'No encontré la tarea.' } }
  const p = previa as Any
  if (p.estado === 'COMPLETADA') return { paraModelo: { ok: true, nota: 'Ya estaba completada.' } }
  const { error } = await c.db.from('tareas').update({
    estado: 'COMPLETADA', completada_at: new Date().toISOString(), completada_por: c.userId,
  }).eq('id', f.id)
  if (error) return { paraModelo: { error: error.message } }
  auditar(c, 'UPDATE', f.id, { herramienta: 'completar_tarea', estado_previo: p.estado })
  return {
    paraModelo: { ok: true },
    accion: { tipo: 'completar_tarea', estado: 'hecha', resumen: `Completada: ${p.titulo}`, registro_id: f.id, previo: { estado: p.estado } },
  }
}

async function agendarAudiencia(c: Ctx, args: Any): Promise<Resultado> {
  const fecha = String(args?.fecha ?? '')
  if (!RE_FECHA.test(fecha)) return { paraModelo: { error: 'La fecha tiene que ser AAAA-MM-DD.' } }
  const hora = typeof args?.hora === 'string' && /^\d{1,2}:\d{2}$/.test(args.hora) ? args.hora : null
  const notas = String(args?.notas ?? '').trim().slice(0, 2000)
  const { data, error } = await c.db.from('audiencias').insert({
    expediente_id: c.expedienteId, fecha, hora, notas, estado: 'PENDIENTE', fuente: 'manual', created_by: c.userId,
  }).select('id').single()
  if (error || !data) return { paraModelo: { error: error?.message ?? 'No se pudo agendar.' }, accion: { tipo: 'agendar_audiencia', estado: 'error', resumen: notas, error: error?.message } }
  const id = (data as Any).id as string
  auditar(c, 'INSERT', id, { herramienta: 'agendar_audiencia', fecha, hora })
  return {
    paraModelo: { ok: true, audiencia_id: id },
    accion: { tipo: 'agendar_audiencia', estado: 'hecha', resumen: `Audiencia ${fechaAr(fecha)}${hora ? ` ${hora}` : ''}: ${notas}`, registro_id: id },
  }
}

async function anotarFicha(c: Ctx, args: Any): Promise<Resultado> {
  const cambios = validarCambios(args?.cambios)
  if (!cambios.length) return { paraModelo: { error: 'No hay cambios válidos para la ficha.' } }
  // Se relee la ficha: puede haber cambiado desde que se armó el contexto.
  const { data: actual } = await c.db.from('expediente_fichas').select('*').eq('expediente_id', c.expedienteId).maybeSingle()
  const previa: FichaDatos = datosDeFicha(actual as Record<string, unknown> | null)
  const nueva = aplicarCambiosFicha(previa, cambios)
  const { error } = await c.db.from('expediente_fichas').upsert({
    expediente_id: c.expedienteId, ...nueva, updated_by: c.userId,
    ...(actual ? {} : { revisada: true }),
  })
  if (error) return { paraModelo: { error: error.message }, accion: { tipo: 'anotar_ficha', estado: 'error', resumen: describirCambios(cambios), error: error.message } }
  auditar(c, 'UPDATE', c.expedienteId, { herramienta: 'anotar_ficha', cambios })
  return {
    paraModelo: { ok: true },
    accion: { tipo: 'anotar_ficha', estado: 'hecha', resumen: `Ficha · ${describirCambios(cambios)}`, registro_id: c.expedienteId, previo: previa },
  }
}

/** Revierte una acción hecha. Devuelve un error legible si no se puede. */
export async function deshacer(db: SupabaseClient, userId: string, expedienteId: string, a: Accion): Promise<string | null> {
  if (a.estado !== 'hecha' || !a.registro_id) return 'Esa acción no se puede deshacer.'
  if (a.tipo === 'crear_tarea') {
    const { error } = await db.from('tareas').update({ estado: 'CANCELADA' }).eq('id', a.registro_id).eq('expediente_id', expedienteId)
    return error?.message ?? null
  }
  if (a.tipo === 'completar_tarea') {
    const estado = (a.previo as Any)?.estado ?? 'PENDIENTE'
    const { error } = await db.from('tareas').update({ estado, completada_at: null, completada_por: null }).eq('id', a.registro_id).eq('expediente_id', expedienteId)
    return error?.message ?? null
  }
  if (a.tipo === 'agendar_audiencia') {
    const { error } = await db.from('audiencias').update({ estado: 'CANCELADA' }).eq('id', a.registro_id).eq('expediente_id', expedienteId)
    return error?.message ?? null
  }
  if (a.tipo === 'anotar_ficha') {
    if (!a.previo) return 'No hay versión anterior guardada.'
    const { error } = await db.from('expediente_fichas').upsert({ expediente_id: expedienteId, ...(a.previo as FichaDatos), updated_by: userId })
    return error?.message ?? null
  }
  return 'Acción desconocida.'
}
