// Notas para la web (marcorossi.com.ar/notas): redacción y corrección con IA, aprobación de Marco.
//
// Modos (body.modo):
//   generar   (cron, bot o app) redacta una nota sobre `tema` o, si no viene, el próximo tema
//             pendiente de TEMAS. La ancla en la normativa del estudio (búsqueda semántica) y se la
//             manda a Marco por Telegram con Publicar / Corregir / Descartar.
//   corregir  (bot o app) rehace la nota con las instrucciones de Marco y la vuelve a mandar.
//   enviar    (app) vuelve a mandar una nota a Telegram para aprobarla.
//
// Guías para descargar (marcorossi.com.ar/guias, _shared/guias-core.ts y guias.ts):
//   guia_generar   (app, bot o sistema) { tema, publico?, palabra_clave?, area?, estilo_visual?, sin_preguntas? }:
//                  primero la entrevista: la IA le hace a Marco de 3 a 5 preguntas (guia_entrevistas, por el bot y en
//                  la app). Con sin_preguntas la escribe directo.
//   guia_responder { entrevista_id, respuestas? }: con lo que contestó Marco (o sin nada) la IA la redacta con la
//                  normativa de la base y su criterio, y la fábrica de la VPS dibuja las páginas (estado 'armando').
//   guia_cancelar  { entrevista_id }.
//   guia_corregir  { guia_id, instrucciones }: la rehace y la vuelve a dibujar.
//   guia_enviar    { guia_id }: le vuelve a mandar la guía a Marco por el bot de contenidos.
//   guia_publicar  { guia_id } (Marco o el bot): queda en la web y se arma el carrusel que la anuncia.
//   guia_descartar { guia_id, motivo? }: el motivo queda en correcciones.
//   Aviso de la fábrica (header x-fabrica-secreto): arma el PDF y se la manda a Marco (estado 'en_aprobacion').
//
// Nunca publica: publicar lo hace Marco (botón del bot o la app; ver migración web_notas).
// Auth: x-cron-secret (cron y bot) o JWT de un usuario con acceso editorial.
// Deploy con --no-verify-jwt (valida adentro). Registrada en supabase/config.toml.

import { corsHeaders } from '../_shared/cors.ts'
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { jsonrepair } from 'npm:jsonrepair@3.13.1'
import { checkLlmGuard, logLlmCall } from '../_shared/llm-guard.ts'
import { fetchOpenRouter } from '../_shared/openrouter.ts'
import { MODELO } from '../_shared/modelos-ia.ts'
import { tgSendKb, type TgButton } from '../_shared/tareas-telegram.ts'
import { secretoIgual } from '../_shared/secreto.ts'
import {
  bloqueCriterio, claveValida, type Enfoque, GUIA_SYSTEM, leerGuia, leerPreguntas, normalizarClave, PREGUNTAS_SYSTEM, PUBLICOS,
  textoPreguntas, type Guia, type Publico,
} from '../_shared/guias-core.ts'
import {
  armarPdf, avisarMarco, chatMarco, dibujarGuia, type FilaGuia, mandarGuiaAMarco, publicarGuia, tg,
} from '../_shared/guias.ts'
import { RAZONAMIENTO_BAJO } from '../_shared/modelos-ia.ts'
import { type Aviso, pushDeAviso, pushMarco, textoAviso } from '../_shared/avisos.ts'

// deno-lint-ignore no-explicit-any
type Admin = SupabaseClient<any, any, any>

const FUNCTION_NAME = 'web-notas'
const OPENROUTER = 'https://openrouter.ai/api/v1'
const APP_URL = 'https://app.marcorossi.com.ar'
const MODELO_NOTA = Deno.env.get('WEB_NOTAS_MODEL') ?? MODELO.equilibrado
// Las guías las escribe el modelo más fuerte: son pocas y cada una tiene que valer la pena.
const MODELO_GUIA = Deno.env.get('WEB_GUIAS_MODEL') ?? MODELO.preciso

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(req), 'Content-Type': 'application/json' } })
}

// Áreas de la web (src/data/areas.ts de webabogado-produccion)
const AREAS = ['laboral-y-art', 'civil-y-danos', 'penal', 'previsional', 'salud', 'empresas-y-sociedades', 'derecho-digital'] as const

// Temas de arranque: preguntas reales de clientes en Tucumán. Se usan en orden, salteando los ya
// escritos; Marco puede pedir otros por el bot (/nota …) o desde la app.
const TEMAS: { tema: string; area: string | null }[] = [
  { tema: 'Qué cambió en el proceso civil de Tucumán con la Ley 9.989 (reforma del CPCyC 9.531): lo que tiene que saber quien tiene un juicio en trámite', area: 'civil-y-danos' },
  { tema: 'Me despidieron sin causa: qué me corresponde cobrar y cómo se calcula la indemnización', area: 'laboral-y-art' },
  { tema: 'Accidente de trabajo: qué cubre la ART y qué hacer si rechaza el siniestro', area: 'laboral-y-art' },
  { tema: 'Defensa del consumidor: cómo reclamar a un banco, una empresa de servicios o una tienda online', area: 'derecho-digital' },
  { tema: 'Mediación previa obligatoria en Tucumán: cuándo hace falta antes de un juicio y cómo funciona', area: 'civil-y-danos' },
  { tema: 'Trabajo no registrado: cómo se prueba la relación laboral y qué se puede reclamar', area: 'laboral-y-art' },
  { tema: 'Amparo de salud: qué hacer si la obra social o la prepaga niega una cobertura', area: 'salud' },
  { tema: 'Plazos para reclamar daños: cuándo prescribe la acción según el Código Civil y Comercial', area: 'civil-y-danos' },
  { tema: 'Qué cambió con la Ley 27.802 de modernización laboral para trabajadores y empleadores', area: 'laboral-y-art' },
  { tema: 'Estafas virtuales y débitos no reconocidos: qué hacer si te vaciaron la cuenta', area: 'derecho-digital' },
  { tema: 'Violencia de género: cómo pedir una medida de protección y qué esperar del trámite', area: 'penal' },
  { tema: 'Accidente de tránsito: cómo reclamar los daños al responsable y a su aseguradora', area: 'civil-y-danos' },
  { tema: 'Me llegó una denuncia penal: qué hacer y qué no hacer en los primeros días', area: 'penal' },
  { tema: 'Intercambio telegráfico laboral: cómo intimar al empleador y qué plazos corren', area: 'laboral-y-art' },
  { tema: 'Sociedad de hecho, SAS o SRL: qué conviene para empezar un negocio con socios', area: 'empresas-y-sociedades' },
  { tema: 'Cuota alimentaria: cómo se pide, cuánto puede ser y qué pasa si no se paga', area: null },
  { tema: 'Jubilación: qué hacer si ANSES rechaza el trámite o liquida mal el haber', area: 'previsional' },
]

