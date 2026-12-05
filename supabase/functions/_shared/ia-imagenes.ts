// Imágenes con IA para las escenas: Cloudflare Workers AI (FLUX), con cupo gratis diario (10.000 "neuronas" por día,
// unas 60 imágenes verticales; investigación del 30/11/2026). Si no está configurado o falla, OpenRouter (Recraft para
// los dibujos, centavos). Si nada anda, devuelve null y la escena usa el fondo de la marca.
//
// Secrets: CLOUDFLARE_ACCOUNT_ID y CLOUDFLARE_AI_TOKEN (token de API con permiso "Workers AI").
// Modelos: @cf/black-forest-labs/flux-2-klein-4b (multipart, deja elegir tamaño: vertical 768x1344) y, si ese
// falla, @cf/black-forest-labs/flux-1-schnell (JSON, cuadrada 1024x1024: la VPS la centra sobre un fondo
// desenfocado de la misma imagen). Docs: https://developers.cloudflare.com/workers-ai/models/
//
// Cada imagen queda registrada en llm_costos (uso 'imagen-ia-cloudflare', costo 0 mientras esté dentro del cupo).

import { fetchOpenRouter, registrarCosto } from './openrouter.ts'
import { ESTILOS_VISUALES, esEstiloVisual } from './estilos-visuales.ts'

const KLEIN = '@cf/black-forest-labs/flux-2-klein-4b'
const SCHNELL = '@cf/black-forest-labs/flux-1-schnell'

export type EstiloImagen = 'foto' | 'ilustrado'

/** Lo que se agrega a cada pedido según el estilo. Siempre sin texto, logos ni caras reconocibles. */
export const ESTILOS_IMAGEN: Record<EstiloImagen, string> = {
  foto:
    'photorealistic editorial photo, natural light, shallow depth of field, no text, no letters, no logos, no watermarks, ' +
    'no recognizable faces, people seen from behind or out of focus if any',
  // El de los reels ilustrados que se ven en todos lados: dibujo plano, prolijo, con la paleta del estudio.
  ilustrado:
    'flat 2D vector illustration, clean simple shapes, soft gradients, storybook editorial style, cinematic lighting, ' +
    'color palette of deep navy blue (#0a1929), soft teal (#66accc) and warm amber accents, simple characters with ' +
    'minimal faces, vertical composition, no text, no letters, no numbers, no logos, no watermarks',
}
/** Compatibilidad. */
export const ESTILO_IMAGEN = ESTILOS_IMAGEN.foto

/** Con el token alcanza: el Account ID, si no está en CLOUDFLARE_ACCOUNT_ID, se averigua con el mismo token. */
export function cloudflareConfigurado(): boolean {
  return !!Deno.env.get('CLOUDFLARE_AI_TOKEN')
}

let cuentaCache: string | null = null

/** Account ID de Cloudflare: el secreto, o la primera cuenta que ve el token (GET /accounts). */
export async function cuentaCloudflare(): Promise<string | null> {
  const fija = Deno.env.get('CLOUDFLARE_ACCOUNT_ID')
  if (fija) return fija
  if (cuentaCache) return cuentaCache
  const token = Deno.env.get('CLOUDFLARE_AI_TOKEN')
  if (!token) return null
  try {
    const r = await fetch('https://api.cloudflare.com/client/v4/accounts?per_page=5', {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000),
    })
    const j = await r.json() as { result?: { id?: string }[] }
    cuentaCache = j.result?.[0]?.id ?? null
  } catch (e) {
    console.warn('[ia-imagenes] cuenta de Cloudflare:', e instanceof Error ? e.message : e)
  }
  return cuentaCache
}

/**
 * Respaldo por OpenRouter (ya pago) mientras Cloudflare no esté configurado, o si falla: Recraft para los dibujos
 * (unos US$ 0,01 por imagen) y Qwen Image para las fotos. API de imágenes: POST /api/v1/images.
 */
const OPENROUTER_IMAGENES = 'https://openrouter.ai/api/v1/images'
const MODELO_OPENROUTER: Record<EstiloImagen, string> = {
  ilustrado: 'recraft/recraft-v4.1-flash-v2',
  foto: 'qwen/qwen-image-2.1-turbo',
}

