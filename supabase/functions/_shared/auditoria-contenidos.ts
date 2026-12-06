// Auditoría independiente de las piezas (reglas y lectura en auditoria-core.ts): busca las normas que pueden
// respaldar la pieza en normativa_chunks, le pide la auditoría a un modelo distinto del que la escribió y, si hay
// problemas críticos o graves, pide una versión corregida (hasta RONDAS_MAX auditorías). Deja el expediente de la
// producción en contenido_expedientes (constitución audiovisual, arts. 16 y 24).
//
// Si la auditoría no se puede hacer (la IA no responde), la pieza sigue con la nota: Marco la revisa igual antes de
// que se publique. AUDITORIA_CONTENIDOS=no la apaga.

// deno-lint-ignore-file no-explicit-any
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { fetchOpenRouter } from './openrouter.ts'
import { MODELO } from './modelos-ia.ts'
import {
  AUDITOR_SYSTEM, leerAuditoria, mensajeAuditoria, pedidoCorreccion,
  type Auditoria, type TextosAuditables,
} from './auditoria-core.ts'

type Admin = SupabaseClient<any, any, any>

const OPENROUTER = 'https://openrouter.ai/api/v1'
/** Auditorías como máximo por pieza: la primera y hasta dos versiones corregidas. */
export const RONDAS_MAX = 3
/** El auditor es otro modelo que el redactor (MODELO.equilibrado): segunda opinión. */
const MODELO_AUDITOR = MODELO.preciso

export const auditoriaActiva = () => Deno.env.get('AUDITORIA_CONTENIDOS') !== 'no'

export interface NormaConsultada {
  titulo: string
  articulo: string | null
  documento_id: string
}

async function embedding(texto: string, apiKey: string): Promise<number[] | null> {
  const res = await fetchOpenRouter('auditoria-contenidos', `${OPENROUTER}/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'X-Title': 'MR Abogado auditoria' },
    body: JSON.stringify({ model: 'openai/text-embedding-3-small', input: [texto.slice(0, 2000)] }),
  }).catch(() => null)
  if (!res?.ok) return null
  const d = await res.json().catch(() => null) as { data?: { embedding: number[] }[] } | null
  return d?.data?.[0]?.embedding ?? null
}

/** Números de ley nombrados («Ley 24.240», «20744»): se buscan también por número. */
function numerosDeLey(t: string): string[] {
  const out = new Set<string>()
  for (const m of t.matchAll(/\b(\d{1,3}(?:\.\d{3})+|\d{4,6})\b/g)) {
    const limpio = m[1].replace(/\./g, '')
    if (limpio.length < 4 || /^(19|20)\d{2}$/.test(limpio)) continue
    out.add(limpio)
    out.add(limpio.replace(/\B(?=(\d{3})+(?!\d))/g, '.'))
  }
  return [...out]
}

/** Pasajes de la normativa del estudio que pueden respaldar el tema (por número de ley y por significado). */
export async function normasPara(admin: Admin, tema: string, apiKey: string): Promise<{ texto: string; normas: NormaConsultada[] }> {
  type Trozo = { id?: number; chunk_id?: number; documento_id: string; contenido: string; metadata: Record<string, unknown> | null; score: number }
  const trozos: Trozo[] = []
  try {
    const numeros = numerosDeLey(tema)
    if (numeros.length) {
      const { data } = await admin.from('normativa_chunks').select('id, documento_id, contenido, metadata')
        .or(numeros.map((n) => `contenido.ilike.%${n}%`).join(',')).limit(10)
      trozos.push(...((data ?? []) as Trozo[]).map((t) => ({ ...t, score: 2 })))
    }
    const emb = await embedding(tema, apiKey)
    if (emb) {
      const { data: duenos } = await admin.from('normativa_chunks').select('user_id').limit(1000)
      for (const u of [...new Set(((duenos ?? []) as { user_id: string }[]).map((d) => d.user_id))]) {
        const { data } = await admin.rpc('match_normativa_chunks', { query_embedding: emb, filter_user_id: u, match_count: 8 })
        trozos.push(...((data ?? []) as Trozo[]))
      }
    }
  } catch (e) {
    console.warn('[auditoria] normas:', e instanceof Error ? e.message : e)
  }
  const vistos = new Set<string>()
  const mejores = trozos.sort((a, b) => b.score - a.score).filter((t) => {
    const k = String(t.id ?? t.chunk_id ?? t.contenido.slice(0, 80))
    if (vistos.has(k)) return false
    vistos.add(k)
    return true
  }).slice(0, 10)
  if (!mejores.length) return { texto: '', normas: [] }
  const { data: docs } = await admin.from('normativa_documentos').select('id, titulo, jurisdiccion')
    .in('id', [...new Set(mejores.map((m) => m.documento_id))])
  const porId = new Map(((docs ?? []) as { id: string; titulo: string; jurisdiccion: string | null }[]).map((d) => [d.id, d]))
  const normas: NormaConsultada[] = []
  const texto = mejores.map((m) => {
    const d = porId.get(m.documento_id)
    const articulo = m.metadata && typeof m.metadata.articulo === 'string' ? m.metadata.articulo : null
    normas.push({ titulo: d?.titulo ?? 'Norma', articulo, documento_id: m.documento_id })
    return `### ${d?.titulo ?? 'Norma'}${d?.jurisdiccion ? ` (${d.jurisdiccion})` : ''}${articulo ? ` — art. ${articulo}` : ''}\n${m.contenido.slice(0, 1400)}`
  }).join('\n\n')
  return { texto, normas }
}