const PROMPT_NOTA = `Sos el redactor de las notas de la web del Estudio Jurídico Marco Rossi (Tucumán, Argentina): marcorossi.com.ar/notas.
Escribís para personas sin formación jurídica que buscan en Google qué hacer con un problema concreto. La nota sale firmada por el Dr. Marco Rossi y él la revisa antes de publicarla.

Cómo escribir:
- Español rioplatense, claro y cálido pero profesional. Tuteo. Oraciones cortas. Sin emojis. Sin frases de relleno ni "en conclusión".
- 600 a 900 palabras. Empezá por la respuesta: qué tiene que saber o hacer la persona. Después el porqué y los matices.
- Estructura en Markdown: párrafos cortos, subtítulos "## " que sean preguntas o acciones concretas, listas cuando ayuden. Sin título "# " (va aparte).
- Cerrá con una sección "## Qué hacer ahora" con pasos concretos. Podés sugerir una consulta con un abogado si corresponde, sin presionar ni prometer resultados.

Reglas que no se rompen:
- Solo citás normas y artículos que estén en las FUENTES que te paso. Si algo importante no está en las fuentes, explicalo en general sin número de artículo y anotalo en "dudas".
- Nada de montos, porcentajes o plazos que no surjan de las fuentes: si hacen falta, anotalos en "dudas".
- Nunca nombres personas, carátulas, expedientes ni casos reales del estudio.
- Nada de garantías de resultado ni de comparaciones con otros abogados. Es información general, no asesoramiento para un caso.
- Si la norma es de Tucumán, decilo; si es nacional, también.

Devolvé SOLO un JSON válido, sin texto antes ni después:
{
  "titulo": "pregunta o promesa concreta, hasta 80 caracteres",
  "slug": "minusculas-con-guiones-sin-tildes, hasta 60 caracteres",
  "bajada": "una o dos oraciones que resumen la respuesta (hasta 200 caracteres)",
  "area": uno de ${AREAS.map((a) => `"${a}"`).join(', ')} o null,
  "meta_title": "hasta 60 caracteres, con Tucumán si corresponde",
  "meta_description": "hasta 155 caracteres",
  "cuerpo": "la nota en Markdown",
  "faqs": [{ "q": "pregunta frecuente", "a": "respuesta breve (2-3 oraciones)" }],
  "fuentes": [{ "norma": "nombre de la norma", "articulo": "art. N o null" }],
  "dudas": ["lo que Marco tiene que verificar antes de publicar"]
}
Entre 3 y 4 faqs.`

interface NotaIA {
  titulo: string
  slug: string
  bajada: string
  area: string | null
  meta_title: string
  meta_description: string
  cuerpo: string
  faqs: { q: string; a: string }[]
  fuentes: { norma: string; articulo: string | null }[]
  dudas: string[]
}

const slugDe = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/g, '') || 'nota'

// ── Fuentes: normativa del estudio por búsqueda semántica ───────────────────

async function embedding(texto: string, apiKey: string): Promise<number[]> {
  const res = await fetchOpenRouter(FUNCTION_NAME, `${OPENROUTER}/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'HTTP-Referer': APP_URL, 'X-Title': 'MR Abogado notas web' },
    body: JSON.stringify({ model: 'openai/text-embedding-3-small', input: [texto.slice(0, 2000)] }),
  })
  if (!res.ok) throw new Error(`embeddings ${res.status}`)
  const d = await res.json() as { data?: { embedding: number[] }[] }
  const e = d.data?.[0]?.embedding
  if (!e) throw new Error('embedding vacío')
  return e
}

/** Leyes nombradas en el tema ("Ley 9.989", "27802"): se buscan también por número, porque la
 *  búsqueda por significado no distingue una reforma del texto general. */
function numerosDeLey(tema: string): string[] {
  const out = new Set<string>()
  for (const m of tema.matchAll(/\b(\d{1,3}(?:\.\d{3})+|\d{4,6})\b/g)) {
    const limpio = m[1].replace(/\./g, '')
    if (limpio.length < 4 || /^(19|20)\d{2}$/.test(limpio)) continue // años no
    out.add(limpio)
    out.add(limpio.replace(/\B(?=(\d{3})+(?!\d))/g, '.'))
  }
  return [...out]
}

async function fuentesPara(admin: Admin, tema: string, apiKey: string): Promise<string> {
  type Trozo = { id?: number; chunk_id?: number; documento_id: string; contenido: string; metadata: Record<string, unknown> | null; score: number }
  const trozos: Trozo[] = []
  const numeros = numerosDeLey(tema)
  if (numeros.length) {
    const { data } = await admin.from('normativa_chunks').select('id, documento_id, contenido, metadata')
      .or(numeros.map((n) => `contenido.ilike.%${n}%`).join(',')).limit(15)
    trozos.push(...((data ?? []) as Trozo[]).map((t) => ({ ...t, score: 2 })))
  }
  const emb = await embedding(tema, apiKey)
  const { data: duenos } = await admin.from('normativa_chunks').select('user_id').limit(1000)
  const usuarios = [...new Set(((duenos ?? []) as { user_id: string }[]).map((d) => d.user_id))]
  for (const u of usuarios) {
    const { data } = await admin.rpc('match_normativa_chunks', { query_embedding: emb, filter_user_id: u, match_count: 10 })
    trozos.push(...((data ?? []) as Trozo[]))
  }
  const vistos = new Set<string>()
  const mejores = trozos.sort((a, b) => b.score - a.score).filter((t) => {
    const k = String(t.id ?? t.chunk_id ?? t.contenido.slice(0, 80))
    if (vistos.has(k)) return false
    vistos.add(k)
    return true
  }).slice(0, 16)
  if (!mejores.length) return '(no se encontraron normas en la base del estudio)'
  const { data: docs } = await admin.from('normativa_documentos').select('id, titulo, numero, jurisdiccion')
    .in('id', [...new Set(mejores.map((m) => m.documento_id))])
  const porId = new Map(((docs ?? []) as { id: string; titulo: string; numero: string | null; jurisdiccion: string | null }[]).map((d) => [d.id, d]))
  return mejores.map((m) => {
    const d = porId.get(m.documento_id)
    const art = m.metadata && typeof m.metadata.articulo === 'string' ? ` — art. ${m.metadata.articulo}` : ''
    return `### ${d?.titulo ?? 'Norma'}${d?.jurisdiccion ? ` (${d.jurisdiccion})` : ''}${art}\n${m.contenido.slice(0, 1800)}`
  }).join('\n\n')
}

