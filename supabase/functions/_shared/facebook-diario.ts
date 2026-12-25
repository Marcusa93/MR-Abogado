// Facebook diario: arma, manda a aprobar y publica la publicación propia de cada día (reglas en facebook-core.ts).
//
//   reels-fabrica { action: 'facebook_semana' }  cron del sábado, de a una por corrida: escribe, audita (el mismo auditor
//        legal de las piezas) y pide la placa; en la corrida siguiente se la manda a Marco con la imagen. Al final,
//        «Aprobar las N». { muestra: 'AAAA-MM-DD' } escribe y audita sin guardar nada; { placa: { id, eyebrow, titulo,
//        cuerpo } } rehace la imagen de una pieza.
//   telegram-contenido-webhook                   botones fb_ok, fb_otra, fb_no y fb_sem.
//   instagram-programados                        publica lo aprobado cuya hora llegó, por el circuito de contenido_redes.
//
// Tablas: contenidos (categoria 'facebook') y facebook_posts (tipo, área, fuente, material y mensaje de Telegram).

import { MODELO, RAZONAMIENTO_BAJO } from './modelos-ia.ts'
import { fetchOpenRouter } from './openrouter.ts'
import { ahoraEnArgentina, extracto, sumarDias } from './instagram.ts'
import { avisar, textoHecho } from './avisos.ts'
import { auditarPaso, type EstadoAuditoria, normasPara, type ResultadoAuditoria } from './auditoria-contenidos.ts'
import { resumenAuditoria, type TextosAuditables } from './auditoria-core.ts'
import { NOMBRE_SERVICIO, servicioDe, type Servicio } from './servicios-core.ts'
import { preguntasDeLaGente } from './preguntas-gente.ts'
import { diaCorto } from './propuestas-core.ts'
import { PLANTILLA_PLACA } from './historias-core.ts'
import { urlSiExiste } from './portadas.ts'
import { publicarUnoEnRed, type ResultadoRed } from './redes-contenidos.ts'
import {
  botonesFacebook, diasFacebook, FACEBOOK_SYSTEM, HORA_FACEBOOK, leerFacebook, mensajeFacebook, planDelDia, type PostFb,
  problemasFacebook, rutaPlacaFb, TIPO_FB, type TipoFb,
} from './facebook-core.ts'

// deno-lint-ignore no-explicit-any
type Admin = any
const USO = 'facebook-diario'
const BUCKET = 'contenidos-media'
const FABRICA = 'https://vps.marcorossi.com.ar/contenidos'
/** Una fuente no vuelve hasta que pasan estos días. */
const DIAS_FUENTE = 60
/** Rondas con el auditor por corrida (una function tiene 150 segundos). */
const RONDAS = 2

async function escribir(pedido: string, tipo: TipoFb): Promise<PostFb | null> {
  let extra = ''
  for (let i = 0; i < 2; i++) {
    const r = await fetchOpenRouter(USO, 'https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${Deno.env.get('OPENROUTER_API_KEY') ?? ''}`, 'X-Title': 'MR Abogado Facebook' },
      body: JSON.stringify({
        model: MODELO.equilibrado, max_tokens: 2000, reasoning: RAZONAMIENTO_BAJO, response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: FACEBOOK_SYSTEM }, { role: 'user', content: pedido + extra }],
      }),
      signal: AbortSignal.timeout(45_000),
    }).catch(() => null)
    if (!r?.ok) { console.error(`[${USO}] IA`, r?.status); continue }
    const d = await r.json().catch(() => null) as { choices?: { message?: { content?: string } }[] } | null
    const post = leerFacebook(d?.choices?.[0]?.message?.content)
    const mal = post ? problemasFacebook(post, tipo) : ['la respuesta no fue el JSON pedido']
    if (post && !mal.length) return post
    extra = `\n\nTu versión anterior no sirve: ${mal.join('; ')}. Escribila de nuevo.`
  }
  return null
}

