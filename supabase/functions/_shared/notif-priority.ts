// ─── Clasificación de urgencia para notif SAE ────────────────────────────────
// Llama a Claude Haiku con un prompt mínimo para determinar:
//   - prioridad: urgente | normal | info
//   - plazo_estimado_dias: int o null
//   - resumen: una sola línea para el feed
//
// Diseñado para ser barato (~$0.0001 por notif) y rápido (~1-2s con Haiku).
// Si falla, devuelve null y el caller deja la notif sin clasificar.

import { MODELO, RAZONAMIENTO_BAJO } from './modelos-ia.ts'
import { fetchOpenRouter } from './openrouter.ts'

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'

export interface PriorityClassification {
  prioridad: 'urgente' | 'normal' | 'info'
  plazo_estimado_dias: number | null
  resumen: string
  tipo_acto: string | null
  dias: number | null
  es_habiles: boolean | null
  base_legal: string | null
  confianza: 'alta' | 'media' | 'baja'
}

const SYSTEM_PROMPT = `Sos un asistente jurídico de Tucumán, Argentina. Clasificás notificaciones del portal SAE por urgencia y calculás plazos procesales.

Te indican de qué lado está el estudio (PARTE QUE REPRESENTAMOS). Usalo:
- Si somos la ACTORA: el traslado de la demanda y la contestación son de la contraria, no corren para nosotros (salvo traslado de una reconvención o de excepciones). "Apersona actor", "téngase por apersonado", "previo denuncie domicilio", "previo poder" son proveídos a nuestro escrito: tipo_acto "otro", sin plazo de traslado.
- Si somos la DEMANDADA: el traslado de la demanda sí corre para nosotros.
- El título es corto: no deduzcas un traslado solo porque aparece la palabra "demanda" o "decreto".
- En MEDIACIÓN no hay traslado de demanda ni plazos procesales del CPCC: tipo_acto null, salvo una audiencia con fecha.

Reglas de prioridad:
- "urgente": plazos perentorios <= 5 días hábiles (traslados de demanda, intimaciones de pago, audiencias dentro de 7 días, recursos a interponer, oposiciones).
- "normal": acción esperable pero sin urgencia inmediata (proveídos, decretos de trámite, ofrecimientos de prueba con plazo > 5 días).
- "info": puro registro, sin acción requerida (constancias, comprobantes, simples notificaciones de pase a despacho).

Plazos procesales comunes:

CIVIL / FAMILIA (CPCC Tucumán, Ley 6176):
- Traslado de demanda: 15 días hábiles (art. 362 Ley 6176)
- Traslado de excepción: 5 días hábiles (art. 392 Ley 6176)
- Intimación de pago (ejecutivo): 5 días hábiles (art. 553 Ley 6176)
- Reposición/oposición: 3 días hábiles (art. 273 Ley 6176)
- Apelación: 5 días hábiles (art. 278 Ley 6176)
- Ofrecimiento de prueba: 10 días hábiles (art. 442 Ley 6176)
- Respuesta a cautelar: 5 días hábiles (art. 208 Ley 6176)

LABORAL (Cód. Proc. Laboral Tucumán, Ley 7816):
- Traslado de demanda: 10 días hábiles (art. 61 Ley 7816)
- Apelación: 5 días hábiles (art. 105 Ley 7816)
- Reposición: 3 días hábiles (art. 100 Ley 7816)
- Respuesta a cautelar: 5 días hábiles

Devolvé EXACTAMENTE este JSON, sin texto adicional:

{
  "prioridad": "urgente" | "normal" | "info",
  "plazo_estimado_dias": número entero de días hábiles | null,
  "resumen": "frase de hasta 90 caracteres describiendo qué requiere el abogado",
  "tipo_acto": "traslado_demanda" | "traslado_excepcion" | "intimacion_pago" | "citacion_audiencia" | "ofrecimiento_prueba" | "recurso_reposicion" | "apelacion" | "oposicion" | "cautelar" | "otro" | null,
  "dias": número entero del plazo | null,
  "es_habiles": true | false | null,
  "base_legal": "artículo y norma" | null,
  "confianza": "alta" | "media" | "baja"
}

Reglas para tipo_acto y confianza:
- "alta": el tipo de acto y plazo son inequívocos en el texto.
- "media": razonablemente inferible pero el texto no lo confirma explícitamente.
- "baja": no identificable con certeza. En este caso tipo_acto = null, dias = null.
- Si no hay plazo procesal (casos "info"), tipo_acto = null, dias = null, es_habiles = null, confianza = "baja".

Sé conservador con "urgente": solo cuando el texto sugiere plazo perentorio claramente <= 5 días hábiles. Cuando dudes, marcá "normal".`