// ── Redacción ───────────────────────────────────────────────────────────────

async function redactar(mensajeUsuario: string, apiKey: string): Promise<NotaIA> {
  const res = await fetchOpenRouter(FUNCTION_NAME, `${OPENROUTER}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'HTTP-Referer': APP_URL, 'X-Title': 'MR Abogado notas web' },
    body: JSON.stringify({
      model: MODELO_NOTA,
      messages: [{ role: 'system', content: PROMPT_NOTA }, { role: 'user', content: mensajeUsuario }],
      max_tokens: 9000,
      reasoning: { effort: 'medium', exclude: true },
    }),
  })
  if (!res.ok) throw new Error(`IA ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`)
  const d = await res.json() as { choices?: { message?: { content?: string } }[] }
  const crudo = d.choices?.[0]?.message?.content ?? ''
  const ini = crudo.indexOf('{'), fin = crudo.lastIndexOf('}')
  if (ini < 0 || fin < ini) throw new Error('La IA no devolvió la nota')
  const n = JSON.parse(jsonrepair(crudo.slice(ini, fin + 1))) as Partial<NotaIA>
  if (!n.titulo || !n.cuerpo || n.cuerpo.length < 800) throw new Error('La nota salió incompleta')
  return {
    titulo: String(n.titulo).slice(0, 120),
    slug: slugDe(String(n.slug || n.titulo)),
    bajada: String(n.bajada ?? '').slice(0, 300),
    area: AREAS.includes(n.area as typeof AREAS[number]) ? n.area as string : null,
    meta_title: String(n.meta_title ?? n.titulo).slice(0, 70),
    meta_description: String(n.meta_description ?? n.bajada ?? '').slice(0, 170),
    cuerpo: String(n.cuerpo),
    faqs: Array.isArray(n.faqs) ? n.faqs.filter((f) => f && f.q && f.a).slice(0, 5).map((f) => ({ q: String(f.q), a: String(f.a) })) : [],
    fuentes: Array.isArray(n.fuentes) ? n.fuentes.filter((f) => f && f.norma).slice(0, 12).map((f) => ({ norma: String(f.norma), articulo: f.articulo ? String(f.articulo) : null })) : [],
    dudas: Array.isArray(n.dudas) ? n.dudas.map(String).slice(0, 10) : [],
  }
}

/** La guía con la IA (GUIA_SYSTEM), validada por leerGuia. */
async function redactarGuia(mensajeUsuario: string, apiKey: string, pedido: { publico?: Publico; palabra_clave?: string; area?: string | null }): Promise<Guia> {
  const res = await fetchOpenRouter(`${FUNCTION_NAME}-guia`, `${OPENROUTER}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'HTTP-Referer': APP_URL, 'X-Title': 'MR Abogado guias' },
    body: JSON.stringify({
      model: MODELO_GUIA,
      messages: [{ role: 'system', content: GUIA_SYSTEM }, { role: 'user', content: mensajeUsuario }],
      max_tokens: 9000,
      reasoning: { effort: 'medium', exclude: true },
    }),
  })
  if (!res.ok) throw new Error(`IA ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`)
  const d = await res.json() as { choices?: { message?: { content?: string } }[] }
  const crudo = d.choices?.[0]?.message?.content ?? ''
  const ini = crudo.indexOf('{'), fin = crudo.lastIndexOf('}')
  if (ini < 0 || fin < ini) throw new Error('La IA no devolvió la guía')
  const r = leerGuia(JSON.parse(jsonrepair(crudo.slice(ini, fin + 1))), pedido)
  if (!r.ok) throw new Error(r.error)
  return r.guia
}

/** Palabras clave de las guías activas (en armado, aprobación o publicadas). */
async function clavesActivas(admin: Admin, excluirId?: string): Promise<Set<string>> {
  let q = admin.from('web_guias').select('id, palabra_clave').in('estado', ['armando', 'en_aprobacion', 'publicada'])
  if (excluirId) q = q.neq('id', excluirId)
  const [{ data }, { data: palabras }] = await Promise.all([q, admin.from('palabras_clave').select('clave, guia_id').eq('activa', true)])
  const claves = ((data ?? []) as { palabra_clave: string }[]).map((g) => g.palabra_clave)
  for (const p of (palabras ?? []) as { clave: string; guia_id: string | null }[]) if (!excluirId || p.guia_id !== excluirId) claves.push(p.clave)
  return new Set(claves)
}

/** Dibuja en segundo plano; si la fábrica no la toma, la guía queda con el error y Marco se entera. */
function dibujarEnSegundoPlano(admin: Admin, f: FilaGuia, estiloVisual?: string) {
  const tarea = dibujarGuia(admin, f, estiloVisual).catch(async (e) => {
    const motivo = e instanceof Error ? e.message : String(e)
    console.error('[web-notas] dibujar guía:', motivo)
    await admin.from('web_guias').update({ estado: 'error', error: motivo.slice(0, 500) }).eq('id', f.id)
    await avisarMarco(`No se pudo dibujar la guía «${f.titulo}»: ${motivo}`)
  })
  // deno-lint-ignore no-explicit-any
  const er = (globalThis as any).EdgeRuntime
  if (er?.waitUntil) er.waitUntil(tarea)
}