/** Una auditoría (null si la IA no respondió o no devolvió algo que sirva). */
export async function auditar(apiKey: string, p: TextosAuditables, material: string, normas: string): Promise<Auditoria | null> {
  const res = await fetchOpenRouter('auditoria-contenidos', `${OPENROUTER}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'X-Title': 'MR Abogado auditoria' },
    body: JSON.stringify({
      model: MODELO_AUDITOR,
      messages: [{ role: 'system', content: AUDITOR_SYSTEM }, { role: 'user', content: mensajeAuditoria(p, material, normas) }],
      max_tokens: 6000,
      reasoning: { effort: 'medium', exclude: true },
      response_format: { type: 'json_object' },
    }),
  }).catch(() => null)
  if (!res?.ok) {
    console.error('[auditoria] IA', res?.status, (await res?.text().catch(() => ''))?.slice(0, 200))
    return null
  }
  const d = await res.json().catch(() => null) as { choices?: { message?: { content?: string } }[] } | null
  return leerAuditoria(d?.choices?.[0]?.message?.content ?? null)
}

export interface ResultadoAuditoria<T> {
  /** La versión que quedó (la original o la última corregida). */
  pieza: T
  /** La última auditoría (null si no se pudo hacer). */
  auditoria: Auditoria | null
  /** Todas las rondas, para el expediente. */
  rondas: Auditoria[]
  normas: NormaConsultada[]
}

/**
 * Audita la pieza y, mientras haya críticos o graves, pide una versión corregida (`reescribir` recibe el pedido de
 * corrección y devuelve la pieza nueva, o null si no pudo). Devuelve la última versión y su auditoría.
 */
export async function auditarConCorreccion<T>(
  admin: Admin, apiKey: string, inicial: T, opciones: {
    material: string
    textos: (pieza: T) => TextosAuditables
    reescribir: (pedido: string) => Promise<T | null>
  },
): Promise<ResultadoAuditoria<T>> {
  let estado: EstadoAuditoria<T> = { pieza: inicial, rondas: [] }
  for (;;) {
    const r = await auditarPaso(admin, apiKey, estado, opciones)
    if (r.fin) return r.resultado
    estado = r.estado
  }
}

/** Lo que una ronda le pasa a la siguiente (puede viajar en el cuerpo de otra llamada a la function). */
export interface EstadoAuditoria<T> {
  pieza: T
  rondas: Auditoria[]
  normas?: { texto: string; normas: NormaConsultada[] }
}

/**
 * Una sola ronda: audita la pieza y, si hace falta y quedan rondas, pide la versión corregida. Sirve para repartir
 * la auditoría en varias llamadas cortas (una function tiene 150 s: tres rondas con Opus no entran en una).
 */
export async function auditarPaso<T>(
  admin: Admin, apiKey: string, estado: EstadoAuditoria<T>, opciones: {
    material: string
    textos: (pieza: T) => TextosAuditables
    reescribir: (pedido: string) => Promise<T | null>
  },
): Promise<{ fin: true; resultado: ResultadoAuditoria<T> } | { fin: false; estado: EstadoAuditoria<T> }> {
  let normas = estado.normas
  if (!normas) {
    const primera = opciones.textos(estado.pieza)
    const tema = [primera.titulo, ...primera.textos.map((t) => t.texto)].join('\n').slice(0, 2000)
    normas = await normasPara(admin, tema, apiKey)
  }
  const rondas = [...estado.rondas]
  const terminar = () => ({
    fin: true as const,
    resultado: { pieza: estado.pieza, auditoria: rondas[rondas.length - 1] ?? null, rondas, normas: normas!.normas },
  })
  const a = await auditar(apiKey, opciones.textos(estado.pieza), opciones.material, normas.texto)
  if (!a) return terminar()
  rondas.push(a)
  if (a.veredicto === 'aprobada' || rondas.length >= RONDAS_MAX) return terminar()
  const nueva = await opciones.reescribir(pedidoCorreccion(a))
  // Si no se pudo reescribir, la auditoría de esta ronda vale para la pieza que quedó.
  if (!nueva) return terminar()
  return { fin: false, estado: { pieza: nueva, rondas, normas } }
}

/** Guarda (o completa) el expediente de la producción. No frena la pieza si la tabla falla. */
export async function guardarExpediente(admin: Admin, fila: {
  contenido_id?: string | null
  propuesta_id?: string | null
  formato: string
  material: string
  resultado: ResultadoAuditoria<unknown>
  textos_finales: TextosAuditables
}) {
  const a = fila.resultado.auditoria
  const { error } = await admin.from('contenido_expedientes').insert({
    contenido_id: fila.contenido_id ?? null,
    propuesta_id: fila.propuesta_id ?? null,
    formato: fila.formato,
    material: fila.material.slice(0, 10000),
    frase_central: a?.frase_central || null,
    normas: fila.resultado.normas,
    textos: fila.textos_finales,
    auditorias: fila.resultado.rondas,
    veredicto: a ? a.veredicto : 'sin_auditar',
  })
  if (error) console.warn('[auditoria] expediente:', error.message)
}

/**
 * El manifiesto de la pieza (manifiesto.ts) en su expediente. Si la pieza no tiene expediente (auditoría apagada),
 * lo crea sin auditar. No frena la pieza si la tabla falla.
 */
export async function guardarManifiesto(admin: Admin, fila: {
  contenido_id: string; formato: string; universo: string; manifiesto: unknown; material?: string
}) {
  const { data, error } = await admin.from('contenido_expedientes')
    .update({ universo: fila.universo, manifiesto: fila.manifiesto, updated_at: new Date().toISOString() })
    .eq('contenido_id', fila.contenido_id).select('id')
  if (error) { console.warn('[auditoria] manifiesto:', error.message); return }
  if ((data ?? []).length) return
  const { error: e2 } = await admin.from('contenido_expedientes').insert({
    contenido_id: fila.contenido_id, formato: fila.formato, universo: fila.universo, manifiesto: fila.manifiesto,
    material: fila.material?.slice(0, 10000) ?? null, veredicto: 'sin_auditar',
  })
  if (e2) console.warn('[auditoria] manifiesto:', e2.message)
}

// ── Citas de las propuestas, antes del OK (06/12/2026) ──────────────────────────────────────────────────────────
// El auditor corre recién al fabricar, cuando Marco ya aprobó. Una propuesta citaba el art. 106 de la Ley 6204
// («Casos especiales») como la lista general de rubros de un despido. Ahora cada propuesta que nombra una norma o una
// cifra pasa por una lectura corta contra la normativa cargada, y si algo no cierra la tarjeta lo dice.

/** Si el texto nombra una norma, un artículo o una cifra que valga la pena controlar. */
export function tieneCitas(texto: string): boolean {
  return /\b(art(\.|[íi]culo)s?|ley(es)?|decreto|c[óo]digo|inc(\.|iso))\b/i.test(texto) || /\b\d{1,3}(\.\d{3})+\b|\b\d+\s*%/.test(texto)
}

const CITAS_SYSTEM = `Sos un abogado argentino que revisa un texto corto para redes de un estudio jurídico de Tucumán antes de que el titular lo apruebe. Controlás SOLO las citas: que cada norma o artículo nombrado diga lo que el texto le atribuye y se aplique a ese caso, y que las cifras, plazos y porcentajes coincidan con los pasajes. Te llegan los pasajes de la normativa del estudio que se encontraron.
- Si la cita está bien respaldada por los pasajes: ok true.
- Si el pasaje dice otra cosa, es de otro supuesto o de otra ley (por ejemplo, un artículo procesal usado como regla de fondo): ok false y en "nota" lo que está mal y qué norma parece la correcta, en una o dos frases.
- Si no encontrás en los pasajes la norma citada: ok false y "nota": "No encuentro <la cita> en la normativa cargada: revisala."
No opines del estilo ni del tema. Devolvé SOLO un JSON: {"ok": true|false, "nota": "hasta 280 caracteres o vacío"}.`

/** Lee la propuesta contra la normativa: null si está bien o si no se pudo revisar; si no, la nota para Marco. */
export async function revisarCitas(admin: Admin, apiKey: string, titulo: string, material: string): Promise<string | null> {
  if (!tieneCitas(material)) return null
  const { texto: normas } = await normasPara(admin, `${titulo}\n${material}`, apiKey)
  const res = await fetchOpenRouter('propuestas-citas', `${OPENROUTER}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'X-Title': 'MR Abogado citas' },
    body: JSON.stringify({
      model: MODELO.equilibrado,
      messages: [{ role: 'system', content: CITAS_SYSTEM }, {
        role: 'user',
        content: `Texto:\n«${titulo}»\n${material.slice(0, 1500)}\n\nPasajes de la normativa del estudio:\n${normas || '(no se encontró ninguno)'}`,
      }],
      max_tokens: 1500,
      reasoning: { effort: 'low', exclude: true },
      response_format: { type: 'json_object' },
    }),
    signal: AbortSignal.timeout(60_000),
  }).catch(() => null)
  if (!res?.ok) return null
  const d = await res.json().catch(() => null) as { choices?: { message?: { content?: string } }[] } | null
  try {
    const j = JSON.parse((d?.choices?.[0]?.message?.content ?? '').replace(/^```(?:json)?\s*|\s*```$/g, '')) as { ok?: boolean; nota?: string }
    if (j.ok !== false) return null
    return String(j.nota ?? '').trim().slice(0, 300) || 'Revisá la cita: no la encontré bien respaldada.'
  } catch {
    return null
  }
}
