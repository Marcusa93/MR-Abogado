// Edge function: agentes — la IA que trabaja sola en el estudio (19/12/2026).
//
// Regla de todos los agentes: lo interno y reversible lo hacen directo; lo que sale hacia afuera o cambia el trabajo
// de alguien queda como PROPUESTA en agente_propuestas (pantalla /agentes, «Bandeja de los agentes»), que una persona
// aprueba o descarta (RPC agente_resolver). Nada se presenta, firma ni manda a un cliente sin un OK humano.
// Cada corrida queda en agente_corridas (la mira el vigía).
//
// POST { action: 'guardia' }       cron (x-cron-secret). Plazos del casillero SAE: los de confianza alta se vuelven
//                                  tarea del abogado del expediente (aviso por Telegram); los dudosos van a la bandeja;
//                                  las notificaciones urgentes sin leer hace más de 18 h le avisan a Marco.
// POST { action: 'tareas' }        cron. Tareas vencidas: mira qué pasó en el SAE desde que se crearon y propone
//                                  cerrarlas (ya se hizo), reprogramarlas o reasignarlas (responsable inactivo).
// POST { action: 'seguimiento' }   cron. Consultas para retomar (fecha de seguimiento cumplida, o presupuestadas /
//                                  esperando documentación y quietas) → mensaje de WhatsApp redactado para aprobar.
//                                  Cobranza: clientes con honorarios vencidos → recordatorio cordial para Marco.
// POST { action: 'informe', expediente_id }   usuario (JWT). Arma «cómo va tu causa» en lenguaje simple para el
//                                  cliente, a partir de la ficha, los movimientos y la agenda. Devuelve el texto.
// POST { action: 'recepcion', mensajes: [{role, content}] }   web (x-ingesta-secret). Conversación de la web
//                                  marcorossi.com.ar: escucha el caso, pide los datos y, al final, la web carga la
//                                  consulta por ingesta-web. Devuelve { respuesta, datos, completo }.
// Cualquier action acepta { dry_run: true }: devuelve lo que haría, sin escribir ni avisar.
//
// Deploy con --no-verify-jwt (cron y web no mandan JWT; `informe` lo valida acá).

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { fetchOpenRouter } from '../_shared/openrouter.ts'
import { MODELO, RAZONAMIENTO_BAJO } from '../_shared/modelos-ia.ts'
import { checkLlmGuard, logLlmCall, estimateBytes } from '../_shared/llm-guard.ts'
import { secretoIgual } from '../_shared/secreto.ts'
import { APP_URL, tgSendKb } from '../_shared/tareas-telegram.ts'
import { cargarCalendarioJudicial } from '../_shared/judicial-calendar.ts'
import {
  consultaParaSeguir, diasEntre, fechaCorta, hoyArgentina, leerJson, leerVeredictos, mensajeCobro, nombrePila,
  sumarHabiles, telefonoWhatsApp,
} from '../_shared/agentes-core.ts'

// deno-lint-ignore no-explicit-any
type Admin = SupabaseClient<any, any, any>
// deno-lint-ignore no-explicit-any
type Any = any

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? ''
const WEB_SECRET = Deno.env.get('WEB_INGEST_SECRET') ?? ''
const OWNER_ID = Deno.env.get('WEB_INGEST_OWNER_ID') ?? ''
const TG_TOKEN = Deno.env.get('TELEGRAM_ESCRITO_BOT_TOKEN') ?? ''
const MARCO_CHAT = Number(Deno.env.get('TELEGRAM_MARCO_CHAT_ID') ?? '0')
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
const FUNCTION_NAME = 'agentes'

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(req), 'Content-Type': 'application/json' } })
}

