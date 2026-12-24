// Control estético antes de publicar (ver estetica-core.ts). Lo usa publicarContenido (botón y cron): si hay algo
// grave, no publica y deja el motivo en instagram_error, que le llega a Marco por Telegram.
// ESTETICA_CONTROL=no lo apaga; ESTETICA_IA=no deja solo las reglas fijas. Si la IA falla, decide solo con las reglas.
import { checkLlmGuard, logLlmCall } from './llm-guard.ts'
import { MODELO, RAZONAMIENTO_BAJO } from './modelos-ia.ts'
import { fetchOpenRouter } from './openrouter.ts'
import {
  ESTETICA_SYSTEM, imagenDeGrilla, leerRevisionEstetica, type PiezaEstetica, type ProblemaEstetico, reglasEsteticas,
} from './estetica-core.ts'

const FN = 'control-estetico'
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'

// deno-lint-ignore no-explicit-any
type Admin = any

export interface ResultadoEstetico {
  ok: boolean
  problemas: ProblemaEstetico[]
  ia: 'ok' | 'sin_imagen' | 'apagada' | 'fallo'
}

export async function controlEstetico(
  admin: Admin, c: PiezaEstetica & { titulo?: string | null; created_by?: string | null },
  resolverUrl: (u: string) => Promise<string>,
): Promise<ResultadoEstetico> {
  if (Deno.env.get('ESTETICA_CONTROL') === 'no') return { ok: true, problemas: [], ia: 'apagada' }
  const problemas = reglasEsteticas(c)
  const imagen = imagenDeGrilla(c)
  let ia: ResultadoEstetico['ia'] = 'sin_imagen'
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  if (Deno.env.get('ESTETICA_IA') === 'no' || !apiKey) ia = 'apagada'
  else if (imagen && !problemas.some((p) => p.tipo === 'portada')) {
    try {
      const url = await resolverUrl(imagen)
      const autor = c.created_by ?? null
      if (autor) {
        const guard = await checkLlmGuard(admin, autor, FN, 2000)
        if (!guard.ok) throw new Error(guard.error)
      }
      const res = await fetchOpenRouter(FN, OPENROUTER_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos',
        },
        body: JSON.stringify({
          model: MODELO.liviano,
          messages: [
            { role: 'system', content: ESTETICA_SYSTEM },
            {
              role: 'user', content: [
                { type: 'text', text: `Pieza: «${c.titulo ?? ''}» (${c.instagram_formato ?? 'publicación'}).` },
                { type: 'image_url', image_url: { url } },
              ],
            },
          ],
          max_tokens: 700, reasoning: RAZONAMIENTO_BAJO, response_format: { type: 'json_object' },
        }),
      })
      if (autor) logLlmCall(admin, autor, FN, 2000)
      if (!res.ok) throw new Error(`OpenRouter ${res.status}`)
      const d = await res.json() as { choices?: { message?: { content?: string } }[] }
      const leidos = leerRevisionEstetica(d.choices?.[0]?.message?.content)
      if (!leidos) throw new Error('respuesta sin JSON')
      problemas.push(...leidos)
      ia = 'ok'
    } catch (e) {
      console.warn(`[${FN}] la IA no pudo mirar la portada:`, e instanceof Error ? e.message : e)
      ia = 'fallo'
    }
  }
  return { ok: !problemas.some((p) => p.grave), problemas, ia }
}

/**
 * A las 18:00 AR (corrida de instagram-programados): mira lo que sale mañana y avisa a Marco lo que no pasaría el
 * control, para que lo corrija antes. avisar se recibe por parámetro (avisos.ts).
 */
export async function avisoEsteticaManana(
  admin: Admin, ahora: Date, resolverUrl: (u: string) => Promise<string>,
  // deno-lint-ignore no-explicit-any
  avisar: (a: any, o?: any) => Promise<unknown>, columnas: string,
  enHora: (d: Date) => { manana: string } | null,
): Promise<{ revisadas: number; con_problemas: number } | null> {
  const h = enHora(ahora)
  if (!h) return null
  const { data, error } = await admin.from('contenidos').select(columnas)
    .eq('categoria', 'instagram').eq('estado', 'aprobado').is('deleted_at', null).is('publicado_at', null)
    .eq('publicar_el', h.manana).limit(10)
  if (error) throw error
  let con = 0
  for (const c of (data ?? []) as (PiezaEstetica & { id: string; titulo: string | null; created_by: string | null })[]) {
    const r = await controlEstetico(admin, c, resolverUrl)
    if (r.ok) continue
    con++
    await avisar({
      tipo: 'aviso', formato: c.instagram_formato, id: c.id, titulo: c.titulo,
      estado: 'Mañana no saldría: no pasa el control estético.',
      lineas: r.problemas.filter((p) => p.grave).map((p) => `· ${p.detalle}`),
    }, { admin, sinCosto: true, esperaOk: true, botones: [[{ text: 'Sacar del calendario', callback_data: `pz_borr:${c.id}` }]] })
      .catch(() => null)
  }
  return { revisadas: (data ?? []).length, con_problemas: con }
}
