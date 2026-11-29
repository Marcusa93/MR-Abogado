// Genera un escrito judicial a partir del contexto del expediente y las
// actuaciones CLAVES (nunca el historial completo). Devuelve JSON estructurado
// que el cliente renderiza con la plantilla pixel-perfect (logo, Times New
// Roman, sangrías).
//
// Body:
// {
//   expediente_id: string,
//   tipo: string,                          // libre, definido por el usuario
//   titulo?: string,                       // si no, lo decide la IA
//   instrucciones?: string,                // prompt extra del abogado
//   template_id?: string | null,           // plantilla del usuario (futuro)
// }
//
// Returns: { escrito_id, contenido, modelo, registro_tonal, claves_usadas }

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { checkLlmGuard, logLlmCall } from '../_shared/llm-guard.ts'
import { modeloParaEscrito, leerUso, sumarUso, nombreModelo, type Calidad, type UsoLlm } from '../_shared/modelos-ia.ts'
import { fetchOpenRouter } from '../_shared/openrouter.ts'

const FUNCTION_NAME = 'escritos-generate'
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
const OPENROUTER_EMBEDDINGS_URL = 'https://openrouter.ai/api/v1/embeddings'
const EMBEDDING_MODEL = 'openai/text-embedding-3-small'

// Umbrales calibrados sobre text-embedding-3-small (cosine similarity)
const RAG_STRONG_THRESHOLD = 0.42
const RAG_WEAK_THRESHOLD = 0.2
const RAG_STRONG_TOPK = 3
const RAG_WEAK_TOPK = 2
const RAG_MATCH_COUNT = 8           // top-N que pide la RPC antes del filtro de score
const RAG_MAX_PINNED_CHUNKS = 30    // sanity cap: si un user fija un doc gigante, no exploda el prompt

// Tipos que son providencias del juzgado (vs. escritos de la contraparte)
const RESPONDIBLE_TYPES_EDGE = new Set([
  'decreto', 'traslado', 'intimacion', 'cedula', 'sentencia',
  'providencia', 'resolucion', 'auto', 'despacho',
])

// Mismas reglas que tab-actuaciones-claves.tsx
const KEY_TYPES = new Set([
  'sentencia', 'audiencia', 'intimacion', 'embargo',
  'traslado', 'decreto', 'cedula',
])

// Tipos que ameritan registro retórico/suspicaz (interpretan o trabajan prueba)
const TIPOS_RETORICOS = new Set([
  'alegato',
  'contestacion', 'contestacion_demanda', 'contesta_demanda', 'contesta_traslado_sustancial',
  'recurso', 'recurso_apelacion', 'recurso_reposicion', 'recurso_revocatoria', 'recurso_nulidad', 'recurso_casacion',
  'expresa_agravios', 'memorial',
  'demanda',
])

function isTipoRetorico(tipo: string): boolean {
  const norm = tipo.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '_')
  if (TIPOS_RETORICOS.has(norm)) return true
  // heurística: contiene "alegato", "recurso", "contesta", "expresa agravios", "memorial"
  return /alegato|recurso|contesta|agravios|memorial|apela|nulidad/i.test(tipo)
}

function getMaxTokens(tipo: string, esIdea: boolean): number {
  if (esIdea) return 4500
  const t = tipo.toLowerCase()
  if (/demanda|contestaci[oó]n\s+(de\s+)?demanda|alegato|recurso\s+de\s+apelaci[oó]n|expresi[oó]n\s+de\s+agravios|memorial/.test(t)) return 6000
  if (/contestaci[oó]n|recurso|ofrecimiento\s+de\s+prueba|ofrece\s+prueba/.test(t)) return 4000
  if (/pronto\s+despacho|oficio|libramiento|adjunta|acompa[ñn]a|constituye|denuncia|toma\s+vista|bono\s+de\s+movilidad|solicita/.test(t)) return 1200
  return 3500
}

// ── Skill legal (adaptado de anthropics/skills, traducido y filtrado) ──
// Aporta disciplina de redacción jurídica, sin anglocentrismos.
const SKILL_LEGAL = `# Disciplina de redacción jurídica

- Precisión por sobre elegancia: cada afirmación debe ser sostenible con el material aportado.
- No inventar hechos, fechas, partes ni citas legales. Si un dato falta, omitirlo o referirlo como "según se desprende de las actuaciones".
- Citar normas y jurisprudencia con cuidado: solo si surgen del expediente o son notorias (CCyCN, CPCCN, leyes provinciales). En caso de duda, NO citar.
- Distinguir entre hechos (con respaldo en la prueba) e interpretaciones (presentadas como argumentos).
- La estructura de secciones varía según el tipo. No agregar HECHOS ni DERECHO salvo que el tipo lo exija. Ver reglas en el Formato de salida.
- Tono formal pero claro. No abusar del latinismo ni de circunloquios vacíos.
- No usar muletillas evidentes de IA ("en conclusión", "es importante destacar que", "como abogado").`

const ARGENTINA_OVERRIDE = `# Estilo procesal argentino

- Tratamiento: "V.S." (Vuestra Señoría) o "Sr. Juez/Sra. Jueza". Nunca "Su Señoría" suelto.
- Vocabulario procesal AR: traslado, contestar, oponer excepciones, ofrecer prueba, agraviar, expresar agravios, alegar, pronto despacho, escrito en sustento, manifestar.
- Citas: Código Civil y Comercial de la Nación (CCyCN), Código Procesal Civil y Comercial de la Nación (CPCCN) o el provincial que corresponda. Leyes laborales: LCT, LRT.
- NO usar inglés ni anglicismos: nada de "motion", "discovery", "hereinafter".
- NO usar el formato "el suscripto" salvo en contextos muy formales — preferir primera persona como apoderado ("vengo a", "manifiesto", "solicito").
- Cuando se cite a la contraparte, mantener distancia retórica: "la parte contraria", "la actora/demandada", "la accionante", evitando nombres propios salvo necesidad.`

interface RegistroSpec {
  nombre: 'retorico' | 'procesal'
  instrucciones: string
}

const REGISTRO_RETORICO: RegistroSpec = {
  nombre: 'retorico',
  instrucciones: `# Registro tonal: RETÓRICO / SUSPICAZ

Este es un escrito que interpreta o trabaja prueba. Debe persuadir, no solo informar.

- Frases con subordinadas y conectores adversativos: "no obstante", "sin perjuicio de lo expuesto", "aun cuando", "siendo que", "antes bien".
- Lectura crítica de la prueba contraria: señalar lo que la otra parte omite, silencia o contradice. NO afirmar inverosimilitud con crudeza — insinuarla con sintaxis y elección de verbos ("la accionante pretende sostener que…", "se limita a invocar, sin acreditar…", "soslaya, no por azar, que…").
- Coherencia interna: cada párrafo debe encadenar con el anterior. Usar progresión: hecho → consecuencia jurídica → conclusión que favorece a mi parte.
- Sutileza: la suspicacia se construye con la elección léxica y la cadencia, no con adjetivos hostiles ("temerario", "malicioso") salvo si corresponde procesalmente.
- Ejemplos de registro deseado:
  · "Llama la atención que, frente a la contundencia del traslado de fs. tantas, la contraria haya optado por un silencio que no por elocuente resulta menos revelador."
  · "Aun cuando se admitiera, por vía de mera hipótesis, la versión que ensaya la actora, los propios hechos por ella narrados conducen ineludiblemente a la conclusión inversa."

NUNCA inventar hechos para sostener la retórica. La suspicacia debe anclarse en lo que SÍ está en las claves del expediente.`,
}

const REGISTRO_PROCESAL: RegistroSpec = {
  nombre: 'procesal',
  instrucciones: `# Registro tonal: PROCESAL / SECO

Este es un escrito de trámite. Debe ser claro, directo, sin retórica.

- Frases cortas, una idea por oración.
- Sin adjetivos persuasivos, sin conectores adversativos elaborados.
- Ir directo al pedido. Fundar lo necesario y nada más.
- Ejemplos: "Vengo a solicitar pronto despacho de la causa.", "Acompaño escrito de ofrecimiento de prueba.", "Solicito se libre oficio a la entidad bancaria indicada."`,
}

// Contexto procesal específico por fuero — se inyecta en el system prompt
// para guiar vocabulario, citas y estructura canónica de cada fuero.
function getFueroCtx(fuero: string | null): string {
  if (!fuero) return ''
  const f = fuero.toLowerCase()
  if (/laboral|trabajo/.test(f)) return `
# Fuero laboral — Tucumán
- Destinatario: "Sr./Sra. Juez/a del Trabajo de la Xª Nominación" o "Excma. Cámara del Trabajo".
- Citar LCT (Ley 20.744), LRT (Ley 24.557), CCT aplicable. Indemnización: art. 245 LCT.
- Contestación de demanda: negar cada hecho en forma circunstanciada (art. 65 CPCC Tucumán).
- Liquidar diferencias salariales, SAC, vacaciones, horas extra con rubros itemizados.
- Prescripción: 2 años desde extinción del vínculo (art. 256 LCT).`
  if (/civil|comercial/.test(f)) return `
# Fuero civil y comercial — Tucumán
- Aplicar CPCC de Tucumán (Ley 6.176) y CCyCN.
- Destinatario: "Sr./Sra. Juez/a de Primera Instancia en lo Civil y Comercial de la Xª Nominación".
- Prescripción genérica: 5 años (art. 2560 CCyCN); verificar la específica según pretensión.`
  if (/familia|sucesi/.test(f)) return `
# Fuero de familia — Tucumán
- Tono no adversarial salvo en litigios explícitos.
- Citar interés superior del niño (Ley 26.061, art. 3) cuando hay menores involucrados.
- Destinatario: "Excma. Cámara de Familia y Sucesiones" o "Sr./Sra. Juez/a de Familia".`
  if (/previsional|seguridad\s+social|jubil|pensi[oó]n/.test(f)) return `
# Fuero previsional / seguridad social
- Citar Ley 24.241 (SIJP), Ley 26.417 (movilidad), Ley 27.426.
- Demandado habitual: ANSES. Tribunal federal.
- Prescripción: 2 años (art. 82 Ley 18.037 por analogía); verificar según caso.`
  return ''
}