/** Una nota, un artículo o una pieza ya publicada del área que no se usó hace poco; si no hay, una duda de la gente. */
async function materialPara(admin: Admin, area: Servicio, fecha: string): Promise<{ fuente: string; texto: string }> {
  const desde = new Date(Date.now() - DIAS_FUENTE * 86_400_000).toISOString()
  const [usadas, notas, arts, piezas] = await Promise.all([
    admin.from('facebook_posts').select('fuente').gte('created_at', desde).limit(200),
    admin.from('web_notas').select('id, titulo, bajada, cuerpo').eq('estado', 'publicada').order('publicada_at', { ascending: false }).limit(40),
    admin.from('editorial_articulos').select('id, titulo, bajada, cuerpo').in('estado', ['aprobado', 'publicado']).order('updated_at', { ascending: false }).limit(40),
    admin.from('contenidos').select('id, titulo, cuerpo').eq('categoria', 'instagram').eq('estado', 'publicado').is('deleted_at', null)
      .neq('instagram_formato', 'historia').lte('publicado_at', new Date(Date.now() - 10 * 86_400_000).toISOString())
      .order('publicado_at', { ascending: false }).limit(40),
  ])
  const vistas = new Set(((usadas.data ?? []) as { fuente: string }[]).map((x) => x.fuente))
  type F = { id: string; titulo: string; bajada?: string | null; cuerpo: string | null }
  const lista = ([['nota', notas.data], ['articulo', arts.data], ['contenido', piezas.data]] as [string, F[] | null][])
    .flatMap(([k, filas]) => (filas ?? []).filter((f) => f.cuerpo && !f.cuerpo.trim().startsWith('{'))
      .map((f) => ({ fuente: `${k}:${f.id}`, titulo: f.titulo, texto: `«${f.titulo}». ${f.bajada ?? ''}\n\n${extracto(f.cuerpo, 3000)}` })))
  const m = lista.find((x) => !vistas.has(x.fuente) && servicioDe({ titulo: x.titulo, material: x.texto }) === area)
  if (m) return { fuente: m.fuente, texto: m.texto }
  const busquedas = (await preguntasDeLaGente(fecha)).find((x) => x.area === area)?.busquedas ?? []
  const b = busquedas.find((x) => !vistas.has(`busqueda:${x}`))
  if (b) return { fuente: `busqueda:${b}`, texto: `La gente busca en Google: «${b}». Es la duda, no un dato: no des por cierto lo que supone.` }
  return { fuente: `area:${area}:${fecha}`, texto: `Tema libre del área ${NOMBRE_SERVICIO[area]}. Orientación general, sin datos específicos.` }
}

async function recientes(admin: Admin): Promise<string[]> {
  const { data } = await admin.from('contenidos').select('titulo, cuerpo').eq('categoria', 'facebook').is('deleted_at', null)
    .in('estado', ['en_revision', 'aprobado', 'publicado']).order('created_at', { ascending: false }).limit(14)
  return ((data ?? []) as { titulo: string; cuerpo: string | null }[]).map((c) => `${c.titulo}: ${extracto((c.cuerpo ?? '').split('\n')[0], 100)}`)
}

const textosDe = (p: PostFb): TextosAuditables => ({
  formato: 'publicación de Facebook', titulo: p.placa.titulo,
  textos: [{ donde: 'imagen', texto: `${p.placa.titulo}. ${p.placa.cuerpo.replace(/[[\]]/g, '')}` }, { donde: 'texto', texto: p.cuerpo }],
})

interface Hecho { post: PostFb; aprobada: boolean; resumen: string; fuente: string; material: string; tipo: TipoFb; area: Servicio }

async function redactar(admin: Admin, fecha: string, dado?: { fuente: string; texto: string }): Promise<Hecho> {
  const { tipo, area, compartir, nota } = planDelDia(fecha)
  const m = dado ?? await materialPara(admin, area, fecha)
  const apiKey = Deno.env.get('OPENROUTER_API_KEY') ?? ''
  const normas = await normasPara(admin, m.texto.slice(0, 1500), apiKey).catch(() => ({ texto: '', normas: [] }))
  const material = [m.texto, normas.texto ? `NORMATIVA QUE PUEDE SERVIR (usala solo si es pertinente):\n${normas.texto.slice(0, 6000)}` : ''].filter(Boolean).join('\n\n')
  const pedido = mensajeFacebook({ tipo, area: NOMBRE_SERVICIO[area], compartir, nota, material, recientes: await recientes(admin) })
  const post = await escribir(pedido, tipo)
  if (!post) throw new Error('La IA no devolvió un texto que sirva.')
  let estado: EstadoAuditoria<PostFb> = { pieza: post, rondas: [], normas }
  let fin: ResultadoAuditoria<PostFb> | null = null
  for (let i = 0; i < RONDAS && !fin; i++) {
    const r = await auditarPaso(admin, apiKey, estado, {
      material: m.texto, textos: textosDe,
      // En la última ronda no se reescribe: quedaría una versión sin auditar.
      reescribir: (correccion) => i + 1 < RONDAS ? escribir(`${pedido}\n\n${correccion}`, tipo) : Promise.resolve(null),
    })
    if (r.fin) fin = r.resultado
    else estado = r.estado
  }
  // Sin auditoría no se da por buena.
  return {
    post: fin?.pieza ?? estado.pieza, aprobada: fin?.auditoria?.veredicto === 'aprobada',
    resumen: resumenAuditoria(fin?.auditoria ?? null, fin?.rondas.length ?? 0), fuente: m.fuente, material: m.texto, tipo, area,
  }
}

