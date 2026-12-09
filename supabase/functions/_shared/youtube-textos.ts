// Lo que el Short necesita antes de subirlo a YouTube (07/12/2026): el texto pensado para el buscador
// (youtube-core.ts, con MODELO.liviano) y el video sin el cierre del logo (la fábrica de contenidos de la VPS lo
// corta: POST /sin-cierre). Si algo falla, sale como antes: el título de la pieza y el video con el cierre.
//   YOUTUBE_TEXTO_IA=no  apaga el texto con IA · YOUTUBE_SIN_CIERRE=no  sube el video con el cierre

import { fetchOpenRouter } from './openrouter.ts'
import { MODELO, RAZONAMIENTO_BAJO } from './modelos-ia.ts'
import { hashtagsDe, leerTextoYoutube, type TextoYoutube, textoYoutubeBasico, YOUTUBE_SYSTEM } from './youtube-core.ts'
import { subidaR2, urlPublicaR2 } from './r2.ts'
import { configR2 } from './r2-deno.ts'

// deno-lint-ignore no-explicit-any
type Admin = any

const OPENROUTER = 'https://openrouter.ai/api/v1'
const CONTENIDOS_DEFAULT = 'https://vps.marcorossi.com.ar/contenidos'
const BUCKET = 'contenidos-media'

const apagado = (v: string) => (Deno.env.get(v) ?? '').trim().toLowerCase() === 'no'

export async function textoParaYoutube(c: { titulo: string; cuerpo: string | null; hashtags: string | null }): Promise<TextoYoutube> {
  const basico = textoYoutubeBasico(c)
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  if (!apiKey || apagado('YOUTUBE_TEXTO_IA')) return basico
  try {
    const res = await fetchOpenRouter('youtube-textos', `${OPENROUTER}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'X-Title': 'MR Abogado youtube' },
      body: JSON.stringify({
        model: MODELO.liviano,
        messages: [
          { role: 'system', content: YOUTUBE_SYSTEM },
          { role: 'user', content: `Título de la pieza: ${c.titulo}\n\nTexto (Instagram):\n${(c.cuerpo ?? '').slice(0, 2500)}` },
        ],
        max_tokens: 800,
        reasoning: RAZONAMIENTO_BAJO,
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(25_000),
    })
    if (!res.ok) return basico
    const d = await res.json() as { choices?: { message?: { content?: string } }[] }
    return leerTextoYoutube(d.choices?.[0]?.message?.content ?? '', hashtagsDe(c.hashtags)) ?? basico
  } catch (e) {
    console.warn('[youtube] texto:', e instanceof Error ? e.message : e)
    return basico
  }
}

/** URL firmada del video sin el cierre del logo, o null para subir el original. */
export async function videoSinCierre(admin: Admin, id: string, videoFirmado: string): Promise<string | null> {
  if (apagado('YOUTUBE_SIN_CIERRE')) return null
  try {
    const ruta = `youtube/${id}.mp4`
    const r2 = configR2()
    const subirA = r2 ? await subidaR2(r2, ruta)
      : (await admin.storage.from(BUCKET).createSignedUploadUrl(ruta, { upsert: true })).data?.signedUrl
    if (!subirA) return null
    const base = (Deno.env.get('FABRICA_CONTENIDOS_URL') || CONTENIDOS_DEFAULT).replace(/\/$/, '')
    const r = await fetch(`${base}/sin-cierre`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${Deno.env.get('FABRICA_REELS_TOKEN') ?? ''}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: videoFirmado, subir_a: subirA }),
      signal: AbortSignal.timeout(60_000),
    })
    const j = await r.json().catch(() => ({})) as { recortado?: boolean; duracion?: number; error?: string; motivo?: string }
    if (!r.ok || !j.recortado) {
      console.log(`[youtube] ${id}: sale con el cierre (${j.error ?? j.motivo ?? r.status})`)
      return null
    }
    const listo = r2 ? urlPublicaR2(r2, ruta)
      : (await admin.storage.from(BUCKET).createSignedUrl(ruta, 6 * 3600)).data?.signedUrl ?? null
    if (listo) console.log(`[youtube] ${id}: sin el cierre (${j.duracion} s)`)
    return listo
  } catch (e) {
    console.warn('[youtube] sin cierre:', e instanceof Error ? e.message : e)
    return null
  }
}