const OUTPUT_SCHEMA = `# Formato de salida (OBLIGATORIO)

Devolvé EXCLUSIVAMENTE un objeto JSON válido con esta forma (sin markdown, sin backticks, sin texto antes ni después):

{
  "titulo": "string en MAYÚSCULAS, ej: \\"SOLICITA EMBARGO PREVENTIVO POR HONORARIOS\\"",
  "encabezado_juez": "string, ej: \\"SR. JUEZ DE PRIMERA INSTANCIA EN LO CIVIL Y COMERCIAL DE LA Xª NOMINACIÓN\\"",
  "caratula": "string, la carátula del expediente tal como viene",
  "presentacion": "string — fórmula de apertura que indica el carácter del abogado. El nombre y datos profesionales ya están en el encabezado. Ej: \\"En mi carácter de apoderado de la parte actora, a V.S. respetuosamente digo:\\" / \\"Por mi propio derecho, a V.S. respetuosamente digo:\\" / \\"En mi carácter de apoderado del demandado, a V.S. respetuosamente digo:\\"",
  "secciones": [
    {
      "titulo": "OBJETO" | "PERSONERÍA" | "HECHOS" | "DERECHO" | "PRUEBA" | "PETITORIO" | "AGRAVIOS" | etc — en MAYÚSCULAS,
      "parrafos": ["string", "string", ...]
    }
  ],
  "citas": [
    { "chunk_id": 12345, "cita_texto": "fragmento textual del chunk que usaste" }
  ]
}

## Reglas de secciones — elegí SOLO las que corresponden al tipo de escrito

OBLIGATORIAS en todo escrito:
- "OBJETO": propósito y contenido principal. Siempre es la primera sección (o la segunda si hay PERSONERÍA).
- "PETITORIO": peticiones concretas al juez. Siempre la última sección.

CONDICIONALES — incluir SOLO cuando el tipo lo exige:
- "PERSONERÍA": ÚNICAMENTE en el primer escrito de apersonamiento del abogado en la causa. Si el expediente ya tiene actuaciones del mismo letrado, NO incluir.
- "HECHOS": SOLO en demanda, contestación de demanda, y escritos que requieren relato fáctico extenso. NO en pronto despacho, embargo, oficio, contestación de traslado corta, recursos simples.
- "DERECHO": SOLO junto con HECHOS o cuando el escrito requiere fundamento normativo extenso. NO en trámites.
- "PRUEBA": cuando se ofrece o produce prueba.
- "AGRAVIOS": en recursos de apelación (reemplaza a HECHOS/DERECHO).
- Otras que el tipo canónico argentino requiera.

## Estructura típica por tipo (guía, adaptarla al caso concreto)
- Pronto despacho / oficio / libramiento / escrito de trámite:  OBJETO → PETITORIO
- Embargo preventivo / medida cautelar:                         OBJETO → PETITORIO
- Contestación de traslado (corta):                             OBJETO → PETITORIO
- Recurso de apelación:                                         OBJETO → AGRAVIOS → PETITORIO
- Demanda / contestación de demanda completa:                   OBJETO → HECHOS → DERECHO → PRUEBA → PETITORIO
- Primer escrito de apersonamiento:                             PERSONERÍA → OBJETO → PETITORIO
- Regulación de honorarios:                                     OBJETO → PETITORIO

## Reglas del JSON
- Cada "parrafos" es un array de strings sin saltos de línea internos. El renderer agrega sangría.
- NO incluyas el bloque del abogado (nombre, matrícula, domicilio) en secciones ni en "presentacion" — lo arma el renderer con los datos del perfil.
- NO uses markdown dentro de los strings (nada de **negrita**, *cursiva*, listas con guiones).
- Los párrafos del "PETITORIO" deben ser ítems numerados en romano: "I. Que se tenga por presentado el presente escrito.", "II. Que se libre oficio a...", etc. Cada ítem es un string separado en el array "parrafos".

## Reglas para "citas"
- Si la sección "Normativa disponible" trae chunks, USALOS. Cada chunk citado va en "citas" con su chunk_id numérico exacto.
- "cita_texto" es el fragmento literal o casi-literal del chunk (máx 250 caracteres).
- SOLO usá chunk_id que aparezcan en la sección "Normativa disponible". No inventes números.
- Si no hay normativa o no necesitás citar, devolvé "citas": [].`

interface Profile {
  nombre: string | null
  apellido: string | null
  matricula: string | null
  matricula_libro: string | null
  matricula_folio: string | null
  domicilio_legal: string | null
  telefono: string | null
  email: string | null
  casillero_notif: string | null
  cuit: string | null
}

interface ExpedienteRow {
  id: string
  numero: string | null
  caratula: string | null
  numero_sae: string | null
  fuero: string | null
  estado_interno: string | null
  observaciones: string | null
  ai_brief: string | null
  estrategia_redaccion?: string | null
  cliente: { nombre: string | null; apellido: string | null } | { nombre: string | null; apellido: string | null }[] | null
}

interface MovementRow {
  id: string
  fecha: string
  titulo: string
  tipo_movimiento: string
  is_key: boolean | null
  ai_summary: string | null
  ai_suggested_action: { titulo?: string; descripcion?: string } | null
  ai_extracted: {
    partes?: string[]
    fechas?: { tipo: string; fecha_iso: string; descripcion: string }[]
    plazos?: { dias: number; habiles: boolean; vence_aprox: string | null; descripcion: string }[]
  } | null
}

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

function filterClaves(movements: MovementRow[]): MovementRow[] {
  return movements.filter(m => {
    if (m.is_key === true) return true
    if (m.is_key === false) return false
    return KEY_TYPES.has(m.tipo_movimiento) || Boolean(m.ai_suggested_action)
  })
}

// ── RAG: recuperación de normativa ─────────────────────────────────────────

interface NormativaChunk {
  chunk_id: number
  documento_id: string
  contenido: string
  metadata: Record<string, unknown>
  score: number
  was_pinned: boolean
}

async function createQueryEmbedding(input: string, apiKey: string): Promise<number[] | null> {
  try {
    const res = await fetchOpenRouter('escritos-generate', OPENROUTER_EMBEDDINGS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://app.marcorossi.com.ar',
        'X-Title': 'MR Abogado Escritos RAG',
      },
      body: JSON.stringify({ model: EMBEDDING_MODEL, input }),
    })
    if (!res.ok) {
      console.error('[escritos-generate] embeddings error', res.status, await res.text().catch(() => ''))
      return null
    }
    const payload = await res.json() as { data?: { embedding?: number[] }[] }
    return payload.data?.[0]?.embedding ?? null
  } catch (e) {
    console.error('[escritos-generate] embeddings throw', e)
    return null
  }
}

function selectRelevantMatches(matches: NormativaChunk[]): NormativaChunk[] {
  const strong = matches.filter(m => m.score >= RAG_STRONG_THRESHOLD)
  if (strong.length > 0) return strong.slice(0, RAG_STRONG_TOPK)
  const fallback = matches.filter(m => m.score >= RAG_WEAK_THRESHOLD)
  return fallback.slice(0, RAG_WEAK_TOPK)
}

interface RagBundle {
  pinned: NormativaChunk[]
  retrieved: NormativaChunk[]
}

async function getRelevantNormativa(
  serviceClient: ReturnType<typeof createClient>,
  expedienteId: string | null,
  userId: string,
  query: string,
  apiKey: string,
): Promise<RagBundle> {
  // 1) Documentos fijados al expediente (solo si hay expediente)
  const { data: pinned, error: pinnedErr } = expedienteId
    ? await serviceClient
        .from('expediente_normativa')
        .select('documento_id')
        .eq('expediente_id', expedienteId)
    : { data: [], error: null }
  if (pinnedErr) {
    console.error('[escritos-generate] pinned docs error', pinnedErr)
  }
  const pinnedDocIds = (pinned ?? []).map(p => (p as { documento_id: string }).documento_id)

  // 2) Chunks de los documentos fijados (sin retrieval, van todos sí o sí)
  let pinnedChunks: NormativaChunk[] = []
  if (pinnedDocIds.length > 0) {
    const { data: rows, error: chunksErr } = await serviceClient
      .from('normativa_chunks')
      .select('id, documento_id, contenido, metadata')
      .in('documento_id', pinnedDocIds)
      .order('documento_id')
      .order('orden')
      .limit(RAG_MAX_PINNED_CHUNKS)
    if (chunksErr) {
      console.error('[escritos-generate] pinned chunks error', chunksErr)
    } else {
      pinnedChunks = (rows ?? []).map(r => {
        const row = r as { id: number; documento_id: string; contenido: string; metadata: Record<string, unknown> }
        return {
          chunk_id: row.id,
          documento_id: row.documento_id,
          contenido: row.contenido,
          metadata: row.metadata ?? {},
          score: 1,
          was_pinned: true,
        }
      })
    }
  }

  // 3) Retrieval por similarity sobre el resto del corpus
  let retrievedChunks: NormativaChunk[] = []
  const embedding = await createQueryEmbedding(query, apiKey)
  if (embedding) {
    const { data: matches, error: matchErr } = await serviceClient.rpc('match_normativa_chunks', {
      query_embedding: embedding,
      filter_user_id: userId,
      match_count: RAG_MATCH_COUNT,
      exclude_documento_ids: pinnedDocIds,
    })
    if (matchErr) {
      console.error('[escritos-generate] match_normativa_chunks error', matchErr)
    } else {
      const all = (matches ?? []).map(m => {
        const row = m as { chunk_id: number; documento_id: string; contenido: string; metadata: Record<string, unknown>; score: number }
        return {
          chunk_id: row.chunk_id,
          documento_id: row.documento_id,
          contenido: row.contenido,
          metadata: row.metadata ?? {},
          score: row.score,
          was_pinned: false,
        }
      })
      retrievedChunks = selectRelevantMatches(all)
    }
  }

  return { pinned: pinnedChunks, retrieved: retrievedChunks }
}