/** La fábrica terminó (o falló) las páginas de una guía: PDF y a Marco. */
async function avisoGuia(req: Request, admin: Admin): Promise<Response> {
  if (!secretoIgual(req.headers.get('x-fabrica-secreto'), Deno.env.get('FABRICA_REELS_CALLBACK_SECRET') ?? '')) {
    return json(req, { error: 'No autorizado' }, 401)
  }
  const b = await req.json().catch(() => ({})) as { trabajo?: string; piezas?: { id?: string; estado?: string; error?: string }[] }
  for (const p of b.piezas ?? []) {
    const { data } = await admin.from('web_guias').select('*').eq('id', String(p.id ?? '')).maybeSingle()
    const f = data as FilaGuia | null
    if (!f || f.trabajo !== b.trabajo) continue // un aviso viejo (la guía se volvió a dibujar)
    if (p.estado !== 'listo') {
      await admin.from('web_guias').update({ estado: 'error', error: (p.error ?? 'la fábrica no pudo').slice(0, 500) }).eq('id', f.id)
      await avisarMarco(`La fábrica no pudo dibujar la guía «${f.titulo}»: ${p.error ?? 'sin detalle'}`)
      continue
    }
    try {
      const nueva = { ...f, imagenes: f.imagenes_nuevas?.length ? f.imagenes_nuevas : f.imagenes }
      const pdf = await armarPdf(admin, nueva)
      const publicada = f.estado === 'publicada'
      const { data: upd } = await admin.from('web_guias').update({
        imagenes: nueva.imagenes, imagenes_nuevas: [], pdf_path: pdf, estado: publicada ? 'publicada' : 'en_aprobacion', error: null,
      }).eq('id', f.id).select('*').single()
      await mandarGuiaAMarco(admin, upd as FilaGuia,
        publicada ? 'Guía corregida (ya está en la web con los cambios)' : f.pdf_path ? 'Guía corregida' : 'Guía para revisar')
    } catch (e) {
      const motivo = e instanceof Error ? e.message : String(e)
      await admin.from('web_guias').update({ estado: 'error', error: motivo.slice(0, 500) }).eq('id', f.id)
      await avisarMarco(`La guía «${f.titulo}» se dibujó pero falló el PDF: ${motivo}`)
    }
  }
  return json(req, { ok: true })
}

/** Datos que no pueden salir en la web: carátulas, DNI, números de expediente. */
function alertasConfidencialidad(texto: string): string[] {
  const a: string[] = []
  if (/\b[A-ZÁÉÍÓÚÑ][\wáéíóúñ]+\s+c\/\s*[A-ZÁÉÍÓÚÑ]/.test(texto)) a.push('Parece haber una carátula ("X c/ Y").')
  if (/\bD\.?N\.?I\.?\s*(N[°º.]?\s*)?\d{1,2}\.?\d{3}\.?\d{3}\b/i.test(texto)) a.push('Hay un número de DNI.')
  if (/\bexpte?\.?\s*(n[°º.]?\s*)?\d+\/\d{2,4}\b/i.test(texto)) a.push('Hay un número de expediente.')
  return a
}

async function slugLibre(admin: Admin, base: string, excluirId?: string, tabla: 'web_notas' | 'web_guias' = 'web_notas'): Promise<string> {
  for (let i = 1; i < 50; i++) {
    const s = i === 1 ? base : `${base.slice(0, 56)}-${i}`
    let q = admin.from(tabla).select('id').eq('slug', s)
    if (excluirId) q = q.neq('id', excluirId)
    const { data } = await q.maybeSingle()
    if (!data) return s
  }
  return `${base.slice(0, 50)}-${Date.now().toString(36)}`
}

// ── Telegram ────────────────────────────────────────────────────────────────

function partes(texto: string, max = 3800): string[] {
  const out: string[] = []
  let actual = ''
  for (const p of texto.split(/\n{2,}/)) {
    if ((actual + '\n\n' + p).length > max && actual) { out.push(actual); actual = p }
    else actual = actual ? `${actual}\n\n${p}` : p
  }
  if (actual) out.push(actual)
  return out.flatMap((t) => (t.length > max ? t.match(new RegExp(`[\\s\\S]{1,${max}}`, 'g')) ?? [] : [t]))
}

async function mandarAMarco(nota: { id: string; titulo: string; bajada: string | null; cuerpo: string; fuentes: unknown; alertas: unknown; dudas?: string[] }, encabezado: string): Promise<boolean> {
  const token = Deno.env.get('TELEGRAM_ESCRITO_BOT_TOKEN')
  const chat = Number(Deno.env.get('TELEGRAM_MARCO_CHAT_ID') ?? '')
  if (!token || !chat) return false
  const fuentes = (Array.isArray(nota.fuentes) ? nota.fuentes : []) as { norma: string; articulo: string | null }[]
  const alertas = (Array.isArray(nota.alertas) ? nota.alertas : []) as string[]
  for (const p of partes(`${nota.titulo}\n\n${nota.cuerpo}`)) await tgSendKb(token, chat, p)
  const verNota = `/editorial?tab=notas&nota=${nota.id}`
  const aviso: Aviso = {
    tipo: 'nota', id: nota.id, titulo: nota.titulo,
    estado: /corregida/i.test(encabezado) ? 'Corregida: espera tu OK' : 'Espera tu OK',
    lineas: [
      nota.bajada,
      fuentes.length ? `Fuentes: ${fuentes.map((f) => `${f.norma}${f.articulo ? ` ${f.articulo}` : ''}`).join('; ').slice(0, 600)}` : 'Sin fuentes de la base del estudio.',
      alertas.length ? `Atención: ${alertas.join(' ')}` : '',
      nota.dudas?.length ? `Para verificar:\n- ${nota.dudas.join('\n- ')}` : '',
      'Si la publicás, aparece en marcorossi.com.ar/notas.',
    ],
  }
  const teclado: TgButton[][] = [
    [{ text: 'Publicar', callback_data: `nota_pub:${nota.id}` }, { text: 'Corregir', callback_data: `nota_cor:${nota.id}` }],
    [{ text: 'Descartar', callback_data: `nota_des:${nota.id}` }],
    [{ text: 'Ver en Editorial', url: `${APP_URL}${verNota}` }],
  ]
  const ok = await tgSendKb(token, chat, textoAviso(aviso).slice(0, 4000), teclado)
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    await pushMarco(admin, { ...pushDeAviso(aviso, APP_URL), url: verNota })
  } catch (e) { console.error('[web-notas] push', e) }
  return ok
}

