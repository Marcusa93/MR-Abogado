// ─── Clasificación de urgencia para notif SAE ────────────────────────────────
// Llama a Sonnet (desde el 20/12/2026; antes Haiku) con un prompt mínimo para determinar:
//   - prioridad: urgente | normal | info
//   - plazo_estimado_dias: int o null
//   - resumen: una sola línea para el feed
//
// De acá sale el tipo de acto que define el plazo: se paga Sonnet (~$0.002 por notif) para no errarle.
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

const SYSTEM_PROMPT = `Sos un asistente jurídico de Tucumán, Argentina. Clasificás notificaciones del portal SAE por urgencia e identificás el acto procesal que requieren.

Te indican de qué lado está el estudio (PARTE QUE REPRESENTAMOS). Usalo:
- Si somos la ACTORA: el traslado de la demanda y la contestación son de la contraria, no corren para nosotros (salvo traslado de una reconvención o de excepciones). "Apersona actor", "téngase por apersonado", "previo denuncie domicilio", "previo poder" son proveídos a nuestro escrito: tipo_acto "otro", sin plazo de traslado.
- Si somos la DEMANDADA: el traslado de la demanda sí corre para nosotros.
- El título es corto: no deduzcas un traslado solo porque aparece la palabra "demanda" o "decreto".
- En MEDIACIÓN no hay traslado de demanda ni plazos procesales del CPCC: tipo_acto null, salvo una audiencia con fecha.

Reglas de prioridad:
- "urgente": plazos perentorios <= 5 días hábiles (traslados de demanda, intimaciones de pago, audiencias dentro de 7 días, recursos a interponer, oposiciones).
- "normal": acción esperable pero sin urgencia inmediata (proveídos, decretos de trámite, ofrecimientos de prueba con plazo > 5 días).
- "info": puro registro, sin acción requerida (constancias, comprobantes, simples notificaciones de pase a despacho).

Tipo de acto (tipo_acto): identificá cuál de estos corresponde a lo que el estudio tiene que hacer.
Los días y el artículo NO los decidís vos: salen de la tabla validada del estudio (CPCyC Ley 9.531 y CPL Ley 6.204).
- traslado_demanda: hay que contestar la demanda.
- traslado_excepcion: hay que contestar defensas previas / excepciones.
- reconvencion: hay que contestar una reconvención.
- ofrecimiento_prueba: se abre o se intima el ofrecimiento de prueba.
- autenticidad_documentos: traslado de documentos para que se reconozca su autenticidad.
- recurso_reposicion: resolución contra la que corresponde revocatoria (reposición).
- apelacion: sentencia o resolución apelable que nos perjudica.
- expresar_agravios: se concedió nuestra apelación y hay que expresar agravios (fuero laboral).
- contestar_agravios: traslado de la expresión de agravios de la contraria.
- aclaratoria: sentencia con error material, concepto oscuro u omisión.
- queja: apelación denegada o declarada desierta.
- casacion: sentencia de Cámara recurrible en casación.
- intimacion_pago: sentencia monitoria / intimación de pago en ejecutivo (oposición de excepciones).
- cautelar: traslado vinculado a una medida cautelar.
- incidente: traslado de un incidente.
- informe: nos piden contestar un informe u oficio.
- citacion_aseguradora: notificación de demanda laboral donde corresponde citar a la aseguradora.
- agravamiento: traslado de ampliación por agravamiento de enfermedad (laboral).
- vista_traslado: traslado o vista genérica sin un acto más específico.
- otro: requiere algo pero no encaja en lo anterior.
Devolvé EXACTAMENTE este JSON, sin texto adicional:

{
  "prioridad": "urgente" | "normal" | "info",
  "plazo_estimado_dias": número entero de días hábiles | null,
  "resumen": "frase de hasta 90 caracteres describiendo qué requiere el abogado",
  "tipo_acto": uno de la lista anterior | null,
  "dias": null,
  "es_habiles": null,
  "base_legal": null,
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
        model: MODELO.equilibrado,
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