// ── RAG: recuperación de jurisprudencia ────────────────────────────────────

interface JurisprudenciaChunk {
  chunk_id: number
  documento_id: string
  contenido: string
  metadata: Record<string, unknown>
  score: number
  was_pinned: boolean
}

interface JurisRagBundle {
  pinned: JurisprudenciaChunk[]
  retrieved: JurisprudenciaChunk[]
}

async function getRelevantJurisprudencia(
  serviceClient: ReturnType<typeof createClient>,
  expedienteId: string | null,
  userId: string,
  query: string,
  apiKey: string,
): Promise<JurisRagBundle> {
  // 1) Fallos fijados al expediente (solo si hay expediente)
  const { data: pinned, error: pinnedErr } = expedienteId
    ? await serviceClient
        .from('expediente_jurisprudencia')
        .select('documento_id')
        .eq('expediente_id', expedienteId)
    : { data: [], error: null }
  if (pinnedErr) console.error('[escritos-generate] pinned jurisprudencia error', pinnedErr)
  const pinnedDocIds = (pinned ?? []).map(p => (p as { documento_id: string }).documento_id)

  // 2) Chunks de los fallos fijados (sin retrieval, van todos)
  let pinnedChunks: JurisprudenciaChunk[] = []
  if (pinnedDocIds.length > 0) {
    const { data: rows, error: chunksErr } = await serviceClient
      .from('jurisprudencia_chunks')
      .select('id, documento_id, contenido, metadata')
      .in('documento_id', pinnedDocIds)
      .order('documento_id')
      .order('orden')
      .limit(RAG_MAX_PINNED_CHUNKS)
    if (chunksErr) {
      console.error('[escritos-generate] pinned jurisprudencia chunks error', chunksErr)
    } else {
      pinnedChunks = (rows ?? []).map(r => {
        const row = r as { id: number; documento_id: string; contenido: string; metadata: Record<string, unknown> }
        return {
          chunk_id: row.id, documento_id: row.documento_id,
          contenido: row.contenido, metadata: row.metadata ?? {},
          score: 1, was_pinned: true,
        }
      })
    }
  }

  // 3) Retrieval semántico sobre el resto del corpus de fallos
  let retrievedChunks: JurisprudenciaChunk[] = []
  const embedding = await createQueryEmbedding(query, apiKey)
  if (embedding) {
    const { data: matches, error: matchErr } = await serviceClient.rpc('match_jurisprudencia_chunks', {
      query_embedding: embedding,
      filter_user_id: userId,
      match_count: RAG_MATCH_COUNT,
      exclude_documento_ids: pinnedDocIds,
    })
    if (matchErr) {
      console.error('[escritos-generate] match_jurisprudencia_chunks error', matchErr)
    } else {
      const all = (matches ?? []).map(m => {
        const row = m as { chunk_id: number; documento_id: string; contenido: string; metadata: Record<string, unknown>; score: number }
        return {
          chunk_id: row.chunk_id, documento_id: row.documento_id,
          contenido: row.contenido, metadata: row.metadata ?? {},
          score: row.score, was_pinned: false,
        }
      })
      const strong = all.filter(m => m.score >= RAG_STRONG_THRESHOLD)
      retrievedChunks = strong.length > 0
        ? strong.slice(0, RAG_STRONG_TOPK)
        : all.filter(m => m.score >= RAG_WEAK_THRESHOLD).slice(0, RAG_WEAK_TOPK)
    }
  }

  return { pinned: pinnedChunks, retrieved: retrievedChunks }
}

function formatJurisprudenciaForPrompt(bundle: JurisRagBundle): string {
  const all = [...bundle.pinned, ...bundle.retrieved]
  if (all.length === 0) return ''
  const entries = all.map(c => {
    const tag = c.was_pinned ? 'FIJADA' : `RECUPERADA (score ${c.score.toFixed(2)})`
    const meta: string[] = []
    if (c.metadata.caratula) meta.push(String(c.metadata.caratula))
    if (c.metadata.tribunal) meta.push(String(c.metadata.tribunal))
    if (c.metadata.fecha) meta.push(String(c.metadata.fecha))
    if (c.metadata.seccion) meta.push(`§ ${c.metadata.seccion}`)
    return `### chunk_id ${c.chunk_id} · ${tag} · ${meta.join(' — ') || 'sin metadata'}
${c.contenido}`
  }).join('\n\n')

  return `\n## Jurisprudencia aplicable
Los siguientes fragmentos provienen de fallos del propio corpus del usuario. Tenelos en cuenta para fundar tus argumentos. Cuando uses uno, indicalo en el array "citas" del JSON con su \`chunk_id\` y el fragmento citado. La sección del fallo (encabezado/considerandos/resuelve) marca si es razonamiento o dispositivo.

${entries}`
}

function formatNormativaForPrompt(bundle: RagBundle): string {
  const all = [...bundle.pinned, ...bundle.retrieved]
  if (all.length === 0) return ''
  const entries = all.map(c => {
    const tag = c.was_pinned ? 'FIJADA' : `RECUPERADA (score ${c.score.toFixed(2)})`
    const meta = []
    if (c.metadata.titulo_documento) meta.push(String(c.metadata.titulo_documento))
    if (c.metadata.articulo) meta.push(`Art. ${c.metadata.articulo}`)
    if (c.metadata.seccion) meta.push(String(c.metadata.seccion))
    if (c.metadata.jurisdiccion) meta.push(`jurisdicción ${c.metadata.jurisdiccion}`)
    return `### chunk_id ${c.chunk_id} · ${tag} · ${meta.join(' — ') || 'sin metadata'}
${c.contenido}`
  }).join('\n\n')

  return `\n## Normativa disponible
Las siguientes piezas normativas son las ÚNICAS que podés citar. Cada una tiene un \`chunk_id\` numérico. Si una norma fundamenta un argumento, indicalo en el array "citas" del JSON de salida con su \`chunk_id\` y el fragmento que usaste.

${entries}`
}

// ── Aprendizajes aprobados (capa 2 del rulebook) ───────────────────────────
// Lee aprendizajes_rulebook que el abogado aprobó (proposed=false) y que
// son aplicables al contexto del escrito. Aplicabilidad:
//   - scope='personal' AND owner_id=user
//   - scope='universal' (curados por DIRECTOR, visibles para todos)
//   - scope='compartido' AND user en aprendizajes_compartidos
//   - target_kind compatible con el contexto (tipo_proceso, fuero, estilo, general)

interface AprendizajeAplicable {
  id: string
  target_kind: string
  target_ref_text: string | null
  contenido: string
  confidence: 'baja' | 'media' | 'alta'
  observed_in_cases: number
  scope: string
}

async function getAprendizajesAplicables(
  serviceClient: ReturnType<typeof createClient>,
  userId: string,
  fuero: string | null,
  tipoProcesoId: string | null,
): Promise<AprendizajeAplicable[]> {
  // Query manual con todas las reglas. Le pedimos hasta 30 y dejamos que
  // el orden por confidence × observed las priorice. Después tomamos top 10.
  const { data, error } = await serviceClient
    .from('aprendizajes_rulebook')
    .select('id, target_kind, target_ref_text, contenido, confidence, observed_in_cases, scope, owner_id, tipo_proceso_id')
    .eq('is_active', true)
    .eq('proposed', false)
    .or([
      `and(scope.eq.personal,owner_id.eq.${userId})`,
      `scope.eq.universal`,
      `and(scope.eq.compartido,owner_id.eq.${userId})`,
    ].join(','))
    .order('confidence', { ascending: false })  // 'alta' > 'media' > 'baja' alfabético inverso
    .order('observed_in_cases', { ascending: false })
    .limit(30)
  if (error) {
    console.error('[escritos-generate] aprendizajes error', error)
    return []
  }
  const rows = (data ?? []) as Array<AprendizajeAplicable & { tipo_proceso_id: string | null }>
  // Filtro de aplicabilidad al contexto
  const filtered = rows.filter(r => {
    if (r.target_kind === 'general' || r.target_kind === 'estilo') return true
    if (r.target_kind === 'fuero' && fuero && r.target_ref_text === fuero) return true
    if (r.target_kind === 'tipo_proceso' && tipoProcesoId && r.tipo_proceso_id === tipoProcesoId) return true
    return false
  })
  // Re-order: confidence (alta/media/baja) — usamos un map para que sea correcto
  const confOrder: Record<string, number> = { alta: 3, media: 2, baja: 1 }
  filtered.sort((a, b) => {
    const c = (confOrder[b.confidence] ?? 0) - (confOrder[a.confidence] ?? 0)
    if (c !== 0) return c
    return b.observed_in_cases - a.observed_in_cases
  })
  return filtered.slice(0, 10)
}