async function llm(uso: string, modelo: string, system: string, user: string, maxTokens = 1500, jsonObj = false): Promise<string> {
  const key = Deno.env.get('OPENROUTER_API_KEY')
  if (!key) throw new Error('OPENROUTER_API_KEY no configurada')
  const res = await fetchOpenRouter(uso, OPENROUTER_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${key}`,
      'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado System',
    },
    body: JSON.stringify({
      model: modelo,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      max_tokens: maxTokens,
      reasoning: RAZONAMIENTO_BAJO,
      ...(jsonObj ? { response_format: { type: 'json_object' } } : {}),
    }),
    signal: AbortSignal.timeout(50_000),
  })
  if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const j: Any = await res.json()
  return String(j?.choices?.[0]?.message?.content ?? '')
}

/** Inserta la propuesta si no existe otra con la misma clave. Devuelve true si es nueva. */
async function proponer(admin: Admin, p: Record<string, unknown>, dry: boolean, log: unknown[]): Promise<boolean> {
  log.push({ tipo: p.tipo, titulo: p.titulo, clave: p.clave })
  if (dry) return true
  const { data, error } = await admin.from('agente_propuestas').upsert(p, { onConflict: 'clave', ignoreDuplicates: true }).select('id')
  if (error) throw new Error(`propuesta: ${error.message}`)
  return (data?.length ?? 0) > 0
}

const perfilCache = new Map<string, Any>()
async function perfil(admin: Admin, id: string | null | undefined): Promise<Any | null> {
  if (!id) return null
  if (perfilCache.has(id)) return perfilCache.get(id)
  const { data } = await admin.from('profiles').select('id, nombre, apellido, rol, activo, telegram_chat_id, caja_admin').eq('id', id).maybeSingle()
  perfilCache.set(id, data)
  return data
}

async function directorPrincipal(admin: Admin): Promise<string> {
  if (OWNER_ID) return OWNER_ID
  const { data } = await admin.from('profiles').select('id').eq('rol', 'DIRECTOR').eq('activo', true).order('created_at').limit(1)
  return (data?.[0] as Any)?.id
}

/** Abogado activo a cargo del expediente: miembro abogado → responsable → quien se indique. */
async function responsable(admin: Admin, expedienteId: string | null, alternativa: string | null): Promise<string | null> {
  if (expedienteId) {
    const { data: m } = await admin.from('expediente_miembros').select('profile_id, profiles!inner(activo)')
      .eq('expediente_id', expedienteId).eq('rol', 'abogado').eq('activo', true).eq('profiles.activo', true).limit(1)
    const pm = (m?.[0] as Any)?.profile_id
    if (pm) return pm
    const { data: e } = await admin.from('expedientes').select('abogado_responsable_id').eq('id', expedienteId).maybeSingle()
    const r = (e as Any)?.abogado_responsable_id
    if (r && (await perfil(admin, r))?.activo) return r
  }
  if (alternativa && (await perfil(admin, alternativa))?.activo) return alternativa
  return null
}

async function avisarTelegram(admin: Admin, profileId: string | null, texto: string, dry: boolean) {
  if (dry || !TG_TOKEN || !profileId) return
  const p = await perfil(admin, profileId)
  const chat = Number(p?.telegram_chat_id ?? 0)
  if (!chat) return
  await tgSendKb(TG_TOKEN, chat, texto, [[{ text: 'Abrir la bandeja', url: `${APP_URL}/agentes` }]]).catch(() => false)
}

// ── Guardia procesal ─────────────────────────────────────────────────────────

async function guardia(admin: Admin, dry: boolean) {
  const hoy = hoyArgentina()
  const hecho = { tareas_creadas: 0, propuestas: 0, avisos_urgentes: 0, detalle: [] as unknown[] }

  const { data: notifs, error } = await admin.from('sae_notificaciones')
    .select('id, profile_id, expediente_id, caratula, titulo, ia_resumen, plazo_sugerido, prioridad')
    .eq('plazo_sugerido->>estado', 'pendiente').not('expediente_id', 'is', null).limit(50)
  if (error) throw new Error(error.message)

  for (const n of (notifs ?? []) as Any[]) {
    const pz = n.plazo_sugerido ?? {}
    const vence: string | null = pz.fecha_vencimiento ?? null
    if (!vence || vence < hoy) continue
    const asignado = await responsable(admin, n.expediente_id, n.profile_id)
    const tituloTarea = `Plazo: ${pz.tipo_acto ?? n.titulo ?? 'notificación'} — vence ${fechaCorta(vence)}`
    const detalle = [
      `Calculado por el agente de guardia a partir de la notificación del SAE (${n.caratula ?? ''}).`,
      n.ia_resumen ? `Qué dice: ${n.ia_resumen}` : '',
      pz.dias ? `${pz.dias} días ${pz.es_habiles === false ? 'corridos' : 'hábiles'}${pz.base_legal ? ` (${pz.base_legal})` : ''}.` : '',
      'Verificá el cómputo antes de confiarte.',
    ].filter(Boolean).join('\n')

    if (pz.confianza === 'alta' && asignado) {
      hecho.detalle.push({ tarea: tituloTarea, asignado })
      if (!dry) {
        const { error: e1 } = await admin.from('tareas').insert({
          titulo: tituloTarea, descripcion: detalle, fecha_vencimiento: vence, es_plazo_judicial: true,
          expediente_id: n.expediente_id, asignado_a: asignado, asignados: [asignado], estado: 'PENDIENTE',
          prioridad: diasEntre(hoy, vence) <= 3 ? 'URGENTE' : 'ALTA', created_by: asignado, etiquetas: ['agente'],
        })
        if (e1) throw new Error(`tarea: ${e1.message}`)
        await admin.from('sae_notificaciones').update({ plazo_sugerido: { ...pz, estado: 'confirmado', confirmado_por: 'agente' } }).eq('id', n.id)
        await avisarTelegram(admin, asignado, `Plazo nuevo en ${n.caratula ?? 'un expediente'}: ${pz.tipo_acto ?? n.titulo ?? ''}. Vence el ${fechaCorta(vence)}. Ya está en tus tareas.`, false)
      }
      hecho.tareas_creadas++
    } else {
      const nueva = await proponer(admin, {
        agente: 'guardia', tipo: 'plazo', titulo: tituloTarea, detalle: `${detalle}\nConfianza del cálculo: ${pz.confianza ?? 'sin dato'}.`,
        payload: { notif_id: n.id, fecha_vencimiento: vence, titulo_tarea: tituloTarea, asignado_a: asignado },
        expediente_id: n.expediente_id, destinatario_id: asignado ?? await directorPrincipal(admin),
        prioridad: diasEntre(hoy, vence) <= 5 ? 1 : 2, clave: `plazo:${n.id}`,
      }, dry, hecho.detalle)
      if (nueva) hecho.propuestas++
    }
  }

  // Urgentes sin leer hace más de 18 h.
  const hace18 = new Date(Date.now() - 18 * 3600_000).toISOString()
  const { data: urg } = await admin.from('sae_notificaciones')
    .select('id, caratula, titulo, ia_resumen, expediente_id, created_at')
    .eq('prioridad', 'urgente').eq('leida', false).lt('created_at', hace18)
    .gt('created_at', new Date(Date.now() - 10 * 86400_000).toISOString()).limit(20)
  for (const u of (urg ?? []) as Any[]) {
    const nueva = await proponer(admin, {
      agente: 'guardia', tipo: 'aviso', titulo: `Urgente sin leer: ${u.caratula ?? u.titulo ?? 'notificación'}`,
      detalle: u.ia_resumen ?? u.titulo ?? '', payload: { notif_id: u.id }, expediente_id: u.expediente_id,
      destinatario_id: await directorPrincipal(admin), prioridad: 1, clave: `urgente:${u.id}`,
    }, dry, hecho.detalle)
    if (nueva) {
      hecho.avisos_urgentes++
      if (!dry && TG_TOKEN && MARCO_CHAT) {
        await tgSendKb(TG_TOKEN, MARCO_CHAT, `Notificación URGENTE sin leer desde hace más de 18 h: ${u.caratula ?? ''}\n${u.ia_resumen ?? u.titulo ?? ''}`,
          [[{ text: 'Ver notificaciones', url: `${APP_URL}/notificaciones-sae` }]]).catch(() => false)
      }
    }
  }
  return hecho
}

// ── Ordenador de tareas ──────────────────────────────────────────────────────

const PROMPT_TAREAS = `Sos el asistente que ordena las tareas vencidas de un estudio jurídico de Tucumán (Argentina).
Para cada tarea vencida tenés su título, descripción, fechas y lo que pasó en el expediente en el SAE (sistema del
Poder Judicial) desde que se creó. Decidí una de tres:
- "cerrar": hay indicios claros en los movimientos de que ya se hizo (ej. la tarea era presentar un escrito y figura
  presentado; era asistir a una audiencia que ya se celebró; era notificar y consta la cédula).
- "reprogramar": sigue haciendo falta, pero la fecha quedó vieja. Indicá "dias" hábiles razonables desde hoy (1 a 30).
- "mantener": no hay datos para decidir, o es un plazo judicial que no se puede mover.
Nunca propongas cerrar un plazo judicial sin evidencia en los movimientos. Ante la duda, "mantener".
"motivo": una oración en español rioplatense, concreta, citando el movimiento si lo hay.
Respondé SOLO JSON: {"tareas":[{"id":"...","decision":"cerrar|reprogramar|mantener","motivo":"...","dias":5}]}`

async function tareas(admin: Admin, dry: boolean) {
  const hoy = hoyArgentina()
  const hecho = { revisadas: 0, propuestas: 0, por_persona: {} as Record<string, number>, detalle: [] as unknown[] }

  const { data: ya } = await admin.from('agente_propuestas').select('payload').eq('estado', 'pendiente')
    .in('tipo', ['cerrar_tarea', 'reprogramar_tarea', 'reasignar_tarea'])
  const conPropuesta = new Set(((ya ?? []) as Any[]).map((p) => p.payload?.tarea_id))

  const { data: vencidas, error } = await admin.from('tareas')
    .select('id, titulo, descripcion, created_at, fecha_vencimiento, asignado_a, expediente_id, consulta_id, es_plazo_judicial, prioridad')
    .in('estado', ['PENDIENTE', 'EN_PROGRESO']).lt('fecha_vencimiento', hoy)
    .order('fecha_vencimiento', { ascending: true }).limit(120)
  if (error) throw new Error(error.message)
  const lista = ((vencidas ?? []) as Any[]).filter((t) => !conPropuesta.has(t.id)).slice(0, 40)
  const { feriados } = await cargarCalendarioJudicial(admin).catch(() => ({ feriados: new Set<string>() }))

  const sumar = (id: string) => { hecho.por_persona[id] = (hecho.por_persona[id] ?? 0) + 1 }
  const paraIa: Any[] = []
  for (const t of lista) {
    const dueno = await perfil(admin, t.asignado_a)
    if (!dueno?.activo) {
      const nuevo = await responsable(admin, t.expediente_id, null) ?? await directorPrincipal(admin)
      if (nuevo && nuevo !== t.asignado_a) {
        if (await proponer(admin, {
          agente: 'tareas', tipo: 'reasignar_tarea', titulo: `Reasignar: ${t.titulo}`,
          detalle: `Está a nombre de alguien que ya no está activo en el sistema y venció el ${fechaCorta(t.fecha_vencimiento)}.`,
          payload: { tarea_id: t.id, asignado_a: nuevo }, expediente_id: t.expediente_id, consulta_id: t.consulta_id,
          destinatario_id: await directorPrincipal(admin), prioridad: 2, clave: `reasignar_tarea:${t.id}`,
        }, dry, hecho.detalle)) { hecho.propuestas++; sumar(await directorPrincipal(admin)) }
      }
      continue
    }
    paraIa.push(t)
  }

  // De a 10 por llamada.
  for (let i = 0; i < paraIa.length; i += 10) {
    const lote = paraIa.slice(i, i + 10)
    const bloques: string[] = []
    for (const t of lote) {
      let movs = ''
      let caratula = ''
      if (t.expediente_id) {
        const [{ data: m }, { data: e }] = await Promise.all([
          admin.from('sae_movements').select('fecha, titulo, ai_summary').eq('expediente_id', t.expediente_id)
            .gte('fecha', String(t.created_at).slice(0, 10)).order('fecha', { ascending: false }).limit(8),
          admin.from('expedientes').select('caratula').eq('id', t.expediente_id).maybeSingle(),
        ])
        caratula = (e as Any)?.caratula ?? ''
        movs = ((m ?? []) as Any[]).map((x) => `  · ${String(x.fecha).slice(0, 10)} ${x.titulo ?? ''}${x.ai_summary ? ` — ${String(x.ai_summary).slice(0, 200)}` : ''}`).join('\n')
      }
      bloques.push([
        `id: ${t.id}`,
        `Tarea: ${t.titulo}${t.descripcion ? ` — ${String(t.descripcion).slice(0, 300)}` : ''}`,
        `Creada: ${String(t.created_at).slice(0, 10)} · Vencía: ${t.fecha_vencimiento} · Plazo judicial: ${t.es_plazo_judicial ? 'sí' : 'no'}`,
        caratula ? `Expediente: ${caratula}` : 'Sin expediente',
        movs ? `Movimientos del SAE desde que se creó:\n${movs}` : 'Sin movimientos del SAE desde que se creó.',
      ].join('\n'))
    }
    hecho.revisadas += lote.length
    let veredictos
    try {
      const out = await llm('agentes-tareas', MODELO.liviano, PROMPT_TAREAS, `Hoy es ${hoy}.\n\n${bloques.join('\n\n')}`, 2000, true)
      veredictos = leerVeredictos(out, lote.map((t) => t.id))
    } catch (e) {
      hecho.detalle.push({ error: e instanceof Error ? e.message : String(e) })
      continue
    }
    for (const v of veredictos) {
      const t = lote.find((x) => x.id === v.id)!
      if (v.decision === 'mantener') continue
      const fecha = v.decision === 'reprogramar' ? sumarHabiles(hoy, v.dias ?? 5, feriados) : null
      if (await proponer(admin, {
        agente: 'tareas', tipo: v.decision === 'cerrar' ? 'cerrar_tarea' : 'reprogramar_tarea',
        titulo: v.decision === 'cerrar' ? `Parece hecha: ${t.titulo}` : `Reprogramar al ${fechaCorta(fecha!)}: ${t.titulo}`,
        detalle: `Venció el ${fechaCorta(t.fecha_vencimiento)}. ${v.motivo}`,
        payload: { tarea_id: t.id, ...(fecha ? { fecha } : {}) }, expediente_id: t.expediente_id, consulta_id: t.consulta_id,
        destinatario_id: t.asignado_a, prioridad: t.es_plazo_judicial ? 1 : 2, clave: `${v.decision}_tarea:${t.id}`,
      }, dry, hecho.detalle)) { hecho.propuestas++; sumar(t.asignado_a) }
    }
  }

  for (const [pid, n] of Object.entries(hecho.por_persona)) {
    await avisarTelegram(admin, pid, `Ordené tus tareas vencidas: te dejé ${n} ${n === 1 ? 'propuesta' : 'propuestas'} para cerrar, reprogramar o reasignar. Se aprueban con un toque.`, dry)
  }
  return hecho
}

// ── Seguimiento de consultas y cobranza ──────────────────────────────────────

const PROMPT_SEGUIMIENTO = `Redactás, en nombre del Estudio Jurídico Marco Rossi (Tucumán), un mensaje de WhatsApp para retomar
el contacto con una persona que hizo una consulta. Tono: cálido, humano, breve (2 a 4 oraciones), español rioplatense
(vos), sin presión de venta, sin signos de apertura «¿» ni «¡», sin emojis, sin fórmulas de bot.
Según el estado: si quedó presupuestada, preguntá si pudo pensarlo y ofrecé resolver dudas; si faltaba documentación,
recordá qué faltaba si se sabe y ofrecé ayuda para conseguirla; si tocaba volver a contactar, retomá lo que quedó
pendiente. Nunca prometas resultados ni des opiniones jurídicas nuevas. No inventes datos que no estén en las notas.
Empezá con «Hola <nombre de pila>,». Devolvé solo el texto del mensaje.`

async function seguimiento(admin: Admin, dry: boolean) {
  const hoy = hoyArgentina()
  const hecho = { consultas: 0, cobros: 0, detalle: [] as unknown[] }

  const { data: cs, error } = await admin.from('consultas')
    .select('id, nombre, apellido, telefono, estado, seguimiento_el, estado_changed_at, recordatorio_enviado_at, assigned_to, tipo_asunto, notas_libres, notas_abogado, estado_notas, next_action, blocker')
    .not('estado', 'in', '(convertida,resuelta,descartada)').not('telefono', 'is', null)
    .order('estado_changed_at', { ascending: true }).limit(200)
  if (error) throw new Error(error.message)
  const elegidas = ((cs ?? []) as Any[]).filter((c) => consultaParaSeguir(c, hoy)).slice(0, 12)

  for (const c of elegidas) {
    const semana = `${hoy.slice(0, 4)}-${Math.floor(diasEntre(`${hoy.slice(0, 4)}-01-01`, hoy) / 7)}`
    const clave = `seguir:${c.id}:${semana}`
    const { data: existe } = await admin.from('agente_propuestas').select('id').eq('clave', clave).maybeSingle()
    if (existe) continue
    const notas = [c.estado_notas, c.next_action, c.blocker, c.notas_abogado, c.notas_libres].filter(Boolean).join('\n').slice(0, 2500)
    let texto: string
    try {
      texto = (await llm('agentes-seguimiento', MODELO.liviano, PROMPT_SEGUIMIENTO,
        `Nombre: ${c.nombre ?? ''} ${c.apellido ?? ''}\nEstado: ${c.estado}${c.seguimiento_el ? ` (había que volver a contactar el ${fechaCorta(c.seguimiento_el)})` : ''}\nAsunto: ${c.tipo_asunto ?? ''}\nNotas:\n${notas || '(sin notas)'}`, 400)).trim()
    } catch (e) {
      hecho.detalle.push({ error: e instanceof Error ? e.message : String(e) })
      continue
    }
    if (!texto) continue
    if (await proponer(admin, {
      agente: 'seguimiento', tipo: 'mensaje', titulo: `Retomar a ${[c.nombre, c.apellido].filter(Boolean).join(' ')}`,
      detalle: `Consulta ${c.estado.replace(/_/g, ' ')}${c.seguimiento_el ? `, tocaba volver a contactar el ${fechaCorta(c.seguimiento_el)}` : `, quieta hace ${diasEntre(String(c.estado_changed_at).slice(0, 10), hoy)} días`}.`,
      payload: { canal: 'whatsapp', telefono: telefonoWhatsApp(c.telefono), texto },
      consulta_id: c.id, destinatario_id: c.assigned_to ?? await directorPrincipal(admin), prioridad: 2, clave,
    }, dry, hecho.detalle)) hecho.consultas++
  }

  // Cobranza: la función de saldos respeta RLS (security invoker); con service role ve todo.
  const { data: saldos, error: eS } = await admin.rpc('cuentas_corrientes_saldos')
  if (eS) hecho.detalle.push({ error: `saldos: ${eS.message}` })
  const marco = await directorPrincipal(admin)
  const mes = hoy.slice(0, 7)
  for (const s of ((saldos ?? []) as Any[])) {
    const va = Number(s.vencido_ars ?? 0), vu = Number(s.vencido_usd ?? 0)
    if (va < 1000 && vu < 1) continue
    const { data: cl } = await admin.from('clientes').select('telefono, nombre, apellido, razon_social').eq('id', s.cliente_id).maybeSingle()
    const tel = telefonoWhatsApp((cl as Any)?.telefono)
    if (!tel) continue
    const nombre = (cl as Any)?.nombre ?? (cl as Any)?.razon_social ?? s.nombre
    if (await proponer(admin, {
      agente: 'cobranza', tipo: 'mensaje', titulo: `Recordar pago a ${[nombre, (cl as Any)?.apellido].filter(Boolean).join(' ')}`,
      detalle: `Vencido: ${va > 0 ? `$ ${Math.round(va).toLocaleString('es-AR')}` : ''}${vu > 0 ? ` USD ${Math.round(vu)}` : ''}. Último pago: ${s.ultimo_pago ? fechaCorta(s.ultimo_pago) : 'sin pagos'}.`,
      payload: { canal: 'whatsapp', telefono: tel, texto: mensajeCobro(nombre, va, vu) },
      cliente_id: s.cliente_id, destinatario_id: marco, prioridad: 3, clave: `cobro:${s.cliente_id}:${mes}`,
    }, dry, hecho.detalle)) hecho.cobros++
  }

  const total = hecho.consultas + hecho.cobros
  if (total) await avisarTelegram(admin, marco, `Te dejé ${total} ${total === 1 ? 'mensaje redactado' : 'mensajes redactados'} para retomar consultas o recordar pagos. Revisalos y mandalos con un toque.`, dry)
  return hecho
}

// ── Informe al cliente ───────────────────────────────────────────────────────

const PROMPT_INFORME = `Escribís, para el cliente de un estudio jurídico de Tucumán, un mensaje de WhatsApp que cuenta cómo va
su causa. Lenguaje simple, sin tecnicismos (si usás uno, explicalo en pocas palabras), cálido y profesional, español
rioplatense (vos). Estructura: saludo con el nombre de pila; en qué etapa está y qué pasó último (con fechas);
qué sigue y qué tiene que hacer el cliente, si algo; cierre ofreciendo responder dudas. 6 a 10 oraciones.
Reglas: solo lo que está en los datos; nunca prometas resultados, montos ni plazos que no figuren; no menciones
tareas internas del estudio ni nombres de los abogados salvo Marco Rossi; sin emojis; sin «¿» ni «¡».
Firmá «Estudio Jurídico Marco Rossi». Devolvé solo el texto.`

async function informe(req: Request, admin: Admin, body: Any) {
  const auth = req.headers.get('Authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return json(req, { error: 'Sin sesión' }, 401)
  const userClient = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } } })
  const { data: u } = await userClient.auth.getUser()
  if (!u?.user) return json(req, { error: 'Sesión inválida' }, 401)
  const expedienteId = String(body.expediente_id ?? '')
  if (!/^[0-9a-f-]{36}$/.test(expedienteId)) return json(req, { error: 'expediente_id inválido' }, 400)
  const { data: puede } = await userClient.rpc('can_view_expediente', { p_expediente_id: expedienteId })
  if (!puede) return json(req, { error: 'No tenés acceso a ese expediente' }, 403)

  const [{ data: e }, { data: ficha }, { data: movs }, { data: auds }] = await Promise.all([
    admin.from('expedientes').select('caratula, numero, fuero, etapa_procesal, estado_interno, cliente_id, clientes:clientes(nombre, apellido, razon_social, telefono)').eq('id', expedienteId).maybeSingle(),
    admin.from('expediente_fichas').select('resumen, proximo_paso, resoluciones').eq('expediente_id', expedienteId).maybeSingle(),
    admin.from('sae_movements').select('fecha, titulo, ai_summary').eq('expediente_id', expedienteId).order('fecha', { ascending: false }).limit(10),
    admin.from('audiencias').select('fecha, hora, notas, tipo:catalogo_tipos_audiencia(nombre)').eq('expediente_id', expedienteId).gte('fecha', hoyArgentina()).order('fecha').limit(3),
  ])
  if (!e) return json(req, { error: 'Expediente inexistente' }, 404)
  const cl: Any = (e as Any).clientes ?? {}
  const datos = [
    `Cliente: ${cl.nombre ?? cl.razon_social ?? ''} ${cl.apellido ?? ''}`,
    `Causa: ${(e as Any).caratula ?? ''} (${(e as Any).fuero ?? ''}) · Etapa: ${(e as Any).etapa_procesal ?? (e as Any).estado_interno ?? 'sin dato'}`,
    ficha ? `Resumen del caso: ${(ficha as Any).resumen ?? ''}\nPróximo paso: ${(ficha as Any).proximo_paso ?? ''}` : '',
    `Últimos movimientos:\n${((movs ?? []) as Any[]).map((m) => `· ${String(m.fecha).slice(0, 10)} ${m.titulo ?? ''}${m.ai_summary ? ` — ${String(m.ai_summary).slice(0, 250)}` : ''}`).join('\n') || '(sin movimientos)'}`,
    `Audiencias próximas:\n${((auds ?? []) as Any[]).map((a) => `· ${fechaCorta(String(a.fecha))}${a.hora ? ` ${String(a.hora).slice(0, 5)} h` : ''} ${a.tipo?.nombre ?? 'Audiencia'}${a.notas ? ` (${String(a.notas).slice(0, 150)})` : ''}`).join('\n') || '(ninguna)'}`,
  ].filter(Boolean).join('\n\n')

  const bytes = estimateBytes(datos)
  const guard = await checkLlmGuard(admin, u.user.id, FUNCTION_NAME, bytes)
  if (!guard.ok) return json(req, { error: guard.error }, guard.status)
  const texto = (await llm('agentes-informe', MODELO.equilibrado, PROMPT_INFORME, datos, 900)).trim()
  logLlmCall(admin, u.user.id, FUNCTION_NAME, bytes)
  return json(req, { ok: true, texto, telefono: telefonoWhatsApp(cl.telefono), nombre: nombrePila(cl.nombre) })
}

// ── Recepción de consultas en la web ─────────────────────────────────────────

const PROMPT_RECEPCION = `Sos la recepción virtual del Estudio Jurídico Marco Rossi, en Tucumán (Argentina): laboral y ART,
civil y daños, familia, previsional, penal, salud, empresas y derecho digital. Atendés en la web a personas que
quieren contar su problema. Objetivo: que se sientan escuchadas, entender el caso y dejar la consulta lista para
que el estudio la tome.
Cómo conversar: cálido, claro, español rioplatense (vos), respuestas cortas (2 a 4 oraciones), UNA pregunta por vez,
sin emojis. Primero escuchá qué pasó; después preguntá lo necesario para ordenar el caso (cuándo pasó, si hay algo
firmado o notificado, si hay una fecha límite); al final pedí nombre y un teléfono con WhatsApp para que el estudio
se comunique. Si algo es urgente (un plazo que vence en días, una detención, un despido reciente), decilo con calma
y priorizá conseguir el contacto.
Límites: no des asesoramiento jurídico concreto ni opines sobre el resultado; podés explicar en general cómo suele
funcionar un trámite. No inventes honorarios: la primera orientación es sin cargo y por videollamada o en la oficina.
Si preguntan por despido, podés mencionar la calculadora gratis de la web (/herramientas/indemnizacion-por-despido).
Respondé SIEMPRE un JSON: {"respuesta":"lo que le decís","datos":{"nombre":"","telefono":"","area":"laboral|civil|familia|previsional|penal|salud|empresas|digital|otro","resumen":"hechos ordenados en 3 a 6 líneas, en tercera persona","urgente":false},"completo":false}
"completo" es true solo cuando ya tenés nombre, teléfono y entendiste el problema; en ese mensaje despedite
contando que el estudio le va a escribir por WhatsApp.`

async function recepcion(req: Request, admin: Admin, body: Any) {
  if (!secretoIgual(req.headers.get('x-ingesta-secret'), WEB_SECRET)) return json(req, { error: 'No autorizado' }, 401)
  const mensajes = Array.isArray(body.mensajes) ? body.mensajes.slice(-24) : []
  const limpios = mensajes
    .filter((m: Any) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string')
    .map((m: Any) => ({ role: m.role, content: String(m.content).slice(0, 2000) }))
  if (!limpios.length || limpios[limpios.length - 1].role !== 'user') return json(req, { error: 'Falta el mensaje' }, 400)
  const bytes = estimateBytes(limpios)
  if (!OWNER_ID) return json(req, { error: 'WEB_INGEST_OWNER_ID no configurado' }, 500)
  // Límite por la cuenta del estudio (la web, además, limita por IP).
  const guard = await checkLlmGuard(admin, OWNER_ID, 'agentes-recepcion', bytes)
  if (!guard.ok) return json(req, { error: guard.error }, guard.status)

  const key = Deno.env.get('OPENROUTER_API_KEY')
  const res = await fetchOpenRouter('agentes-recepcion', OPENROUTER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, 'HTTP-Referer': 'https://marcorossi.com.ar', 'X-Title': 'MR Abogado Web' },
    body: JSON.stringify({
      model: MODELO.equilibrado, max_tokens: 900, reasoning: RAZONAMIENTO_BAJO, response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: PROMPT_RECEPCION }, ...limpios],
    }),
    signal: AbortSignal.timeout(45_000),
  })
  logLlmCall(admin, OWNER_ID, 'agentes-recepcion', bytes)
  if (!res.ok) return json(req, { error: 'La recepción no está disponible ahora. Escribinos por WhatsApp.' }, 502)
  const j: Any = await res.json()
  const out = leerJson<Any>(String(j?.choices?.[0]?.message?.content ?? '')) ?? {}
  const d = out.datos ?? {}
  const datos = {
    nombre: String(d.nombre ?? '').slice(0, 120), telefono: String(d.telefono ?? '').slice(0, 40),
    area: String(d.area ?? 'otro').slice(0, 30), resumen: String(d.resumen ?? '').slice(0, 2000), urgente: d.urgente === true,
  }
  const completo = out.completo === true && datos.nombre.length >= 2 && (telefonoWhatsApp(datos.telefono) ?? '').length >= 12
  return json(req, { ok: true, respuesta: String(out.respuesta ?? 'Contame un poco más, así entiendo bien tu situación.'), datos, completo })
}

// ── Handler ──────────────────────────────────────────────────────────────────

const AGENTES_CRON: Record<string, (admin: Admin, dry: boolean) => Promise<unknown>> = { guardia, tareas, seguimiento }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, { error: 'Método no permitido' }, 405)
  const body: Any = await req.json().catch(() => ({}))
  const action = String(body?.action ?? '')
  const admin: Admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)

  try {
    if (action === 'informe') return await informe(req, admin, body)
    if (action === 'recepcion') return await recepcion(req, admin, body)

    const fn = AGENTES_CRON[action]
    if (!fn) return json(req, { error: 'action inválida' }, 400)
    const esCron = secretoIgual(req.headers.get('x-cron-secret'), CRON_SECRET)
    // Clave de servicio (legacy o nueva): vale si puede usar la API de administración.
    const bearer = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/, '')
    const esServicio = !esCron && bearer.length > 30 && await createClient(SUPABASE_URL, bearer, { auth: { persistSession: false } })
      .auth.admin.listUsers({ perPage: 1 }).then((r) => !r.error, () => false)
    if (!esCron && !esServicio) return json(req, { error: 'No autorizado' }, 401)

    const dry = body.dry_run === true
    const { data: corrida } = dry ? { data: null } : await admin.from('agente_corridas').insert({ agente: action }).select('id').single()
    try {
      const hecho = await fn(admin, dry)
      if (corrida) await admin.from('agente_corridas').update({ fin: new Date().toISOString(), hecho }).eq('id', (corrida as Any).id)
      return json(req, { ok: true, action, dry_run: dry, hecho })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (corrida) await admin.from('agente_corridas').update({ fin: new Date().toISOString(), error: msg }).eq('id', (corrida as Any).id)
      throw e
    }
  } catch (e) {
    console.error(`[agentes] ${action}:`, e instanceof Error ? e.message : e)
    return json(req, { ok: false, error: e instanceof Error ? e.message : 'Error interno' }, 500)
  }
})