// ── Handler ─────────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  try {
    const admin: Admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    if (req.headers.has('x-fabrica-secreto')) return await avisoGuia(req, admin)
    const body = await req.json().catch(() => ({})) as Record<string, unknown>
    const modo = String(body.modo ?? '')
    const apiKey = Deno.env.get('OPENROUTER_API_KEY')
    if (!apiKey) return json(req, { error: 'OPENROUTER_API_KEY no configurada' }, 500)

    // Auth: cron/bot con secreto, o usuario con acceso editorial
    const cronSecret = Deno.env.get('CRON_SECRET')
    const esSistema = !!cronSecret && req.headers.get('x-cron-secret') === cronSecret
    let userId: string | null = null
    if (!esSistema) {
      const auth = req.headers.get('Authorization') ?? ''
      const cliente = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
      const { data: { user } } = await cliente.auth.getUser()
      if (!user) return json(req, { error: 'No autorizado' }, 401)
      const { data: p } = await admin.from('profiles').select('acceso_editorial, activo').eq('id', user.id).maybeSingle()
      if (!(p as { acceso_editorial?: boolean; activo?: boolean } | null)?.acceso_editorial || !(p as { activo?: boolean }).activo) {
        return json(req, { error: 'Sin acceso al editorial' }, 403)
      }
      userId = user.id
    }

    if (modo === 'enviar') {
      const { data: n } = await admin.from('web_notas').select('*').eq('id', String(body.nota_id ?? '')).maybeSingle()
      if (!n) return json(req, { error: 'No encontré la nota' }, 404)
      if ((n as { estado: string }).estado === 'borrador') await admin.from('web_notas').update({ estado: 'en_aprobacion' }).eq('id', (n as { id: string }).id)
      const ok = await mandarAMarco(n as Parameters<typeof mandarAMarco>[0], 'Nota para aprobar')
      return json(req, { ok, enviada: ok })
    }

    if (modo === 'generar') {
      let tema = typeof body.tema === 'string' && body.tema.trim().length >= 10 ? body.tema.trim().slice(0, 500) : null
      let area = typeof body.area === 'string' && AREAS.includes(body.area as typeof AREAS[number]) ? body.area : null
      if (!tema) {
        // El cron no apila notas: si ya hay `max_pendientes` esperando aprobación (por defecto una), no agrega otra.
        // El del sábado (Marco revisa todo el fin de semana) corre dos veces con max_pendientes 2.
        if (esSistema && body.origen === 'cron') {
          const max = Math.min(3, Math.max(1, Number(body.max_pendientes ?? 1) || 1))
          const { count } = await admin.from('web_notas').select('id', { count: 'exact', head: true }).eq('estado', 'en_aprobacion')
          if ((count ?? 0) >= max) return json(req, { ok: true, mensaje: `Hay ${count} ${count === 1 ? 'nota esperando' : 'notas esperando'} aprobación; no genero otra.` })
        }
        const { data: usados } = await admin.from('web_notas').select('tema')
        const ya = new Set(((usados ?? []) as { tema: string | null }[]).map((u) => u.tema))
        const sig = TEMAS.find((t) => !ya.has(t.tema))
        if (!sig) return json(req, { ok: true, mensaje: 'Ya se escribieron todos los temas de arranque. Pedí uno nuevo con /nota.' })
        tema = sig.tema
        area = sig.area
      }
      const inputBytes = new TextEncoder().encode(tema).length + 30_000
      if (userId) {
        const guard = await checkLlmGuard(admin, userId, FUNCTION_NAME, inputBytes)
        if (!guard.ok) return json(req, { error: guard.error }, guard.status)
      }
      const fuentes = await fuentesPara(admin, tema, apiKey)
      const nota = await redactar(`TEMA: ${tema}\n${area ? `ÁREA SUGERIDA: ${area}\n` : ''}\nFUENTES (normativa de la base del estudio; solo podés citar esto):\n${fuentes}`, apiKey)
      if (userId) logLlmCall(admin, userId, FUNCTION_NAME, inputBytes)
      const alertas = alertasConfidencialidad(`${nota.titulo}\n${nota.bajada}\n${nota.cuerpo}`)
      const { data: creada, error } = await admin.from('web_notas').insert({
        slug: await slugLibre(admin, nota.slug), titulo: nota.titulo, bajada: nota.bajada, cuerpo: nota.cuerpo,
        area: nota.area ?? area, meta_title: nota.meta_title, meta_description: nota.meta_description,
        faqs: nota.faqs, fuentes: nota.fuentes, tema, estado: 'en_aprobacion',
        alertas: [...alertas, ...nota.dudas.map((d) => `Verificar: ${d}`)], modelo: MODELO_NOTA, created_by: userId,
      }).select('*').single()
      if (error) throw new Error(error.message)
      const enviada = await mandarAMarco({ ...(creada as Parameters<typeof mandarAMarco>[0]), alertas, dudas: nota.dudas }, 'Nota nueva para la web')
      return json(req, { ok: true, nota_id: (creada as { id: string }).id, titulo: nota.titulo, enviada })
    }

    if (modo === 'corregir') {
      const instrucciones = typeof body.instrucciones === 'string' ? body.instrucciones.trim().slice(0, 4000) : ''
      if (instrucciones.length < 3) return json(req, { error: 'Faltan las correcciones' }, 400)
      const { data: actual } = await admin.from('web_notas').select('*').eq('id', String(body.nota_id ?? '')).maybeSingle()
      const n = actual as { id: string; estado: string; titulo: string; bajada: string | null; cuerpo: string; tema: string | null; area: string | null; correcciones: unknown[]; slug: string } | null
      if (!n) return json(req, { error: 'No encontré la nota' }, 404)
      if (n.estado === 'publicada' && esSistema) return json(req, { error: 'La nota ya está publicada: corregila desde la app.' }, 409)
      if (n.estado === 'publicada' && userId) {
        const { data: ap } = await admin.from('profiles').select('editorial_aprueba').eq('id', userId).maybeSingle()
        if (!(ap as { editorial_aprueba?: boolean } | null)?.editorial_aprueba) return json(req, { error: 'Solo Marco modifica notas publicadas' }, 403)
      }
      const inputBytes = new TextEncoder().encode(n.cuerpo + instrucciones).length + 30_000
      if (userId) {
        const guard = await checkLlmGuard(admin, userId, FUNCTION_NAME, inputBytes)
        if (!guard.ok) return json(req, { error: guard.error }, guard.status)
      }
      const fuentes = await fuentesPara(admin, `${n.tema ?? n.titulo}\n${instrucciones}`, apiKey)
      const nueva = await redactar(
        `Corregí esta nota según las indicaciones del Dr. Rossi. Mantené lo que no pide cambiar.\n\nINDICACIONES:\n${instrucciones}\n\n` +
        `NOTA ACTUAL:\nTítulo: ${n.titulo}\nBajada: ${n.bajada ?? ''}\n\n${n.cuerpo}\n\nFUENTES (normativa de la base del estudio; solo podés citar esto):\n${fuentes}`,
        apiKey,
      )
      if (userId) logLlmCall(admin, userId, FUNCTION_NAME, inputBytes)
      const alertas = alertasConfidencialidad(`${nueva.titulo}\n${nueva.bajada}\n${nueva.cuerpo}`)
      const { data: upd, error } = await admin.from('web_notas').update({
        titulo: nueva.titulo, bajada: nueva.bajada, cuerpo: nueva.cuerpo, area: nueva.area ?? n.area,
        meta_title: nueva.meta_title, meta_description: nueva.meta_description, faqs: nueva.faqs, fuentes: nueva.fuentes,
        alertas: [...alertas, ...nueva.dudas.map((d) => `Verificar: ${d}`)],
        correcciones: [...(Array.isArray(n.correcciones) ? n.correcciones : []), { at: new Date().toISOString(), texto: instrucciones }],
        estado: n.estado === 'publicada' ? 'publicada' : 'en_aprobacion', modelo: MODELO_NOTA,
      }).eq('id', n.id).select('*').single()
      if (error) throw new Error(error.message)
      const enviada = await mandarAMarco({ ...(upd as Parameters<typeof mandarAMarco>[0]), alertas, dudas: nueva.dudas }, 'Nota corregida')
      return json(req, { ok: true, nota_id: n.id, enviada })
    }

    if (modo.startsWith('guia_')) return await modoGuia(req, admin, modo, body, { esSistema, userId, apiKey })

    return json(req, { error: 'Modo inválido' }, 400)
  } catch (err) {
    console.error('[web-notas]', err)
    return json(req, { error: err instanceof Error ? err.message : 'error interno' }, 500)
  }
})