function formatAprendizajesForPrompt(aprendizajes: AprendizajeAplicable[]): string {
  if (aprendizajes.length === 0) return ''
  const entries = aprendizajes.map((a, i) => {
    const meta: string[] = [`${a.target_kind}`]
    if (a.target_ref_text) meta.push(a.target_ref_text)
    meta.push(`confianza ${a.confidence}`)
    meta.push(`${a.observed_in_cases} ${a.observed_in_cases === 1 ? 'caso' : 'casos'}`)
    return `${i + 1}. [${meta.join(' · ')}] ${a.contenido}`
  }).join('\n')
  return `\n## Aprendizajes acumulados del abogado
Estos son patrones que el sistema aprendió de tu práctica anterior (correcciones a escritos, citas que usás recurrentemente, actuaciones que marcaste con olé). APLICALOS cuando sea relevante. Los de alta confianza tienen prioridad sobre los de baja.

${entries}`
}

function decodeJwtRole(token: string): string | null {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')))
    return typeof payload?.role === 'string' ? payload.role : null
  } catch { return null }
}

// ── Error tipado para el handler ──────────────────────────────────────────────
class HandlerError extends Error {
  constructor(message: string, public status = 400) {
    super(message)
    this.name = 'HandlerError'
  }
}

// ── Tipo compartido del body ───────────────────────────────────────────────────
type RequestBody = {
  expediente_id?: string
  tipo?: string
  titulo?: string
  instrucciones?: string
  template_id?: string | null
  /** Texto de un modelo/escrito de ejemplo que el usuario pega para que la IA imite el estilo. */
  estilo_texto?: string | null
  /** Si viene, se guarda estilo_texto como template reutilizable con este nombre. */
  guardar_como?: string | null
  /** Modo idea libre: el abogado describe en sus palabras qué presentar; la IA infiere el tipo. */
  idea_libre?: string | null
  /** Providencia (movimiento SAE) a la que este escrito responde/da cumplimiento. */
  responde_a_movimiento_id?: string | null
  /** Cuando lo llama service-role (ej. bot de Telegram): perfil firmante. */
  on_behalf_of_user_id?: string | null
  /** Borrador anterior que el abogado quiere mejorar (en lugar de generar desde cero). */
  borrador_previo?: unknown
  /** Texto del escrito de la contraparte que se quiere contestar (pegado desde el PDF). */
  escrito_contraparte_texto?: string | null
  /** Actuaciones adicionales a incluir explícitamente en el contexto (por ID). */
  actuaciones_extra_ids?: string[] | null
  /** Si true, la respuesta se envía como SSE (text/event-stream). */
  stream?: boolean
  /** auto (según el tipo), preciso (modelo grande) o rapido. */
  calidad?: Calidad | null
  /** Devuelve qué contexto usaría la IA, sin llamar al modelo ni crear el escrito. */
  solo_contexto?: boolean
  /** 'esquema': devuelve solo la estrategia (argumentos, defensas, prueba) para aprobar antes de redactar. */
  modo?: 'escrito' | 'esquema' | null
  /** Esquema aprobado por el abogado: la redacción debe seguirlo. */
  esquema?: Esquema | null
  /** Carácter de la presentación: apoderado de una parte, por derecho propio o patrocinante (habla la parte). */
  caracter?: {
    modo: 'apoderado' | 'derecho_propio' | 'patrocinante'
    parte: 'actora' | 'demandada' | 'otra'
    parte_texto?: string
    patrocinado?: { nombre: string; dni: string; domicilio: string }
  } | null
}

type Caracter = NonNullable<RequestBody['caracter']>

interface Esquema {
  objetivo?: string
  argumentos?: { titulo: string; desarrollo?: string; fundamento?: string }[]
  defensas_contrarias?: { argumento: string; respuesta?: string }[]
  prueba?: string[]
  riesgos?: string[]
  datos_faltantes?: string[]
}

const ESQUEMA_SCHEMA = `## Formato de salida (JSON estricto, sin texto fuera del JSON)
{
  "objetivo": "qué se pide al tribunal, en una oración",
  "argumentos": [{ "titulo": "argumento en pocas palabras", "desarrollo": "cómo se sostiene con los hechos del expediente", "fundamento": "norma o fallo del material provisto, o vacío" }],
  "defensas_contrarias": [{ "argumento": "lo que probablemente sostenga la contraria", "respuesta": "cómo se contesta" }],
  "prueba": ["prueba que conviene ofrecer o invocar"],
  "riesgos": ["puntos débiles o riesgos procesales a cuidar"],
  "datos_faltantes": ["datos que el abogado debería completar antes de redactar"]
}
Sé concreto y breve (máximo 6 argumentos, una o dos oraciones cada uno): es un esquema para que el abogado lo apruebe, no el escrito. No incluyas citas textuales largas. Respondé solo el JSON, sin bloque de código.`

function formatEsquema(e: Esquema): string {
  const l: string[] = ['## ESQUEMA APROBADO POR EL ABOGADO (seguilo: estructura, orden y alcance de los argumentos)']
  if (e.objetivo) l.push(`Objetivo: ${e.objetivo}`)
  e.argumentos?.forEach((a, i) => l.push(`${i + 1}. ${a.titulo}${a.desarrollo ? ` — ${a.desarrollo}` : ''}${a.fundamento ? ` [fundamento: ${a.fundamento}]` : ''}`))
  if (e.defensas_contrarias?.length) l.push('Defensas de la contraria a rebatir:\n' + e.defensas_contrarias.map(d => `- ${d.argumento}${d.respuesta ? ` → ${d.respuesta}` : ''}`).join('\n'))
  if (e.prueba?.length) l.push('Prueba: ' + e.prueba.join('; '))
  return l.join('\n')
}

interface PerfilRow { ambito: string; tono: string | null; formulas: string | null; evitar: string | null; citas: string | null; notas: string | null }

function formatPerfil(titulo: string, p: PerfilRow | undefined): string {
  if (!p) return ''
  const partes = [
    p.tono?.trim() && `- Tono: ${p.tono.trim()}`,
    p.formulas?.trim() && `- Fórmulas preferidas:\n${p.formulas.trim()}`,
    p.evitar?.trim() && `- Nunca hacer:\n${p.evitar.trim()}`,
    p.citas?.trim() && `- Cómo citar:\n${p.citas.trim()}`,
    p.notas?.trim() && `- Otras indicaciones:\n${p.notas.trim()}`,
  ].filter(Boolean)
  return partes.length ? `### ${titulo}\n${partes.join('\n')}` : ''
}

function textoParte(c: Caracter): string {
  return c.parte === 'otra' ? (c.parte_texto?.trim() || 'la parte') : c.parte === 'actora' ? 'la parte actora' : 'la parte demandada'
}

/** Misma fórmula que el editor (frontend/src/components/expedientes/caracter-escrito.tsx). */
function formulaPresentacion(c: Caracter): string {
  if (c.modo === 'derecho_propio') return 'Por mi propio derecho, a V.S. respetuosamente digo:'
  if (c.modo === 'patrocinante') return 'A V.S. respetuosamente digo:'
  return `En mi carácter de apoderado de ${textoParte(c)}, a V.S. respetuosamente digo:`
}

function caracterCtx(c: Caracter | null | undefined): string {
  if (!c) return ''
  if (c.modo === 'derecho_propio') {
    return '## CARÁCTER DE LA PRESENTACIÓN (obligatorio)\nEl abogado se presenta POR SU PROPIO DERECHO (p. ej. reclamo o ejecución de sus honorarios), ' +
      'no como apoderado de nadie. Escribí en primera persona del abogado actuando para sí mismo ("vengo por mi propio derecho", "mis honorarios"). ' +
      `No digas que actúa en representación de una parte. "presentacion" debe ser exactamente: "${formulaPresentacion(c)}"`
  }
  if (c.modo === 'patrocinante') {
    const quien = c.patrocinado?.nombre?.trim() || 'la parte'
    return '## CARÁCTER DE LA PRESENTACIÓN (obligatorio)\nQuien se presenta y habla es la PARTE (' + quien + ', ' + textoParte(c) + '), por su propio derecho y ' +
      'CON EL PATROCINIO LETRADO del abogado. Todo el escrito va en primera persona de la parte ("vengo", "me presento", "solicito"), ' +
      'nunca como apoderado. El encabezado con los datos de la parte y del patrocinante lo arma el sistema. ' +
      `"presentacion" debe ser exactamente: "${formulaPresentacion(c)}"`
  }
  return '## CARÁCTER DE LA PRESENTACIÓN (obligatorio)\nEl abogado se presenta como APODERADO de ' + textoParte(c) + '. ' +
    `"presentacion" debe ser exactamente: "${formulaPresentacion(c)}"`
}

// ── Llamada al modelo (OpenRouter) ─────────────────────────────────────────────
async function llamarLLM(
  apiKey: string, model: string, system: string, user: string,
  opts: { temperature: number; max_tokens: number; timeoutMs: number },
): Promise<{ raw: string; uso: UsoLlm }> {
  const ac = new AbortController()
  const tid = setTimeout(() => ac.abort(), opts.timeoutMs)
  let res: Response
  try {
    res = await fetchOpenRouter('escritos-generate', OPENROUTER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://app.marcorossi.com.ar',
        'X-Title': 'MR Abogado Escritos',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        temperature: opts.temperature,
        max_tokens: opts.max_tokens,
        response_format: { type: 'json_object' },
        usage: { include: true },
      }),
      signal: ac.signal,
    })
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw new HandlerError('El modelo tardó demasiado en responder. Intentá de nuevo.', 504)
    throw e
  } finally {
    clearTimeout(tid)
  }
  if (!res.ok) {
    const txt = await res.text()
    throw new HandlerError(`OpenRouter ${res.status}: ${txt.slice(0, 300)}`, 502)
  }
  const payload = await res.json() as { choices?: { message?: { content?: string } }[] }
  const raw = payload.choices?.[0]?.message?.content?.trim()
  if (!raw) throw new HandlerError('El modelo no devolvió contenido', 502)
  return { raw, uso: leerUso(payload) }
}