async function pedirPlaca(admin: Admin, id: string, p: Pick<PostFb, 'placa'>): Promise<void> {
  const { data } = await admin.storage.from(BUCKET).createSignedUploadUrl(rutaPlacaFb(id), { upsert: true })
  if (!data?.signedUrl) throw new Error('no se pudo preparar la subida de la placa')
  const r = await fetch(`${(Deno.env.get('FABRICA_CONTENIDOS_URL') || FABRICA).replace(/\/$/, '')}/piezas`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('FABRICA_REELS_TOKEN') ?? ''}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      piezas: [{ id, tipo: 'imagenes', plantilla: PLANTILLA_PLACA, comunes: { eyebrow: p.placa.eyebrow },
        placas: [{ tipo: 'publicacion', titulo: p.placa.titulo, cuerpo: p.placa.cuerpo, cierre: 'Abogados en Tucumán', subir_a: data.signedUrl }] }],
    }),
    signal: AbortSignal.timeout(20_000),
  })
  if (!r.ok) throw new Error(`la fábrica no tomó la placa: ${(await r.text()).slice(0, 160)}`)
}

async function duenio(admin: Admin): Promise<string> {
  const fijo = Deno.env.get('TELEGRAM_TARGET_PROFILE_ID')
  if (fijo) return fijo
  const { data } = await admin.from('profiles').select('id').eq('rol', 'DIRECTOR').eq('activo', true).order('created_at').limit(1).maybeSingle()
  if (!data?.id) throw new Error('No encontré el perfil del director.')
  return data.id
}

async function guardar(admin: Admin, h: Hecho, fecha: string): Promise<string> {
  const { data, error } = await admin.from('contenidos').insert({
    titulo: h.post.titulo, categoria: 'facebook', cuerpo: h.post.cuerpo, publicar_el: fecha, publicar_hora: HORA_FACEBOOK,
    // Lo que el auditor no aprueba queda archivado: la fuente cuenta como usada y mañana se prueba con otra.
    estado: h.aprobada ? 'en_revision' : 'archivado',
    notas_internas: `Facebook diario · ${TIPO_FB[h.tipo].nombre}\n${h.resumen}`.slice(0, 5000), created_by: await duenio(admin),
  }).select('id').single()
  if (error || !data) throw new Error(`No se pudo guardar: ${error?.message ?? 'sin detalle'}`)
  const { error: e2 } = await admin.from('facebook_posts').insert({
    contenido_id: data.id, tipo: h.tipo, area: h.area, fuente: h.fuente, material: h.material.slice(0, 12000),
  })
  if (e2) throw new Error(`No se pudo guardar: ${e2.message}`)
  if (h.aprobada) await pedirPlaca(admin, data.id, h.post).catch((e) => console.error(`[${USO}] placa:`, e instanceof Error ? e.message : e))
  return data.id
}

interface Pendiente { contenido_id: string; created_at: string; tipo: TipoFb; contenidos: { titulo: string; cuerpo: string; publicar_el: string; notas_internas: string | null } }