/** ¿Se pueden generar imágenes con IA? (Cloudflare, gratis, o OpenRouter, centavos). */
export function iaImagenesDisponible(): boolean {
  return cloudflareConfigurado() || !!Deno.env.get('OPENROUTER_API_KEY')
}

async function porOpenRouter(prompt: string, estilo: EstiloImagen): Promise<Uint8Array | null> {
  const key = Deno.env.get('OPENROUTER_API_KEY')
  if (!key) return null
  const res = await fetchOpenRouter(`imagen-ia-${estilo}`, OPENROUTER_IMAGENES, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${key}`,
      'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos',
    },
    body: JSON.stringify({ model: MODELO_OPENROUTER[estilo], prompt, aspect_ratio: '9:16', n: 1, response_format: 'b64_json' }),
    signal: AbortSignal.timeout(90_000),
  }).catch((e) => { console.warn('[ia-imagenes] openrouter:', e instanceof Error ? e.message : e); return null })
  if (!res) return null
  const texto = await res.text()
  if (!res.ok) { console.warn(`[ia-imagenes] openrouter ${res.status}: ${texto.slice(0, 200)}`); return null }
  try {
    const j = JSON.parse(texto) as { data?: { b64_json?: string; url?: string }[] }
    const item = j.data?.[0]
    if (item?.b64_json) return base64ABytes(item.b64_json)
    if (item?.url) {
      const r = await fetch(item.url, { signal: AbortSignal.timeout(30_000) })
      return r.ok ? new Uint8Array(await r.arrayBuffer()) : null
    }
  } catch { /* sin imagen */ }
  return null
}

function base64ABytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/^data:image\/\w+;base64,/, ''))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function correr(modelo: string, init: RequestInit): Promise<Uint8Array | null> {
  const cuenta = await cuentaCloudflare()
  const token = Deno.env.get('CLOUDFLARE_AI_TOKEN')
  if (!cuenta || !token) return null
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${cuenta}/ai/run/${modelo}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(45_000),
  })
  const texto = await res.text()
  if (!res.ok) {
    console.warn(`[ia-imagenes] ${modelo} ${res.status}: ${texto.slice(0, 200)}`)
    return null
  }
  try {
    const j = JSON.parse(texto) as { result?: { image?: string }; image?: string }
    const b64 = j.result?.image ?? j.image
    return b64 ? base64ABytes(b64) : null
  } catch {
    console.warn(`[ia-imagenes] ${modelo}: respuesta sin imagen`)
    return null
  }
}

/**
 * Genera una imagen (JPEG o PNG en bytes) para una escena. `prompt` en inglés, descriptivo y sin texto.
 * Devuelve null si Cloudflare no está configurado o no pudo.
 */
export async function generarImagenIA(
  prompt: string, estilo: EstiloImagen = 'foto', estiloVisual?: string,
): Promise<{ bytes: Uint8Array; modelo: string } | null> {
  // Ilustrado: el estilo de dibujo elegido (estilos-visuales.ts); si no viene, el plano de siempre.
  const sufijo = estilo === 'ilustrado' && esEstiloVisual(estiloVisual) ? ESTILOS_VISUALES[estiloVisual].imagen : ESTILOS_IMAGEN[estilo]
  const completo = `${sufijo}. ${prompt.trim().slice(0, 600)}`
  // IA_DIBUJOS=recraft: los dibujos salen de Recraft (más estilo editorial, centavos); Cloudflare queda de respaldo.
  if (estilo === 'ilustrado' && Deno.env.get('IA_DIBUJOS') === 'recraft') {
    const b = await porOpenRouter(completo, estilo)
    if (b) return { bytes: b, modelo: MODELO_OPENROUTER[estilo] }
  }
  if (!cloudflareConfigurado()) {
    const b = await porOpenRouter(completo, estilo)
    return b ? { bytes: b, modelo: MODELO_OPENROUTER[estilo] } : null
  }
  const t0 = Date.now()

  const form = new FormData()
  form.append('prompt', completo)
  form.append('width', '768')
  form.append('height', '1344')
  let bytes = await correr(KLEIN, { method: 'POST', body: form }).catch(() => null)
  let modelo = KLEIN
  if (!bytes) {
    bytes = await correr(SCHNELL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: completo, steps: 6 }),
    }).catch(() => null)
    modelo = SCHNELL
  }
  if (!bytes) {
    // Cloudflare no pudo (cupo del día agotado, caído): OpenRouter.
    const b = await porOpenRouter(completo, estilo)
    return b ? { bytes: b, modelo: MODELO_OPENROUTER[estilo] } : null
  }
  registrarCosto('imagen-ia-cloudflare', modelo, { costo_usd: 0 }, Date.now() - t0)
  return { bytes, modelo }
}

/**
 * Prueba de Cloudflare sola (sin el respaldo): genera un dibujo y dice con qué modelo salió. Para diagnosticar la
 * configuración (reels-fabrica action 'verificar_cloudflare').
 */
export async function probarCloudflare(prompt: string): Promise<{ ok: boolean; cuenta: boolean; modelo?: string; bytes?: number; error?: string }> {
  const cuenta = await cuentaCloudflare()
  if (!cuenta) return { ok: false, cuenta: false, error: 'El token no ve ninguna cuenta (o falta CLOUDFLARE_AI_TOKEN)' }
  const completo = `${ESTILOS_IMAGEN.ilustrado}. ${prompt}`
  const form = new FormData()
  form.append('prompt', completo)
  form.append('width', '768')
  form.append('height', '1344')
  const klein = await correr(KLEIN, { method: 'POST', body: form }).catch(() => null)
  if (klein) return { ok: true, cuenta: true, modelo: KLEIN, bytes: klein.length }
  const schnell = await correr(SCHNELL, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: completo, steps: 6 }),
  }).catch(() => null)
  if (schnell) return { ok: true, cuenta: true, modelo: SCHNELL, bytes: schnell.length }
  return { ok: false, cuenta: true, error: 'Cloudflare no generó la imagen (ver el registro de la función)' }
}

/** Tipo de imagen por la firma de los primeros bytes. */
export function tipoImagen(bytes: Uint8Array): { mime: string; ext: string } {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return { mime: 'image/png', ext: 'png' }
  if (bytes[0] === 0x52 && bytes[1] === 0x49) return { mime: 'image/webp', ext: 'webp' }
  return { mime: 'image/jpeg', ext: 'jpg' }
}

/** Modelo que viste los cuadros grises de Blender (imagen → imagen, respeta la composición). */
export const MODELO_VESTIR = Deno.env.get('IA_VESTIR_MODELO') || 'google/gemini-3.1-flash-image'

/**
 * Viste un render gris (escena 3D de guía) con el estilo pedido sin mover nada: `imagenes` son URLs (la primera es el
 * render; la segunda, opcional, un cuadro ya vestido de la misma toma para que coincidan materiales y luz).
 * Devuelve los bytes o null. Chat completions con salida de imagen (docs de OpenRouter, "Image generation").
 */
export async function vestirImagen(imagenes: string[], prompt: string, uso = 'vestir-escena3d'): Promise<Uint8Array | null> {
  const key = Deno.env.get('OPENROUTER_API_KEY')
  if (!key || !imagenes.length) return null
  const res = await fetchOpenRouter(uso, 'https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${key}`,
      'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos',
    },
    body: JSON.stringify({
      model: MODELO_VESTIR,
      modalities: ['image', 'text'],
      image_config: { aspect_ratio: '9:16' },
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          ...imagenes.slice(0, 2).map((url) => ({ type: 'image_url', image_url: { url } })),
        ],
      }],
    }),
    signal: AbortSignal.timeout(120_000),
  }).catch((e) => { console.warn('[ia-imagenes] vestir:', e instanceof Error ? e.message : e); return null })
  if (!res) return null
  const texto = await res.text()
  if (!res.ok) { console.warn(`[ia-imagenes] vestir ${res.status}: ${texto.slice(0, 200)}`); return null }
  try {
    const j = JSON.parse(texto) as { choices?: { message?: { images?: { image_url?: { url?: string } }[] } }[] }
    const url = j.choices?.[0]?.message?.images?.[0]?.image_url?.url
    if (!url) return null
    if (url.startsWith('data:')) return base64ABytes(url)
    const r = await fetch(url, { signal: AbortSignal.timeout(30_000) })
    return r.ok ? new Uint8Array(await r.arrayBuffer()) : null
  } catch { return null }
}