function parseJsonLlm(raw: string): unknown {
  try { return JSON.parse(raw) } catch { /* sigue */ }
  const stripped = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  try { return JSON.parse(stripped) } catch { /* sigue */ }
  const a = stripped.indexOf('{'), b = stripped.lastIndexOf('}')
  if (a >= 0 && b > a) {
    try { return JSON.parse(stripped.slice(a, b + 1)) } catch { /* sigue */ }
  }
  throw new HandlerError('El modelo devolvió una respuesta incompleta. Probá de nuevo.', 502)
}

// ── Core handler (extractable, no referencia req para respuestas) ──────────────
async function handleGenerate(
  req: Request,
  body: RequestBody | null,
  apiKey: string,
  onProgress: (step: string, message: string) => void,
): Promise<Record<string, unknown>> {
  const authHeader = req.headers.get('Authorization') ?? ''
  const anonClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } },
  )

  // Auth: JWT de usuario, o service-role en nombre de un perfil (bot de Telegram).
  const rawToken = authHeader.replace(/^Bearer\s+/i, '').trim()
  const isServiceRole = rawToken === Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || decodeJwtRole(rawToken) === 'service_role'
  let userId: string
  if (isServiceRole) {
    if (!body?.on_behalf_of_user_id) throw new HandlerError('service_role requiere on_behalf_of_user_id', 400)
    userId = body.on_behalf_of_user_id
  } else {
    const { data: { user }, error: authError } = await anonClient.auth.getUser()
    if (authError || !user) throw new HandlerError('No autorizado', 401)
    userId = user.id
  }

  onProgress('context', 'Cargando expediente...')

  // expediente_id es opcional: los escritos independientes (sin expediente) son válidos.
  const ideaLibre = body?.idea_libre?.trim() ?? ''
  const tipoInput = body?.tipo?.trim() ?? ''
  if (!tipoInput && !ideaLibre) {
    throw new HandlerError('Indicá el tipo de escrito, o describí la idea a redactar', 400)
  }
  // Tipo "efectivo": si no hay tipo pero hay idea libre, la IA lo determina libremente.
  // No anclar con "Escrito de trámite" — sesga a defaultear en pronto despacho.
  const tipoEfectivo = tipoInput || (ideaLibre
    ? 'A determinar por vos según la indicación del abogado — identificá el tipo ESPECÍFICO (ej: embargo preventivo, recurso, demanda, contestación, etc.), nunca uses "escrito de trámite" genérico salvo que eso sea realmente lo pedido'
    : 'Escrito de trámite')

  // LLM guard: tamaño de input + rate limit por usuario.
  // Tope alto porque escritos-generate hidrata RAG + skill prompt; lo que
  // limita acá es el body del user (instrucciones libres).
  const inputBytes = new TextEncoder().encode(JSON.stringify(body)).length
  const guardClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  )
  const guard = await checkLlmGuard(guardClient, userId, FUNCTION_NAME, inputBytes)
  if (!guard.ok) throw new HandlerError(guard.error ?? 'Rate limit', guard.status ?? 429)

  // 1) Verificar acceso al expediente (solo si se proporcionó uno)
  if (body?.expediente_id && !isServiceRole) {
    const { data: expAuth, error: authExpError } = await anonClient
      .from('expedientes')
      .select('id')
      .eq('id', body.expediente_id)
      .maybeSingle()
    if (authExpError || !expAuth) throw new HandlerError('Expediente no encontrado o sin permisos', 404)
  }

  const serviceClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  )

  // 2) Cargar perfil del abogado (datos profesionales requeridos)
  const { data: profileRaw, error: profileError } = await serviceClient
    .from('profiles')
    .select('nombre, apellido, matricula, matricula_libro, matricula_folio, domicilio_legal, telefono, email, casillero_notif, cuit')
    .eq('id', userId)
    .single()
  if (profileError || !profileRaw) throw new HandlerError('Perfil del abogado no encontrado', 404)

  const profile = profileRaw as Profile
  if (!profile.matricula || !profile.domicilio_legal || !profile.cuit) {
    throw new HandlerError(
      'Completá tus datos profesionales en Configuración antes de generar escritos (matrícula, domicilio legal, CUIT).',
      412,
    )
  }

  // 3) Cargar expediente (si se proporcionó)
  let exp: ExpedienteRow | null = null
  if (body?.expediente_id) {
    const { data: expRaw, error: expError } = await serviceClient
      .from('expedientes')
      .select('id, numero, caratula, numero_sae, fuero, estado_interno, observaciones, ai_brief, tipo_proceso_id, estrategia_redaccion, cliente:clientes(nombre, apellido)')
      .eq('id', body.expediente_id)
      .single()
    if (expError || !expRaw) throw new HandlerError('Expediente no encontrado', 404)
    exp = expRaw as unknown as ExpedienteRow
  }

  // 4) Cargar movimientos y filtrar a SOLO claves (solo si hay expediente)
  let claves: MovementRow[] = []
  let movsRaw: MovementRow[] | null = null
  if (exp) {
    const { data: movsData, error: movError } = await serviceClient
      .from('sae_movements')
      .select('id, fecha, titulo, tipo_movimiento, is_key, ai_summary, ai_suggested_action, ai_extracted')
      .eq('expediente_id', body!.expediente_id)
      .order('fecha', { ascending: false })
    if (movError) throw movError
    movsRaw = (movsData ?? []) as MovementRow[]
    claves = filterClaves(movsRaw)

    // Actuaciones extra: el usuario seleccionó explícitamente incluir estas en el contexto
    if (body.actuaciones_extra_ids?.length) {
      const extraIds = body.actuaciones_extra_ids.filter(id => id && typeof id === 'string')
      if (extraIds.length > 0) {
        const existingIds = new Set(claves.map(c => c.id))
        const extraNew = extraIds.filter(id => !existingIds.has(id))
        if (extraNew.length > 0) {
          const { data: extraData } = await serviceClient
            .from('sae_movements')
            .select('id, fecha, titulo, tipo_movimiento, is_key, ai_summary, ai_suggested_action, ai_extracted')
            .in('id', extraNew)
          if (extraData) {
            const extraMovs = (extraData as MovementRow[]).map(m => ({ ...m, _extra: true }))
            claves = [...claves, ...extraMovs as MovementRow[]]
          }
        }
      }
    }
  }

  // 4.5) Providencia / escrito de contraparte al que se responde (foco principal, si se eligió uno)
  let providenciaCtx = ''
  if (body?.responde_a_movimiento_id) {
    // Fetch full movement with cuerpo (body text from SAE, not in the initial load)
    const { data: provFull } = await serviceClient
      .from('sae_movements')
      .select('id, fecha, titulo, tipo_movimiento, cuerpo, ai_summary, ai_suggested_action, ai_extracted')
      .eq('id', body.responde_a_movimiento_id)
      .maybeSingle()
    const prov = provFull as (MovementRow & { cuerpo?: string | null }) | null
    if (prov) {
      const plazos = prov.ai_extracted?.plazos?.map(p => `${p.dias} ${p.habiles ? 'días háb.' : 'días'}${p.vence_aprox ? ` (vence ${p.vence_aprox})` : ''}: ${p.descripcion}`).join('; ')
      const acc = prov.ai_suggested_action
        ? `\n- Acción sugerida por el análisis: ${prov.ai_suggested_action.titulo}${prov.ai_suggested_action.descripcion ? ` — ${prov.ai_suggested_action.descripcion}` : ''}`
        : ''
      const esEscritoContraparte = !RESPONDIBLE_TYPES_EDGE.has(prov.tipo_movimiento ?? '')
      const cuerpoTruncado = prov.cuerpo ? prov.cuerpo.slice(0, 3000) : null
      if (esEscritoContraparte) {
        // Es un escrito de la contraparte — el prompt debe orientarse a rebatirlo
        providenciaCtx = `\n## Escrito de la CONTRAPARTE al que respondés (foco principal)
El abogado indica que este escrito CONTESTA el siguiente escrito de la parte contraria. Estructurá tu respuesta para REBATIR sus argumentos con los hechos del expediente y la normativa aplicable.
- Fecha: ${prov.fecha}
- Tipo: ${prov.tipo_movimiento}
- Título: ${prov.titulo}
- Resumen IA: ${prov.ai_summary ?? '(sin resumen IA)'}${cuerpoTruncado ? `\n- Texto original (SAE):\n${cuerpoTruncado}` : ''}${acc}`
      } else {
        providenciaCtx = `\n## Providencia a la que este escrito RESPONDE (foco principal)
El abogado indica que este escrito CONTESTA o DA CUMPLIMIENTO a esta providencia. El escrito debe responder o cumplir con lo que ella ordena, con coherencia procesal y lógica jurídica.
- Fecha: ${prov.fecha}
- Tipo: ${prov.tipo_movimiento}
- Título: ${prov.titulo}
- Resumen: ${prov.ai_summary ?? '(sin resumen IA)'}${plazos ? `\n- Plazos: ${plazos}` : ''}${acc}`
      }
    }
  }

  // 4.6) Texto del escrito de la contraparte pegado manualmente (PDF de SAE)
  const MAX_CONTRAPARTE_CHARS = 8000
  const contraparteCtx = body?.escrito_contraparte_texto?.trim()
    ? `\n## Texto del escrito de la contraparte (pegado por el abogado desde el PDF)
El abogado pegó fragmentos del escrito de la parte contraria que quiere REBATIR. Identificá sus argumentos principales y estructurá tu respuesta para contestarlos punto por punto, con base en los hechos del expediente. No cites ni avales estos argumentos — tu trabajo es contrarrestarlos.

${body.escrito_contraparte_texto!.trim().slice(0, MAX_CONTRAPARTE_CHARS)}${body.escrito_contraparte_texto!.trim().length > MAX_CONTRAPARTE_CHARS ? '\n[… texto truncado …]' : ''}`
    : ''

  // 5) Determinar registro tonal según tipo (o la idea libre)
  const registro = isTipoRetorico(tipoInput || ideaLibre) ? REGISTRO_RETORICO : REGISTRO_PROCESAL

  // 6) Armar contexto del expediente (si existe)
  let expedienteCtx = ''
  let clavesCtx = ''
  if (exp) {
    const cliente = Array.isArray(exp.cliente) ? exp.cliente[0] : exp.cliente
    const clienteNombre = cliente
      ? `${cliente.apellido ?? ''} ${cliente.nombre ?? ''}`.trim()
      : 'Sin cliente registrado'

    expedienteCtx = `## Expediente
- Número interno: ${exp.numero ?? 's/n'}
- Número SAE: ${exp.numero_sae ?? 's/n'}
- Carátula: ${exp.caratula ?? 's/n'}
- Fuero: ${exp.fuero ?? 's/n'}
- Estado interno: ${exp.estado_interno ?? 's/n'}
- Cliente representado: ${clienteNombre}
- Observaciones internas: ${exp.observaciones ?? '(ninguna)'}
${exp.ai_brief ? `\n## Brief del expediente\n${exp.ai_brief}` : ''}`

    const movsRecientes = claves.length === 0
      ? (movsRaw ?? []).slice(0, 8)
      : []
    clavesCtx = claves.length === 0
      ? `\n## Actuaciones recientes (no hay claves marcadas — contexto general)\n${
          movsRecientes.length === 0
            ? '(Sin actuaciones registradas.)'
            : movsRecientes.map(m => `- ${m.fecha} · ${m.tipo_movimiento}: ${m.titulo}${m.ai_summary ? ` — ${m.ai_summary.slice(0, 120)}` : ''}`).join('\n')
        }`
      : `\n## Actuaciones claves (las únicas que considerás como contexto)\n${claves.map((m, i) => {
      const partes = m.ai_extracted?.partes?.join(', ')
      const fechas = m.ai_extracted?.fechas?.map(f => `${f.tipo} ${f.fecha_iso}: ${f.descripcion}`).join('; ')
      const plazos = m.ai_extracted?.plazos?.map(p => `${p.dias} ${p.habiles ? 'días háb.' : 'días'}${p.vence_aprox ? ` (vence ${p.vence_aprox})` : ''}: ${p.descripcion}`).join('; ')
      // "Próxima acción": es un recordatorio de agenda para el abogado, NO determina el tipo de escrito.
      // Se rotula explícitamente para que el LLM no lo tome como instrucción al generar el escrito.
      const accion = m.ai_suggested_action ? `Próxima acción de agenda (solo referencia — NO usés esto para elegir el tipo de escrito): ${m.ai_suggested_action.titulo}${m.ai_suggested_action.descripcion ? ` — ${m.ai_suggested_action.descripcion}` : ''}` : ''
      const esExtra = '_extra' in m && (m as MovementRow & { _extra?: boolean })._extra
      const labelExtra = esExtra ? ' [INCLUIDA EXPLÍCITAMENTE POR EL ABOGADO]' : ''
      return `### Clave ${i + 1} (${m.fecha} · ${m.tipo_movimiento}${labelExtra})
- Título: ${m.titulo}
- Resumen: ${m.ai_summary ?? '(sin resumen IA)'}${partes ? `\n- Partes: ${partes}` : ''}${fechas ? `\n- Fechas: ${fechas}` : ''}${plazos ? `\n- Plazos: ${plazos}` : ''}${accion ? `\n- ${accion}` : ''}`
    }).join('\n\n')}`
    // Cierre del bloque if (exp) para expedienteCtx + clavesCtx
  }

  const abogadoCtx = `## Datos del abogado firmante (NO incluyas en "secciones", solo te los doy para que sepas quién firma)
- Nombre: ${profile.nombre ?? ''} ${profile.apellido ?? ''}
- Matrícula: ${profile.matricula}${profile.matricula_libro ? ` Libro ${profile.matricula_libro}` : ''}${profile.matricula_folio ? ` Folio ${profile.matricula_folio}` : ''}
- Domicilio: ${profile.domicilio_legal}
- CUIT: ${profile.cuit}
- Teléfono: ${profile.telefono ?? ''}
- Email: ${profile.email ?? ''}`

  onProgress('rag', 'Recuperando normativa aplicable...')

  // 6.5) Retrieval de normativa: fijadas al expediente (si aplica) + top-k por similarity
  const ragQuery = [
    ideaLibre || tipoEfectivo,
    exp?.caratula ?? '',
    exp?.fuero ?? '',
    body?.instrucciones ?? '',
    claves.slice(0, 5).map(c => c.ai_summary ?? c.titulo).join(' ').slice(0, 600),
  ].filter(Boolean).join(' — ')

  // En paralelo: normativa + jurisprudencia + aprendizajes + novedades (novedades solo si hay exp)
  const [rag, jurisRag, aprendizajes, novedadesRows, perfilesRows, reglasRows] = await Promise.all([
    getRelevantNormativa(serviceClient, body?.expediente_id ?? null, userId, ragQuery, apiKey),
    getRelevantJurisprudencia(serviceClient, body?.expediente_id ?? null, userId, ragQuery, apiKey),
    getAprendizajesAplicables(serviceClient, userId, exp?.fuero ?? null, (exp as { tipo_proceso_id?: string | null } | null)?.tipo_proceso_id ?? null),
    exp
      ? (serviceClient as any)
          .from('expediente_novedades')
          .select('nota, created_at')
          .eq('expediente_id', body!.expediente_id)
          .order('created_at', { ascending: false })
          .limit(8)
          .then(({ data }: { data: Array<{ nota: string; created_at: string }> | null }) => data ?? [])
      : Promise.resolve([]),
    (serviceClient as any)
      .from('redaccion_perfiles')
      .select('ambito, profile_id, tono, formulas, evitar, citas, notas')
      .or(`ambito.eq.estudio,profile_id.eq.${userId}`)
      .then(({ data }: { data: PerfilRow[] | null }) => data ?? []),
    (serviceClient as any)
      .from('redaccion_reglas_tipo')
      .select('profile_id, tipo, reglas')
      .or(`profile_id.is.null,profile_id.eq.${userId}`)
      .then(({ data }: { data: Array<{ profile_id: string | null; tipo: string; reglas: string }> | null }) => data ?? []),
  ])

  // Perfil de redacción en capas: estudio → abogado → tipo de escrito → expediente
  const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
  const tipoNorm = norm(tipoInput || ideaLibre)
  const reglasAplicables = reglasRows.filter((r: { tipo: string }) => {
    const rt = norm(r.tipo)
    return rt.length > 2 && (tipoNorm.includes(rt) || rt.includes(tipoNorm))
  })
  const perfilEstudio = perfilesRows.find((p: PerfilRow) => p.ambito === 'estudio')
  const perfilAbogado = perfilesRows.find((p: PerfilRow) => p.ambito === 'abogado')
  const capasPerfil = [
    formatPerfil('Reglas del estudio', perfilEstudio),
    formatPerfil('Preferencias del abogado firmante (prevalecen sobre las del estudio)', perfilAbogado),
    reglasAplicables.length
      ? `### Reglas para este tipo de escrito\n${reglasAplicables.map((r: { tipo: string; reglas: string }) => `- (${r.tipo}) ${r.reglas.trim()}`).join('\n')}`
      : '',
    exp?.estrategia_redaccion?.trim() ? `### Estrategia del caso (definida por el abogado)\n${exp.estrategia_redaccion.trim()}` : '',
  ].filter(Boolean)
  const perfilCtx = capasPerfil.length
    ? `\n## PERFIL DE REDACCIÓN (instrucciones del estudio y del abogado — respetalas)\n${capasPerfil.join('\n\n')}`
    : ''

  const novedadesCtx = novedadesRows.length > 0
    ? `\n## Novedades del abogado (actualizaciones manuales del estado real del caso)\n${
        novedadesRows.map((n: { nota: string; created_at: string }) => {
          const f = new Date(n.created_at).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Tucuman' })
          return `- [${f}] ${n.nota}`
        }).join('\n')
      }`
    : ''
  const validChunkIds = new Set<number>([
    ...rag.pinned, ...rag.retrieved,
    ...jurisRag.pinned, ...jurisRag.retrieved,
  ].map(c => c.chunk_id))
  const normativaCtx = formatNormativaForPrompt(rag)
  const jurisprudenciaCtx = formatJurisprudenciaForPrompt(jurisRag)
  const aprendizajesCtx = formatAprendizajesForPrompt(aprendizajes)

  // 6.6) Resolver modelo de estilo: template guardado (template_id) o texto
  // pegado por el usuario (estilo_texto). Si pide guardarlo, lo persistimos.
  const MAX_ESTILO_CHARS = 30_000
  let estiloModelo: string | null = null
  let estiloNombre: string | null = null
  if (body?.template_id) {
    const { data: tpl } = await serviceClient
      .from('escrito_templates')
      .select('nombre, source_text, analysis')
      .eq('id', body.template_id)
      .eq('user_id', userId)
      .maybeSingle()
    if (tpl?.source_text) {
      estiloModelo = String(tpl.source_text).slice(0, MAX_ESTILO_CHARS)
      estiloNombre = tpl.nombre ?? null
    }
  } else if (body?.estilo_texto?.trim()) {
    estiloModelo = body.estilo_texto.trim().slice(0, MAX_ESTILO_CHARS)
    // Guardado opcional como template reutilizable.
    if (body.guardar_como?.trim() && !body.solo_contexto) {
      estiloNombre = body.guardar_como.trim().slice(0, 120)
      await serviceClient.from('escrito_templates').insert({
        user_id: userId,
        nombre: estiloNombre,
        tipo: tipoInput || 'idea libre',
        descripcion: 'Modelo cargado desde el generador de escritos.',
        source_text: estiloModelo,
        is_active: true,
      }).then(({ error }) => {
        if (error) console.warn('[escritos-generate] no se pudo guardar el template', error.message)
      })
    }
  }

  const estiloCtx = estiloModelo
    ? `\n## Modelo de estilo a IMITAR${estiloNombre ? ` ("${estiloNombre}")` : ''}
El abogado te entrega un escrito de ejemplo. Imitá su ESTRUCTURA, TONO, fórmulas de apertura/cierre y la disposición de las secciones, pero NO copies sus hechos, partes, fechas ni datos concretos: esos salen del expediente y las claves. Adaptá el estilo del modelo al contenido real de este expediente.

--- INICIO DEL MODELO ---
${estiloModelo}
--- FIN DEL MODELO ---`
    : ''

  // 7) Armar system prompt
  const fueroCtx = getFueroCtx(exp?.fuero ?? null)
  const systemPrompt = [
    'Sos un asistente jurídico que redacta escritos judiciales para el fuero argentino.',
    exp
      ? 'Trabajás exclusivamente con el material que se te entrega (perfil del abogado, expediente y actuaciones claves). NUNCA inventes hechos, partes, fechas ni citas legales.'
      : 'Trabajás sobre la base de las instrucciones del abogado y la normativa/jurisprudencia disponible. No tenés expediente asignado — redactá con fórmulas de uso general, marcando los datos que el abogado deberá completar (ej: [NÚMERO DE EXPEDIENTE], [JUZGADO], [NOMBRE DEL CLIENTE]).',
    '',
    SKILL_LEGAL,
    '',
    ARGENTINA_OVERRIDE,
    fueroCtx,
    '',
    registro.instrucciones,
    perfilCtx,
    estiloCtx ? `\n${estiloCtx}` : '',
    '',
    OUTPUT_SCHEMA,
  ].join('\n')

  const borradorPrevioCtx = body?.borrador_previo
    ? `\n## Borrador anterior (el abogado quiere mejorarlo, no rehacerlo desde cero)
Conservá la estructura que funciona. Aplicá los cambios que indica el abogado en las instrucciones.
${JSON.stringify(body.borrador_previo, null, 2).slice(0, 3500)}`
    : ''

  const userMessage = ideaLibre
    ? `## Indicación del abogado (verbatim — puede ser informal o de WhatsApp)
"${ideaLibre}"

## Tu tarea
- Identificá el tipo EXACTO de escrito que corresponde a esta indicación. Ejemplos posibles: EMBARGO PREVENTIVO POR HONORARIOS, RECURSO DE APELACIÓN, CONTESTACIÓN DE TRASLADO, REGULACIÓN DE HONORARIOS, LEVANTAMIENTO DE EMBARGO, APERTURA A PRUEBA, etc.
- NO defaultees a "PRONTO DESPACHO" ni a un escrito de trámite genérico salvo que eso sea literalmente lo que el abogado pidió. Las "Próximas acciones de agenda" que puedas ver en las actuaciones son recordatorios para el abogado, no instrucciones para vos — ignoralas al elegir el tipo.
- Redactá el escrito COMPLETO y formal, respetando fielmente el tipo pedido, el contenido y todas las instrucciones del abogado.
${body?.titulo ? `- Título sugerido: "${body.titulo}"` : '- Elegí el título en MAYÚSCULAS según el tipo identificado.'}

${providenciaCtx}

${contraparteCtx}

${expedienteCtx}
${novedadesCtx}
${clavesCtx}

${normativaCtx}

${jurisprudenciaCtx}

${aprendizajesCtx}

${abogadoCtx}

${caracterCtx(body?.caracter)}

${body?.instrucciones?.trim() ? `## Instrucciones adicionales\n${body.instrucciones.trim()}` : ''}