// ── Guías ───────────────────────────────────────────────────────────────────

async function modoGuia(
  req: Request, admin: Admin, modo: string, body: Record<string, unknown>,
  ctx: { esSistema: boolean; userId: string | null; apiKey: string },
): Promise<Response> {
  const { esSistema, userId, apiKey } = ctx
  const estiloVisual = typeof body.estilo_visual === 'string' ? body.estilo_visual : undefined

  if (modo === 'guia_generar') {
    const tema = typeof body.tema === 'string' ? body.tema.trim().slice(0, 600) : ''
    if (tema.length < 10) return json(req, { error: 'Contá de qué es la guía (al menos una frase)' }, 400)
    const publico = PUBLICOS.includes(body.publico as Publico) ? body.publico as Publico : undefined
    const claveFija = normalizarClave(body.palabra_clave)
    const area = typeof body.area === 'string' && AREAS.includes(body.area as typeof AREAS[number]) ? body.area : null
    if (claveFija && !claveValida(claveFija)) return json(req, { error: 'La palabra clave va de 3 a 15 letras o números, sin espacios' }, 400)
    if (claveFija && (await clavesActivas(admin)).has(claveFija)) return json(req, { error: `Ya hay una guía con la palabra ${claveFija}` }, 409)
    const inputBytes = new TextEncoder().encode(tema).length + 30_000
    if (userId) {
      const guard = await checkLlmGuard(admin, userId, `${FUNCTION_NAME}-guia`, inputBytes)
      if (!guard.ok) return json(req, { error: guard.error }, guard.status)
    }
    const pedido = { tema, publico: publico ?? null, palabra_clave: claveFija || null, area, estilo_visual: estiloVisual ?? null, created_by: userId }

    if (body.sin_preguntas === true) {
      const { data: e, error } = await admin.from('guia_entrevistas').insert({ ...pedido, estado: 'redactando' }).select('*').single()
      if (error) throw new Error(error.message)
      escribirEnSegundoPlano(admin, apiKey, e as Entrevista)
      if (userId) logLlmCall(admin, userId, `${FUNCTION_NAME}-guia`, inputBytes)
      return json(req, { ok: true, entrevista_id: (e as Entrevista).id, preguntas: [], escribiendo: true })
    }

    // La entrevista: la IA ve el tema y qué normas encontró, y pregunta lo que solo Marco sabe.
    const fuentes = await fuentesPara(admin, tema, apiKey)
    const normas = [...new Set([...fuentes.matchAll(/^### (.+)$/gm)].map((m) => m[1]))].slice(0, 12)
    const q = await preguntarIA(
      `TEMA: ${tema}\nPÚBLICO: ${publico ?? 'a definir (clientes o colegas)'}\n\nFUENTES que encontró el sistema en la normativa del estudio:\n` +
      `${normas.length ? normas.map((n) => `- ${n}`).join('\n') : '(ninguna)'}`,
      apiKey,
    )
    if (userId) logLlmCall(admin, userId, `${FUNCTION_NAME}-guia`, inputBytes)
    const { data: e, error } = await admin.from('guia_entrevistas').insert({
      ...pedido, enfoque: q.enfoque, preguntas: q.preguntas, estado: 'preguntando',
    }).select('*').single()
    if (error) throw new Error(error.message)
    await preguntarPorTelegram(admin, e as Entrevista)
    return json(req, { ok: true, entrevista_id: (e as Entrevista).id, enfoque: q.enfoque, preguntas: q.preguntas })
  }

  if (modo === 'guia_responder' || modo === 'guia_cancelar') {
    const eid = String(body.entrevista_id ?? '')
    if (!/^[0-9a-f-]{36}$/i.test(eid)) return json(req, { error: 'entrevista_id inválido' }, 400)
    if (modo === 'guia_cancelar') {
      const { data } = await admin.from('guia_entrevistas').update({ estado: 'cancelada', updated_at: new Date().toISOString() })
        .eq('id', eid).in('estado', ['preguntando', 'error']).select('id')
      return json(req, { ok: true, cancelada: !!data?.length })
    }
    const respuestas = typeof body.respuestas === 'string' ? body.respuestas.trim().slice(0, 8000) : ''
    if (userId) {
      const guard = await checkLlmGuard(admin, userId, `${FUNCTION_NAME}-guia`, respuestas.length + 30_000)
      if (!guard.ok) return json(req, { error: guard.error }, guard.status)
    }
    // Solo una vez: si ya contestó por el bot o la app, la segunda no vuelve a escribirla.
    const { data } = await admin.from('guia_entrevistas')
      .update({ respuestas: respuestas || null, estado: 'redactando', error: null, updated_at: new Date().toISOString() })
      .eq('id', eid).in('estado', ['preguntando', 'error']).select('*')
    const e = (data ?? [])[0] as Entrevista | undefined
    if (!e) return json(req, { error: 'Esa guía ya se está escribiendo o se canceló' }, 409)
    escribirEnSegundoPlano(admin, apiKey, e)
    if (userId) logLlmCall(admin, userId, `${FUNCTION_NAME}-guia`, respuestas.length + 30_000)
    return json(req, { ok: true, entrevista_id: e.id, escribiendo: true })
  }

  const id = String(body.guia_id ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json(req, { error: 'guia_id inválido' }, 400)
  const { data } = await admin.from('web_guias').select('*').eq('id', id).maybeSingle()
  const f = data as (FilaGuia & { tema: string | null; correcciones: unknown[]; criterio: string | null }) | null
  if (!f) return json(req, { error: 'No encontré la guía' }, 404)

  // Publicar, descartar o tocar una publicada: Marco (desde la app) o el bot (que solo atiende a Marco).
  const aprueba = async () => {
    if (esSistema) return true
    const { data: ap } = await admin.from('profiles').select('editorial_aprueba').eq('id', userId!).maybeSingle()
    return !!(ap as { editorial_aprueba?: boolean } | null)?.editorial_aprueba
  }

  if (modo === 'guia_enviar') {
    if (!f.imagenes.length || !f.pdf_path) return json(req, { error: 'La guía todavía no está dibujada' }, 409)
    return json(req, { ok: true, enviada: await mandarGuiaAMarco(admin, f) })
  }

  if (modo === 'guia_publicar') {
    if (!(await aprueba())) return json(req, { error: 'Solo Marco publica guías' }, 403)
    if (f.estado !== 'en_aprobacion' && f.estado !== 'publicada') return json(req, { error: 'La guía no está lista para publicar' }, 409)
    const contenidoId = await publicarGuia(admin, f)
    return json(req, { ok: true, contenido_id: contenidoId, slug: f.slug, palabra_clave: f.palabra_clave })
  }

  if (modo === 'guia_descartar') {
    if (f.estado === 'publicada' && !(await aprueba())) return json(req, { error: 'Solo Marco baja una guía publicada' }, 403)
    // El motivo (10/12/2026, como en propuestas y piezas) queda en el historial de correcciones de la guía.
    const motivo = typeof body.motivo === 'string' ? body.motivo.trim().slice(0, 300) : ''
    const historial = [...(Array.isArray(f.correcciones) ? f.correcciones : []),
      ...(motivo ? [{ at: new Date().toISOString(), descarte: motivo, texto: `Descartada: ${motivo}` }] : [])]
    await admin.from('web_guias').update({ estado: 'descartada', correcciones: historial }).eq('id', f.id)
    return json(req, { ok: true })
  }

  if (modo === 'guia_redibujar') {
    dibujarEnSegundoPlano(admin, f, estiloVisual)
    return json(req, { ok: true })
  }

  if (modo === 'guia_corregir') {
    const instrucciones = typeof body.instrucciones === 'string' ? body.instrucciones.trim().slice(0, 4000) : ''
    if (instrucciones.length < 3) return json(req, { error: 'Faltan las correcciones' }, 400)
    if (f.estado === 'publicada' && !(await aprueba())) return json(req, { error: 'Solo Marco modifica una guía publicada' }, 403)
    const inputBytes = new TextEncoder().encode(JSON.stringify(f.paginas) + instrucciones).length + 30_000
    if (userId) {
      const guard = await checkLlmGuard(admin, userId, `${FUNCTION_NAME}-guia`, inputBytes)
      if (!guard.ok) return json(req, { error: guard.error }, guard.status)
    }
    const fuentes = await fuentesPara(admin, `${f.tema ?? f.titulo}\n${instrucciones}`, apiKey)
    const actual = {
      titulo: f.titulo, bajada: f.bajada, para_quien: f.para_quien, publico: f.publico, area: f.area,
      palabra_clave: f.palabra_clave, paginas: f.paginas, caption_anuncio: f.caption_anuncio, prompt_imagen: f.prompt_imagen, fuentes: f.fuentes,
    }
    const g = await redactarGuia(
      `Corregí esta guía según las indicaciones del Dr. Rossi. Mantené todo lo que no pide cambiar (mismo público y misma palabra clave).\n\n` +
      `INDICACIONES:\n${instrucciones}\n\nGUÍA ACTUAL (JSON):\n${JSON.stringify(actual)}\n\n` +
      `${f.criterio ? `CRITERIO DEL ESTUDIO (lo que contestó Marco antes de escribirla):\n${f.criterio.slice(0, 8000)}\n\n` : ''}` +
      `FUENTES (normativa de la base del estudio; solo podés citar esto):\n${fuentes}`,
      apiKey, { publico: f.publico, palabra_clave: f.palabra_clave, area: f.area },
    )
    if (userId) logLlmCall(admin, userId, `${FUNCTION_NAME}-guia`, inputBytes)
    const { data: upd, error } = await admin.from('web_guias').update({
      titulo: g.titulo, bajada: g.bajada, para_quien: g.para_quien, paginas: g.paginas, caption_anuncio: g.caption_anuncio,
      prompt_imagen: g.prompt_imagen, meta_title: g.meta_title, meta_description: g.meta_description, fuentes: g.fuentes,
      alertas: [...alertasConfidencialidad(JSON.stringify(g.paginas)), ...g.dudas.map((d) => `Verificar: ${d}`)],
      correcciones: [...(Array.isArray(f.correcciones) ? f.correcciones : []), { at: new Date().toISOString(), texto: instrucciones }],
      // Una publicada sigue en la web con la versión anterior hasta que se dibuja la nueva.
      estado: f.estado === 'publicada' ? 'publicada' : 'armando', modelo: MODELO_GUIA,
    }).eq('id', f.id).select('*').single()
    if (error) throw new Error(error.message)
    dibujarEnSegundoPlano(admin, upd as FilaGuia, estiloVisual)
    return json(req, { ok: true, guia_id: f.id })
  }

  return json(req, { error: 'Modo inválido' }, 400)
}

// ── Entrevista y redacción de la guía ───────────────────────────────────────

interface Entrevista {
  id: string
  tema: string
  publico: Publico | null
  palabra_clave: string | null
  area: string | null
  estilo_visual: string | null
  enfoque: Enfoque | null
  preguntas: string[]
  respuestas: string | null
  created_by: string | null
}

async function preguntarIA(mensaje: string, apiKey: string): Promise<{ enfoque: Enfoque; preguntas: string[] }> {
  const res = await fetchOpenRouter(`${FUNCTION_NAME}-guia-preguntas`, `${OPENROUTER}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'HTTP-Referer': APP_URL, 'X-Title': 'MR Abogado guias' },
    body: JSON.stringify({
      model: MODELO.equilibrado,
      messages: [{ role: 'system', content: PREGUNTAS_SYSTEM }, { role: 'user', content: mensaje }],
      max_tokens: 1500,
      reasoning: RAZONAMIENTO_BAJO,
    }),
  })
  if (!res.ok) throw new Error(`IA ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`)
  const d = await res.json() as { choices?: { message?: { content?: string } }[] }
  const crudo = d.choices?.[0]?.message?.content ?? ''
  const ini = crudo.indexOf('{'), fin = crudo.lastIndexOf('}')
  if (ini < 0 || fin < ini) throw new Error('La IA no devolvió las preguntas')
  const r = leerPreguntas(JSON.parse(jsonrepair(crudo.slice(ini, fin + 1))))
  if (!r.ok) throw new Error(r.error)
  return r
}

/** Las preguntas por el bot de contenidos: un mensaje para responder (texto o audio) y otro con los botones. */
async function preguntarPorTelegram(admin: Admin, e: Entrevista): Promise<void> {
  const chat = chatMarco()
  if (!chat) return
  const msgs: number[] = []
  const a = await tg('sendMessage', {
    chat_id: chat, text: textoPreguntas(e.tema, e.preguntas),
    reply_markup: { force_reply: true, input_field_placeholder: 'Tus respuestas (texto o audio)' },
  })
  const idA = (a.result as { message_id?: number } | undefined)?.message_id
  if (idA) msgs.push(idA)
  const b = await tg('sendMessage', {
    chat_id: chat, text: 'Si preferís, la escribo sin tus respuestas.',
    reply_markup: { inline_keyboard: [[{ text: 'Escribila así', callback_data: `gu_ya:${e.id}` }, { text: 'Cancelar', callback_data: `gu_can:${e.id}` }]] },
  })
  const idB = (b.result as { message_id?: number } | undefined)?.message_id
  if (idB) msgs.push(idB)
  if (msgs.length) await admin.from('guia_entrevistas').update({ telegram_chat: chat, telegram_msgs: msgs }).eq('id', e.id)
}

/** Escribe la guía con la normativa y el criterio de Marco y la manda a dibujar. Si falla, Marco se entera. */
/** Lo que Marco no quiso en las guías de los últimos 60 días (motivo al descartar), para no repetirlo. */
async function descartesRecientes(admin: Admin): Promise<string> {
  const desde = new Date(Date.now() - 60 * 86_400_000).toISOString()
  const { data } = await admin.from('web_guias').select('titulo, correcciones')
    .eq('estado', 'descartada').gte('updated_at', desde).limit(20)
  const lineas = ((data ?? []) as { titulo: string; correcciones: unknown }[]).flatMap((g) =>
    (Array.isArray(g.correcciones) ? g.correcciones : [])
      .filter((c): c is { descarte: string } => !!c && typeof (c as { descarte?: unknown }).descarte === 'string')
      .map((c) => `- «${g.titulo}»: ${c.descarte}`))
  return lineas.length
    ? `GUÍAS QUE EL DR. ROSSI DESCARTÓ HACE POCO Y POR QUÉ (no repitas eso):\n${lineas.slice(0, 10).join('\n')}\n\n`
    : ''
}

async function escribirGuia(admin: Admin, apiKey: string, e: Entrevista): Promise<void> {
  const activas = await clavesActivas(admin)
  const claveFija = e.palabra_clave && !activas.has(e.palabra_clave) ? e.palabra_clave : ''
  const criterio = bloqueCriterio(e.preguntas, e.respuestas)
  const fuentes = await fuentesPara(admin, `${e.tema}\n${(e.respuestas ?? '').slice(0, 1500)}`, apiKey)
  const descartes = await descartesRecientes(admin)
  const g = await redactarGuia(
    `${descartes}TEMA: ${e.tema}\nPÚBLICO: ${e.publico ?? 'elegilo según el tema (clientes o colegas)'}\n` +
    `${e.enfoque ? `ENFOQUE: ${e.enfoque}\n` : ''}${claveFija ? `PALABRA CLAVE (fija): ${claveFija}\n` : ''}${e.area ? `ÁREA SUGERIDA: ${e.area}\n` : ''}` +
    `${criterio ? `\n${criterio}\n` : ''}` +
    `\nFUENTES (normativa de la base del estudio; las normas solo podés citarlas de acá):\n${fuentes}`,
    apiKey, { publico: e.publico ?? undefined, palabra_clave: claveFija || undefined, area: e.area },
  )
  // Si la IA eligió una palabra que ya está en uso, se le agrega un número.
  let clave = g.palabra_clave
  for (let i = 2; activas.has(clave) && i < 10; i++) clave = `${g.palabra_clave.slice(0, 14)}${i}`
  if (activas.has(clave)) throw new Error(`la palabra ${g.palabra_clave} ya está en uso: pedí la guía con otra`)
  const alertas = alertasConfidencialidad(JSON.stringify(g.paginas))
  const { data: creada, error } = await admin.from('web_guias').insert({
    slug: await slugLibre(admin, g.slug, undefined, 'web_guias'), titulo: g.titulo, bajada: g.bajada, publico: g.publico,
    area: g.area, palabra_clave: clave, para_quien: g.para_quien, paginas: g.paginas,
    caption_anuncio: g.caption_anuncio.replaceAll(g.palabra_clave, clave), prompt_imagen: g.prompt_imagen,
    meta_title: g.meta_title, meta_description: g.meta_description, fuentes: g.fuentes,
    alertas: [...alertas, ...g.dudas.map((d) => `Verificar: ${d}`)], tema: e.tema, estado: 'armando', modelo: MODELO_GUIA,
    criterio: criterio || null, enfoque: e.enfoque, created_by: e.created_by,
  }).select('*').single()
  if (error) throw new Error(error.message)
  await admin.from('guia_entrevistas').update({ estado: 'hecha', guia_id: (creada as { id: string }).id, updated_at: new Date().toISOString() }).eq('id', e.id)
  dibujarEnSegundoPlano(admin, creada as FilaGuia, e.estilo_visual ?? undefined)
}

function escribirEnSegundoPlano(admin: Admin, apiKey: string, e: Entrevista) {
  const tarea = escribirGuia(admin, apiKey, e).catch(async (err) => {
    const motivo = err instanceof Error ? err.message : String(err)
    console.error('[web-notas] escribir guía:', motivo)
    await admin.from('guia_entrevistas').update({ estado: 'error', error: motivo.slice(0, 500), updated_at: new Date().toISOString() }).eq('id', e.id)
    await avisarMarco(`No pude escribir la guía sobre «${e.tema.slice(0, 120)}»: ${motivo}. Probá de nuevo desde Contenidos › Guías.`)
  })
  // deno-lint-ignore no-explicit-any
  const er = (globalThis as any).EdgeRuntime
  if (er?.waitUntil) er.waitUntil(tarea)
}
