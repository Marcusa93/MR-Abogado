// Llamadas a OpenRouter con medición de costo y caché de instrucciones.
//
// `fetchOpenRouter(uso, url, init)` se usa igual que `fetch` y devuelve la misma respuesta. Además:
// - Pide el costo (`usage: { include: true }`) y lo registra en `llm_costos` con el uso, el modelo y los
//   tokens, en segundo plano. Con streaming lee el uso del último evento sin tocar lo que recibe quien llama.
// - Caché: en modelos de Anthropic, unas instrucciones de sistema largas (desde MIN_CACHE caracteres) se
//   marcan con cache_control. Si se repiten en los 5 minutos siguientes (cada tramo de la grabadora, cada
//   vuelta de Bogabot, una tanda de actuaciones) esa parte cuesta 20 veces menos. La respuesta no cambia.
//   Si la llamada ya trae cache_control, no se toca.
// La medición nunca rompe la llamada: cualquier error se descarta.

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { AsyncLocalStorage } from 'node:async_hooks'

const MIN_CACHE = 4000 // ~1.000 tokens: por debajo Anthropic no cachea y no conviene marcar

// deno-lint-ignore no-explicit-any
type Any = any

let cliente: SupabaseClient | null = null
function db(): SupabaseClient | null {
  if (cliente) return cliente
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return null
  cliente = createClient(url, key, { auth: { persistSession: false } })
  return cliente
}

function enSegundoPlano(p: Promise<unknown>) {
  const tarea = p.catch(() => {})
  const er = (globalThis as Any).EdgeRuntime
  if (er?.waitUntil) er.waitUntil(tarea)
}

export interface UsoMedido {
  costo_usd?: number | null
  tokens_entrada?: number | null
  tokens_salida?: number | null
  tokens_cache?: number | null
}

// Costo por pieza de Contenidos: lo que se registra dentro de `conCostoDe` queda con el contenido_id. Si la pieza
// todavía no existe (el guion se escribe antes del borrador), las filas esperan hasta `asignarCostos(id)`.
interface ContextoCosto { contenido_id: string | null; pendientes: Promise<number | null>[] }
const contextoCosto = new AsyncLocalStorage<ContextoCosto>()

export function conCostoDe<T>(contenidoId: string | null, fn: () => Promise<T>): Promise<T> {
  return contextoCosto.run({ contenido_id: contenidoId, pendientes: [] }, fn)
}

/** Ata a la pieza lo gastado hasta ahora en este pedido (y lo que venga después). */
export async function asignarCostos(contenidoId: string): Promise<void> {
  const ctx = contextoCosto.getStore()
  if (!ctx) return
  ctx.contenido_id = contenidoId
  const ids = (await Promise.all(ctx.pendientes.splice(0))).filter((x): x is number => typeof x === 'number')
  const c = db()
  if (c && ids.length) await c.from('llm_costos').update({ contenido_id: contenidoId }).in('id', ids).then(() => undefined, () => undefined)
}

/** Registra un costo medido (también para servicios fuera de OpenRouter, como Whisper). */
export function registrarCosto(uso: string, modelo: string | null, m: UsoMedido, ms?: number, contenidoId?: string | null) {
  const c = db()
  if (!c) return
  const ctx = contextoCosto.getStore()
  const fila = {
    uso, modelo,
    costo_usd: m.costo_usd ?? null,
    tokens_entrada: m.tokens_entrada ?? null,
    tokens_salida: m.tokens_salida ?? null,
    tokens_cache: m.tokens_cache ?? null,
    ms: ms ?? null,
    contenido_id: contenidoId ?? ctx?.contenido_id ?? null,
  }
  if (ctx && !fila.contenido_id) {
    // Todavía sin pieza: se guarda y se ata en asignarCostos.
    const id = Promise.resolve(c.from('llm_costos').insert(fila).select('id').single())
      .then((r) => (r.data as { id?: number } | null)?.id ?? null, () => null)
    ctx.pendientes.push(id)
    enSegundoPlano(id)
    return
  }
  enSegundoPlano(Promise.resolve(c.from('llm_costos').insert(fila).then(() => undefined)))
}

function desdeUsage(u: Any): UsoMedido | null {
  if (!u || typeof u !== 'object') return null
  return {
    costo_usd: typeof u.cost === 'number' ? u.cost : null,
    tokens_entrada: typeof u.prompt_tokens === 'number' ? u.prompt_tokens : null,
    tokens_salida: typeof u.completion_tokens === 'number' ? u.completion_tokens : null,
    tokens_cache: typeof u.prompt_tokens_details?.cached_tokens === 'number' ? u.prompt_tokens_details.cached_tokens : null,
  }
}

async function usoDelStream(body: ReadableStream<Uint8Array>): Promise<{ usage: Any; model: string | null }> {
  const reader = body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  let usage: Any = null
  let model: string | null = null
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const linea = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (!linea.startsWith('data:') || !linea.includes('"usage"')) continue
      try {
        const j = JSON.parse(linea.slice(5).trim())
        if (j.usage) usage = j.usage
        if (typeof j.model === 'string') model = j.model
      } catch { /* línea incompleta */ }
    }
  }
  return { usage, model }
}

function prepararCuerpo(texto: string): { cuerpo: string; modelo: string | null; stream: boolean } {
  const b = JSON.parse(texto)
  const modelo = typeof b.model === 'string' ? b.model : null
  b.usage = { ...(typeof b.usage === 'object' && b.usage ? b.usage : {}), include: true }
  if (modelo?.startsWith('anthropic/') && Array.isArray(b.messages) && !texto.includes('"cache_control"')) {
    const m0 = b.messages[0]
    if (m0?.role === 'system' && typeof m0.content === 'string' && m0.content.length >= MIN_CACHE) {
      m0.content = [{ type: 'text', text: m0.content, cache_control: { type: 'ephemeral' } }]
    }
  }
  return { cuerpo: JSON.stringify(b), modelo, stream: b.stream === true }
}

export async function fetchOpenRouter(uso: string, url: string, init: RequestInit = {}): Promise<Response> {
  let pedido = init
  let modelo: string | null = null
  let stream = false
  if (typeof init.body === 'string') {
    try {
      const p = prepararCuerpo(init.body)
      pedido = { ...init, body: p.cuerpo }
      modelo = p.modelo
      stream = p.stream
    } catch { /* cuerpo que no es JSON: va igual */ }
  }
  const t0 = Date.now()
  const res = await fetch(url, pedido)
  if (!res.ok || !res.body) return res
  try {
    if (stream) {
      const [paraQuienLlama, paraMedir] = res.body.tee()
      enSegundoPlano(usoDelStream(paraMedir).then(({ usage, model }) => {
        const m = desdeUsage(usage)
        if (m) registrarCosto(uso, model ?? modelo, m, Date.now() - t0)
      }))
      return new Response(paraQuienLlama, { status: res.status, statusText: res.statusText, headers: res.headers })
    }
    enSegundoPlano(res.clone().json().then((j: Any) => {
      const m = desdeUsage(j?.usage)
      if (m) registrarCosto(uso, typeof j?.model === 'string' ? j.model : modelo, m, Date.now() - t0)
    }))
  } catch { /* la medición no rompe la llamada */ }
  return res
}