${body?.esquema ? formatEsquema(body.esquema) : ''}

${borradorPrevioCtx}

Redactá el escrito siguiendo el formato JSON indicado.`
    : `## TIPO DE ESCRITO (determinado por el abogado — seguí esto sin excepción)
**${tipoEfectivo}**
${body?.titulo ? `Título sugerido: "${body.titulo}"` : `Determiná el título en MAYÚSCULAS para un escrito de tipo "${tipoEfectivo}".`}
⚠️ Las "Próximas acciones de agenda" que aparezcan en las actuaciones son recordatorios del sistema de gestión para el abogado. NO determinan el tipo de escrito. El abogado ya te indicó el tipo arriba — respetalo sin excepción.
${providenciaCtx}

${contraparteCtx}

${expedienteCtx}
${novedadesCtx}
${clavesCtx}

${normativaCtx}

${jurisprudenciaCtx}

${aprendizajesCtx}

${abogadoCtx}

${caracterCtx(body?.caracter)}

${body?.instrucciones?.trim() ? `## Instrucciones puntuales del abogado\n${body.instrucciones.trim()}` : ''}

${body?.esquema ? formatEsquema(body.esquema) : ''}

${borradorPrevioCtx}

Redactá el escrito siguiendo el formato JSON indicado.`

  // 7.5) Modelo según la tarea y resumen de lo que la IA va a usar
  const eleccion = modeloParaEscrito(tipoInput || ideaLibre, body?.calidad)
  const MODEL = eleccion.modelo
  const actuacionesUsadas = claves.length > 0 ? claves : (movsRaw ?? []).slice(0, 8)
  const contextoIa = {
    modelo: MODEL,
    modelo_nombre: nombreModelo(MODEL),
    calidad: eleccion.calidad,
    motivo_modelo: eleccion.motivo,
    expediente: exp ? { caratula: exp.caratula, fuero: exp.fuero, tiene_brief: !!exp.ai_brief } : null,
    actuaciones_son_claves: claves.length > 0,
    actuaciones: actuacionesUsadas.map(m => ({ fecha: m.fecha, tipo: m.tipo_movimiento, titulo: m.titulo })),
    novedades_estudio: novedadesRows.length,
    normativa: [...rag.pinned, ...rag.retrieved].map(c => ({
      chunk_id: c.chunk_id,
      titulo: String(c.metadata.titulo_documento ?? 'Norma'),
      articulo: c.metadata.articulo ? String(c.metadata.articulo) : null,
      fijada: c.was_pinned,
    })),
    jurisprudencia: [...jurisRag.pinned, ...jurisRag.retrieved].map(c => ({
      chunk_id: c.chunk_id,
      caratula: String(c.metadata.caratula ?? 'Fallo'),
      tribunal: c.metadata.tribunal ? String(c.metadata.tribunal) : null,
      fijada: c.was_pinned,
    })),
    aprendizajes: aprendizajes.map(a => a.contenido),
    perfil: {
      estudio: formatPerfil('x', perfilEstudio) !== '',
      abogado: formatPerfil('x', perfilAbogado) !== '',
      reglas_tipo: reglasAplicables.map((r: { tipo: string }) => r.tipo),
      estrategia_expediente: !!exp?.estrategia_redaccion?.trim(),
    },
    estilo: estiloNombre ?? (estiloModelo ? 'texto pegado' : null),
    responde_a_providencia: !!providenciaCtx,
    escrito_contraparte: !!contraparteCtx,
    esquema_aprobado: !!body?.esquema,
    instrucciones: !!body?.instrucciones?.trim(),
  }

  if (body?.solo_contexto) return { contexto: contextoIa }

  // 7.6) Modo esquema: estrategia para aprobar antes de redactar
  if (body?.modo === 'esquema') {
    onProgress('generating', 'Armando la estrategia...')
    const sysEsquema = [
      'Sos un abogado litigante con experiencia en el foro de Tucumán. Antes de redactar, planificás la estrategia del escrito.',
      'Trabajás solo con el material provisto. No inventes hechos, fechas ni citas.',
      '',
      ARGENTINA_OVERRIDE,
      fueroCtx,
      perfilCtx,
      '',
      ESQUEMA_SCHEMA,
    ].join('\n')
    const userEsquema = userMessage.replace(/Redactá el escrito siguiendo el formato JSON indicado\.\s*$/, 'Armá el ESQUEMA estratégico siguiendo el formato JSON indicado. No redactes el escrito.')
    const r = await llamarLLM(apiKey, MODEL, sysEsquema, userEsquema, { temperature: 0.3, max_tokens: 7000, timeoutMs: 120_000 })
    const esquema = parseJsonLlm(r.raw)
    // El costo del esquema va al log; el de la redacción queda en el escrito
    logLlmCall(guardClient, userId, FUNCTION_NAME, inputBytes, { costo_usd: r.uso.costo_usd, modelo: MODEL })
    return { esquema, contexto: contextoIa, uso: r.uso }
  }

  onProgress('generating', `Redactando con ${nombreModelo(MODEL)}...`)

  // 8) Llamar al LLM. Opus puede tardar más en escritos largos: margen amplio.
  const primera = await llamarLLM(apiKey, MODEL, systemPrompt, userMessage, {
    temperature: registro.nombre === 'retorico' ? 0.6 : 0.3,
    max_tokens: Math.min(14_000, Math.round(getMaxTokens(tipoInput, !!ideaLibre) * 1.8)),
    timeoutMs: 140_000,
  })
  let uso: UsoLlm = primera.uso
  let contenido: unknown = parseJsonLlm(primera.raw)

  // 8.4) Validar estructura mínima del JSON. Si falla, un reintento con corrección.
  function validarContenidoEscrito(c: unknown): string[] {
    const errs: string[] = []
    if (!c || typeof c !== 'object') return ['no es un objeto JSON']
    const o = c as Record<string, unknown>
    if (!o.presentacion || typeof o.presentacion !== 'string' || !o.presentacion.trim())
      errs.push('falta "presentacion" con la fórmula de apertura')
    if (!Array.isArray(o.secciones) || o.secciones.length === 0) {
      errs.push('"secciones" vacías o ausentes')
    } else {
      const secs = o.secciones as Array<{ titulo?: string; parrafos?: unknown[] }>
      if (!secs.some(s => s.titulo?.toUpperCase().includes('OBJETO')))
        errs.push('falta sección OBJETO')
      if (!secs.some(s => s.titulo?.toUpperCase().includes('PETITORIO')))
        errs.push('falta sección PETITORIO')
      for (const sec of secs) {
        if (!Array.isArray(sec.parrafos) || sec.parrafos.filter(Boolean).length === 0)
          errs.push(`sección "${sec.titulo}" sin párrafos`)
      }
    }
    return errs
  }

  const erroresEstructura = validarContenidoEscrito(contenido)
  if (erroresEstructura.length > 0) {
    console.warn('[escritos-generate] estructura inválida, reintentando:', erroresEstructura)
    const retryMsg = `${userMessage}