/** Manda a Telegram los borradores que ya tienen placa (o que la esperan hace más de 15 minutos). */
async function mandarListos(admin: Admin): Promise<number> {
  const { data } = await admin.from('facebook_posts').select('contenido_id, created_at, tipo, contenidos!inner(titulo, cuerpo, publicar_el, notas_internas)')
    .is('telegram_message_id', null).eq('contenidos.estado', 'en_revision').order('created_at').limit(10)
  let n = 0
  for (const p of (data ?? []) as Pendiente[]) {
    const url = await urlSiExiste(admin, Deno.env.get('SUPABASE_URL') ?? '', rutaPlacaFb(p.contenido_id))
    if (!url && Date.now() - Date.parse(p.created_at) < 15 * 60_000) continue
    if (url) await admin.from('contenidos').update({ imagen_url: url }).eq('id', p.contenido_id)
    const { data: firma } = url ? await admin.storage.from(BUCKET).createSignedUrl(rutaPlacaFb(p.contenido_id), 3600) : { data: null }
    const obs = /^- Moderado: (.+)$/m.exec(p.contenidos.notas_internas ?? '')?.[1] ?? ''
    const mid = await avisar({
      tipo: 'propuesta', formato: 'Facebook', id: p.contenido_id, titulo: p.contenidos.titulo,
      estado: `Sale el ${diaCorto(p.contenidos.publicar_el, HORA_FACEBOOK)} si la aprobás`, lineas: [p.contenidos.cuerpo, ...(obs ? [p.contenidos.cuerpo.length + obs.length < 780 ? `Para mirar: ${obs}` : 'El control legal dejó una observación en las notas de la pieza.'] : [])],
    }, { admin, sinCosto: true, botones: botonesFacebook(p.contenido_id), medio: firma?.signedUrl ? { fotos: [firma.signedUrl] } : undefined })
    await admin.from('facebook_posts').update({ telegram_message_id: mid ?? 0 }).eq('contenido_id', p.contenido_id)
    n++
  }
  return n
}

export async function facebookSemana(admin: Admin, o: { muestra?: string; placa?: PostFb['placa'] & { id: string } } = {}): Promise<Record<string, unknown>> {
  if (o.placa) {
    await pedirPlaca(admin, o.placa.id, { placa: o.placa })
    return { ok: true, placa: o.placa.id }
  }
  if (o.muestra) return { muestra: o.muestra, ...await redactar(admin, o.muestra) }
  const { fecha: hoy } = ahoraEnArgentina(new Date())
  await admin.from('contenidos').update({ estado: 'archivado' }).eq('categoria', 'facebook').eq('estado', 'en_revision').lt('publicar_el', hoy)
  const mandados = await mandarListos(admin)
  const dias = diasFacebook(hoy)
  const { data } = await admin.from('contenidos').select('publicar_el, estado').eq('categoria', 'facebook').is('deleted_at', null)
    .in('publicar_el', dias).in('estado', ['en_revision', 'aprobado', 'publicado'])
  const filas = (data ?? []) as { publicar_el: string; estado: string }[]
  const falta = dias.find((d) => !filas.some((f) => f.publicar_el.slice(0, 10) === d))
  if (falta) {
    const h = await redactar(admin, falta)
    const id = await guardar(admin, h, falta)
    return { ok: true, mandados, fecha: falta, contenido_id: id, aprobada: h.aprobada }
  }
  const { count } = await admin.from('facebook_posts').select('contenido_id, contenidos!inner(estado)', { count: 'exact', head: true })
    .is('telegram_message_id', null).eq('contenidos.estado', 'en_revision')
  const esperan = filas.filter((f) => f.estado === 'en_revision').length
  if (mandados && !count && esperan > 1) {
    await avisar({
      tipo: 'propuesta', formato: 'Facebook', estado: `Esperan tu OK: ${esperan} publicaciones, una por día a las ${HORA_FACEBOOK}`,
      lineas: ['Si te sirven así, aprobalas todas juntas. Cada una se puede cambiar o descartar con sus botones.'],
    }, { admin, sinCosto: true, esperaOk: true, botones: [[{ text: `Aprobar las ${esperan}`, callback_data: `fb_sem:${dias[0]}` }]] })
  }
  return { ok: true, mandados, completo: true, esperan }
}

/** Lo aprobado cuya hora llegó sale por el mismo circuito que las demás redes (seguimiento, avisos y métricas). */
export async function publicarFacebookDiario(admin: Admin, supabaseUrl: string): Promise<ResultadoRed[]> {
  const { fecha, hora } = ahoraEnArgentina(new Date())
  const { data, error } = await admin.from('contenidos').select('id, titulo, publicar_hora').eq('categoria', 'facebook').eq('estado', 'aprobado')
    .is('deleted_at', null).eq('publicar_el', fecha).limit(3)
  if (error) throw error
  const out: ResultadoRed[] = []
  for (const c of (data ?? []) as { id: string; publicar_hora: string | null }[]) {
    if ((c.publicar_hora ?? HORA_FACEBOOK).slice(0, 5) > hora) continue
    const { data: ya } = await admin.from('contenido_redes').select('id').eq('contenido_id', c.id).eq('red', 'facebook').maybeSingle()
    if (ya) continue
    const r = await publicarUnoEnRed(admin, supabaseUrl, c.id, 'facebook')
    if (r.estado === 'publicado' || r.estado === 'procesando') {
      await admin.from('contenidos').update({ estado: 'publicado', publicado_at: new Date().toISOString(), publicado_url: r.url ?? null }).eq('id', c.id)
    }
    out.push(r)
  }
  return out
}