interface NotifInput {
  tipo: string | null
  titulo: string | null
  caratula: string | null
  fuero: string | null
  oficina: string | null
  parte?: string | null
  parte_detalle?: string | null
  parte_confirmada?: boolean
}

export async function classifyNotifPriority(
  notif: NotifInput,
  timeoutMs = 8000,
): Promise<PriorityClassification | null> {
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  if (!apiKey) {
    console.warn('classifyNotifPriority: OPENROUTER_API_KEY not set')
    return null
  }

  const userPrompt = [
    notif.tipo && `TIPO: ${notif.tipo}`,
    notif.titulo && `TÍTULO: ${notif.titulo}`,
    notif.caratula && `CARÁTULA: ${notif.caratula}`,
    notif.fuero && `FUERO: ${notif.fuero}`,
    notif.oficina && `OFICINA: ${notif.oficina}`,
    `PARTE QUE REPRESENTAMOS: ${notif.parte ? `${notif.parte.toUpperCase()}${notif.parte_detalle ? ` (${notif.parte_detalle})` : ''}${notif.parte_confirmada ? '' : ' — inferido, no confirmado'}` : 'sin dato'}`,
  ].filter(Boolean).join('\n')

  if (!userPrompt) return null

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetchOpenRouter('notif-priority', OPENROUTER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://app.marcorossi.com.ar',
        'X-Title': 'MR Abogado System',
      },
      body: JSON.stringify({
        model: MODELO.liviano,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.1,
        max_tokens: 800, reasoning: RAZONAMIENTO_BAJO,
      }),
      signal: controller.signal,
    })

    if (!res.ok) {
      console.warn('classifyNotifPriority HTTP', res.status, await res.text().catch(() => ''))
      return null
    }
    const data = await res.json()
    const content = data?.choices?.[0]?.message?.content
    if (!content) return null

    const parsed = JSON.parse(content) as Partial<PriorityClassification>
    if (!parsed.prioridad || !['urgente', 'normal', 'info'].includes(parsed.prioridad)) return null

    // El estudio es la actora (confirmado): un traslado de demanda no corre para nosotros
    const titulo = `${notif.titulo ?? ''} ${notif.tipo ?? ''}`
    const descartar = (notif.parte === 'actora' && notif.parte_confirmada && parsed.tipo_acto === 'traslado_demanda' && !/reconven|excepci/i.test(titulo))
      || (/mediaci/i.test(`${notif.fuero ?? ''} ${notif.oficina ?? ''}`) && parsed.tipo_acto === 'traslado_demanda')
    if (descartar) { parsed.tipo_acto = 'otro'; parsed.dias = null as unknown as number; parsed.confianza = 'baja' }

    return {
      prioridad: parsed.prioridad as 'urgente' | 'normal' | 'info',
      plazo_estimado_dias: typeof parsed.plazo_estimado_dias === 'number'
        ? parsed.plazo_estimado_dias
        : null,
      resumen: typeof parsed.resumen === 'string' ? parsed.resumen.slice(0, 200) : '',
      tipo_acto: typeof parsed.tipo_acto === 'string' ? parsed.tipo_acto : null,
      dias: typeof parsed.dias === 'number' && parsed.dias > 0 ? Math.round(parsed.dias) : null,
      es_habiles: typeof parsed.es_habiles === 'boolean' ? parsed.es_habiles : null,
      base_legal: typeof parsed.base_legal === 'string' ? parsed.base_legal.slice(0, 100) : null,
      confianza: parsed.confianza === 'alta' || parsed.confianza === 'media' ? parsed.confianza : 'baja',
    }
  } catch (e) {
    console.warn('classifyNotifPriority failed:', e instanceof Error ? e.message : 'unknown')
    return null
  } finally {
    clearTimeout(timeout)
  }
}