⚠️ CORRECCIÓN NECESARIA: tu respuesta anterior tiene problemas estructurales:
${erroresEstructura.map(e => `- ${e}`).join('\n')}

Reescribí el JSON completo corrigiendo esos problemas. Asegurate de incluir "presentacion", una sección "OBJETO" y una sección "PETITORIO" con párrafos numerados en romano.`
    try {
      const retry = await llamarLLM(apiKey, MODEL, systemPrompt, retryMsg, {
        temperature: 0, max_tokens: Math.min(14_000, Math.round(getMaxTokens(tipoInput, !!ideaLibre) * 1.8)), timeoutMs: 90_000,
      })
      uso = sumarUso(uso, retry.uso)
      try { contenido = parseJsonLlm(retry.raw) } catch { /* mantener el original */ }
    } catch (e) {
      console.warn('[escritos-generate] retry falló', e)
    }
  }

  // 8.5) Detectar mismatch tipo solicitado ↔ título generado.
  // Si el tipo pedido no aparece en el título, loguear como warning.
  // La corrección del prompt ya debería evitarlo; esto es para auditoría.
  if (tipoInput) {
    const tituloGen = ((contenido as { titulo?: string })?.titulo ?? '').toLowerCase()
    const tipoKeywords = tipoInput.toLowerCase()
      .split(/[\s\/\-]+/)
      .filter(w => w.length > 3 && !['para', 'por', 'del', 'los', 'las', 'una', 'con', 'que'].includes(w))
    const matchesTitulo = tipoKeywords.some(w => tituloGen.includes(w))
    if (!matchesTitulo) {
      console.warn(`[escritos-generate] ⚠️ tipo/titulo mismatch — tipo="${tipoInput}" titulo="${tituloGen}"`)
    }
  }

  // Carácter elegido: se guarda con el contenido y la fórmula de apertura queda fija (no la decide la IA)
  if (body?.caracter && contenido && typeof contenido === 'object') {
    const c = contenido as Record<string, unknown>
    c.caracter = body.caracter
    c.presentacion = formulaPresentacion(body.caracter)
  }

  onProgress('saving', 'Guardando...')

  // 9) Guardar en DB
  const tituloFinal = (contenido as { titulo?: string })?.titulo ?? body?.titulo ?? body?.tipo
  const { data: escrito, error: insertError } = await serviceClient
    .from('escritos')
    .insert({
      expediente_id: body?.expediente_id ?? null,
      user_id: userId,
      template_id: body?.template_id ?? null,
      titulo: String(tituloFinal),
      // Sin tipo indicado, el tipo es el título que eligió la IA (no la instrucción interna)
      tipo: tipoInput || (String(tituloFinal ?? '').trim()
        ? String(tituloFinal).trim().toLowerCase().replace(/^./, (c) => c.toUpperCase()).slice(0, 120)
        : 'Escrito de trámite'),
      contenido,
      // Snapshot inmutable de lo que generó la IA. Sirve para diffear
      // contra la versión final con correcciones del abogado y extraer
      // aprendizajes al firmar (ver escrito-extraer-aprendizajes).
      contenido_original: contenido,
      contexto_movement_ids: claves.map(c => c.id),
      instrucciones_usuario: body?.instrucciones ?? null,
      registro_tonal: registro.nombre,
      modelo_ia: MODEL,
      calidad_ia: eleccion.calidad,
      costo_usd: uso.costo_usd,
      tokens_entrada: uso.tokens_entrada,
      tokens_salida: uso.tokens_salida,
      esquema: body?.esquema ?? null,
      contexto_ia: contextoIa,
    } as never)
    .select()
    .single()

  if (insertError) {
    console.error('[escritos-generate] insert error', insertError)
    throw new HandlerError(`No se pudo guardar el escrito: ${insertError.message}`, 500)
  }

  const escritoId = (escrito as { id: string }).id

  // 9.5) Marcar la providencia como respondida (si el escrito responde a una)
  if (body?.responde_a_movimiento_id) {
    await serviceClient
      .from('sae_movements')
      .update({ respondida_at: new Date().toISOString() })
      .eq('id', body.responde_a_movimiento_id)
      .then(({ error }) => { if (error) console.warn('[escritos-generate] no se pudo marcar respondida', error.message) })
  }

  // 10) Validar y persistir citas (descarta chunk_ids inventados)
  const rawCitas = (contenido as { citas?: unknown }).citas
  const citas: { chunk_id: number; cita_texto: string }[] = Array.isArray(rawCitas)
    ? rawCitas.filter((c): c is { chunk_id: number; cita_texto: string } => {
        if (typeof c !== 'object' || c === null) return false
        const obj = c as { chunk_id?: unknown; cita_texto?: unknown }
        return typeof obj.chunk_id === 'number' && typeof obj.cita_texto === 'string'
      })
    : []

  const todosChunks = [
    ...[...rag.pinned, ...rag.retrieved].map(c => ({ ...c, fuente: 'normativa' as const })),
    ...[...jurisRag.pinned, ...jurisRag.retrieved].map(c => ({ ...c, fuente: 'jurisprudencia' as const })),
  ]
  const chunksByPinned = new Map<number, boolean>(todosChunks.map(c => [c.chunk_id, c.was_pinned]))
  const chunksByDoc = new Map<number, string>(todosChunks.map(c => [c.chunk_id, c.documento_id]))
  const chunksByScore = new Map<number, number>(todosChunks.map(c => [c.chunk_id, c.score]))
  const chunksByFuente = new Map<number, 'normativa' | 'jurisprudencia'>(todosChunks.map(c => [c.chunk_id, c.fuente]))

  const validCitas = citas
    .filter(c => validChunkIds.has(c.chunk_id))
    .slice(0, 30) // sanity cap

  if (validCitas.length > 0) {
    const citaRows = validCitas.map((c, i) => ({
      escrito_id: escritoId,
      chunk_id: c.chunk_id,
      documento_id: chunksByDoc.get(c.chunk_id) ?? null,
      cita_texto: c.cita_texto.slice(0, 1000),
      score: chunksByScore.get(c.chunk_id) ?? null,
      was_pinned: chunksByPinned.get(c.chunk_id) ?? false,
      fuente: chunksByFuente.get(c.chunk_id) ?? 'normativa',
      orden: i + 1,
    }))
    const { error: citaErr } = await serviceClient.from('escrito_citas').insert(citaRows)
    if (citaErr) console.error('[escritos-generate] citas insert error', citaErr)
  }

  logLlmCall(guardClient, userId, FUNCTION_NAME, inputBytes)
  return {
    escrito_id: escritoId,
    contenido,
    modelo: MODEL,
    modelo_nombre: nombreModelo(MODEL),
    uso,
    contexto: contextoIa,
    registro_tonal: registro.nombre,
    claves_usadas: claves.length,
    normativa_disponible: rag.pinned.length + rag.retrieved.length,
    normativa_fijada: rag.pinned.length,
    citas_persistidas: validCitas.length,
    citas_descartadas: citas.length - validCitas.length,
  }
}

// ── Entry point ────────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })

  try {
    const apiKey = Deno.env.get('OPENROUTER_API_KEY')
    if (!apiKey) return json(req, { error: 'OPENROUTER_API_KEY no configurada' }, 500)

    const body = await req.json().catch(() => null) as RequestBody | null

    const wantsStream = body?.stream === true

    if (wantsStream) {
      const encoder = new TextEncoder()
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
      const writer = writable.getWriter()

      const sendSSE = (event: string, data: unknown) => {
        const chunk = encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        writer.write(chunk).catch(() => {})
      }

      // Run main logic in background — response is returned immediately
      ;(async () => {
        try {
          sendSSE('progress', { step: 'preparing', message: 'Preparando...' })
          const result = await handleGenerate(req, body, apiKey, (step, message) => {
            sendSSE('progress', { step, message })
          })
          sendSSE('done', result)
        } catch (e: unknown) {
          const err = e as Error & { status?: number }
          sendSSE('error', { error: err.message ?? 'Error interno', status: err.status ?? 500 })
        } finally {
          writer.close().catch(() => {})
        }
      })()

      return new Response(readable, {
        headers: {
          ...corsHeaders(req),
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'X-Accel-Buffering': 'no',
        },
      })
    }

    // Non-stream: JSON response (backward compat para bot de Telegram y otros callers)
    const result = await handleGenerate(req, body, apiKey, () => {})
    return json(req, result)

  } catch (err) {
    console.error('[escritos-generate]', err)
    if (err instanceof HandlerError) return json(req, { error: err.message }, err.status)
    return json(req, { error: err instanceof Error ? err.message : 'Error interno' }, 500)
  }
})