/** Botones de Telegram. Devuelve true si el botón era de Facebook. */
export async function callbackFacebook(
  admin: Admin, accion: string, id: string,
  bot: { responder: (t?: string) => Promise<void>; sinBotones: () => Promise<void>; decir: (t: string) => Promise<void> },
): Promise<boolean> {
  if (!/^fb_(ok|otra|no|sem)$/.test(accion)) return false
  const { fecha: hoy, hora } = ahoraEnArgentina(new Date())
  const vencida = (d: string) => d < hoy || (d === hoy && hora >= '22:00')
  if (accion === 'fb_sem') {
    const { data } = await admin.from('contenidos').update({ estado: 'aprobado' }).eq('categoria', 'facebook').eq('estado', 'en_revision')
      .gte('publicar_el', hoy).gte('publicar_el', id).lte('publicar_el', sumarDias(id, 8)).select('id')
    const n = (data ?? []).length
    await bot.responder(n ? 'Aprobadas' : 'No quedaba ninguna esperando')
    await bot.sinBotones()
    if (n) await bot.decir(textoHecho(null, `Aprobadas ${n} publicaciones de Facebook. Salen una por día a las ${HORA_FACEBOOK}`))
    return true
  }
  const { data: c } = await admin.from('contenidos').select('id, titulo, estado, publicar_el, facebook_posts(fuente, material)')
    .eq('id', id).eq('categoria', 'facebook').maybeSingle()
  if (!c || c.estado !== 'en_revision') { await bot.responder('Esa publicación ya no espera respuesta'); await bot.sinBotones(); return true }
  const dia = c.publicar_el.slice(0, 10)
  if (accion !== 'fb_no' && vencida(dia)) { await bot.responder('Su día ya pasó'); await bot.sinBotones(); return true }
  if (accion === 'fb_ok') {
    await admin.from('contenidos').update({ estado: 'aprobado' }).eq('id', id).eq('estado', 'en_revision')
    await bot.responder('Aprobada'); await bot.sinBotones()
    await bot.decir(textoHecho(id, `Aprobada «${c.titulo}»: sale en Facebook el ${diaCorto(dia, HORA_FACEBOOK)}`))
    return true
  }
  const { data: tomada } = await admin.from('contenidos').update({ estado: 'archivado' }).eq('id', id).eq('estado', 'en_revision').select('id')
  await bot.sinBotones()
  if (!tomada?.length) { await bot.responder(); return true }
  if (accion === 'fb_no') { await bot.responder('Descartada'); await bot.decir(textoHecho(id, `Descartada «${c.titulo}»`)); return true }
  await bot.responder('Escribo otra')
  await bot.decir(textoHecho(id, 'Escribo otra versión para ese día. Te llega en unos minutos'))
  const fb = Array.isArray(c.facebook_posts) ? c.facebook_posts[0] : c.facebook_posts
  const tarea = (async () => {
    let h = await redactar(admin, dia, fb ? { fuente: fb.fuente, texto: `${fb.material}\n\n(La versión «${c.titulo}» no gustó: buscá otro enfoque y otro arranque.)` } : undefined)
    if (!h.aprobada) { await guardar(admin, h, dia); h = await redactar(admin, dia) }
    await guardar(admin, h, dia)
    if (!h.aprobada) { await bot.decir('No me salió una versión que pase el control legal. Ese día queda libre.'); return }
    for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 10_000)); if (await mandarListos(admin)) return }
  })().catch(async (e) => { console.error(`[${USO}]`, e); await bot.decir('No pude escribir otra versión. Probá de nuevo más tarde.') })
  // deno-lint-ignore no-explicit-any
  const er = (globalThis as any).EdgeRuntime
  if (er?.waitUntil) er.waitUntil(tarea); else await tarea
  return true
}
