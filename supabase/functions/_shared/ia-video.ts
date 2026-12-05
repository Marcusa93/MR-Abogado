// Animar un dibujo con IA (imagen → video) por OpenRouter (POST /api/v1/videos, asíncrono: se pide, se consulta hasta
// que termina y se baja con la clave). Docs: https://openrouter.ai/docs/guides/overview/multimodal/video-generation
//
// Modelo por defecto: Veo 3.1 Lite de Google, 720p sin audio (la voz es de Daniela): US$ 0,03 por segundo, unos
// 18 centavos por clip de 6 s (precios del 01/12/2026, GET /api/v1/videos/models). Respaldo: Grok Imagine 1.5 Lite.

import { registrarCosto } from './openrouter.ts'
import { ESTILOS_VISUALES, esEstiloVisual } from './estilos-visuales.ts'

const API = 'https://openrouter.ai/api/v1/videos'
export const MODELO_ANIMAR = Deno.env.get('IA_VIDEO_MODELO') || 'google/veo-3.1-lite'

/** Lo que se le pide al modelo además de la escena: movimiento suave, mismo dibujo, sin texto. */
export const ESTILO_ANIMACION =
  'Animate this illustration with gentle, natural motion: subtle character movement, soft camera push-in, ' +
  'small ambient details (steam, light, paper, leaves). Keep the same flat illustrated style, colors and composition. ' +
  'No text, no letters, no new characters, no scene cuts.'

function cabeceras(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${Deno.env.get('OPENROUTER_API_KEY') ?? ''}`,
    'HTTP-Referer': 'https://app.marcorossi.com.ar',
    'X-Title': 'MR Abogado Contenidos',
  }
}

/** Pide la animación de una imagen (URL pública o firmada). Devuelve el id del trabajo. */
export async function iniciarAnimacion(
  imagenUrl: string, escena: string,
  opciones: {
    duracion?: number; modelo?: string; estiloVisual?: string
    /** Último cuadro (escenas 3D: el final del movimiento de cámara ya vestido). */
    ultimaImagen?: string
    /** Pedido completo en lugar de escena + estilo (escenas 3D: el movimiento de cámara planeado). */
    prompt?: string
  } = {},
): Promise<{ id: string } | { error: string }> {
  if (!Deno.env.get('OPENROUTER_API_KEY')) return { error: 'Falta OPENROUTER_API_KEY' }
  // Cada estilo se mueve a su manera (papel en stop-motion, plastilina, cómic con capas…).
  const estilo = esEstiloVisual(opciones.estiloVisual) ? ESTILOS_VISUALES[opciones.estiloVisual] : null
  const comoMoverse = estilo
    ? `Animate this illustration with ${estilo.animacion}. Keep exactly the same art style, colors and composition. No text, no letters, no new characters, no scene cuts.`
    : ESTILO_ANIMACION
  const res = await fetch(API, {
    method: 'POST',
    headers: cabeceras(),
    body: JSON.stringify({
      model: opciones.modelo ?? MODELO_ANIMAR,
      prompt: opciones.prompt ? opciones.prompt.slice(0, 1200) : `${escena.trim().slice(0, 500)}. ${comoMoverse}`,
      frame_images: [
        { type: 'image_url', image_url: { url: imagenUrl }, frame_type: 'first_frame' },
        ...(opciones.ultimaImagen ? [{ type: 'image_url', image_url: { url: opciones.ultimaImagen }, frame_type: 'last_frame' }] : []),
      ],
      aspect_ratio: '9:16',
      resolution: '720p',
      duration: opciones.duracion ?? 6,
      generate_audio: false,
    }),
    signal: AbortSignal.timeout(30_000),
  }).catch((e) => e as Error)
  if (res instanceof Error) return { error: res.message }
  const j = await res.json().catch(() => ({})) as { id?: string; error?: { message?: string } | string }
  if (!res.ok || !j.id) {
    const msg = typeof j.error === 'string' ? j.error : j.error?.message
    return { error: `OpenRouter ${res.status}: ${msg ?? 'sin id'}`.slice(0, 300) }
  }
  return { id: j.id }
}

export interface EstadoAnimacion {
  estado: 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled' | 'expired' | string
  costo?: number
  error?: string
}

/** Consulta un trabajo. Cuando termina, registra el costo en llm_costos. */
export async function estadoAnimacion(id: string, uso = 'animar-escena'): Promise<EstadoAnimacion> {
  const res = await fetch(`${API}/${encodeURIComponent(id)}`, { headers: cabeceras(), signal: AbortSignal.timeout(20_000) })
  const j = await res.json().catch(() => ({})) as {
    status?: string; usage?: { cost?: number }; error?: { message?: string } | string
  }
  if (!res.ok) return { estado: 'failed', error: `OpenRouter ${res.status}` }
  const estado = j.status ?? 'pending'
  if (estado === 'completed' && typeof j.usage?.cost === 'number') {
    registrarCosto(uso, MODELO_ANIMAR, { costo_usd: j.usage.cost })
  }
  const error = typeof j.error === 'string' ? j.error : j.error?.message
  return { estado, costo: j.usage?.cost, error }
}

/** Baja el video terminado (las URLs de OpenRouter piden la clave). */
export async function bajarAnimacion(id: string): Promise<Uint8Array | null> {
  const res = await fetch(`${API}/${encodeURIComponent(id)}/content?index=0`, {
    headers: cabeceras(), signal: AbortSignal.timeout(60_000),
  }).catch(() => null)
  if (!res?.ok) return null
  return new Uint8Array(await res.arrayBuffer())
}
