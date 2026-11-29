// Expediente LM: lectura de los PDF adjuntos a las actuaciones del SAE.
//
// Una sola vez por archivo: se baja con la function `sae-document` (mismas credenciales y caché que el
// visor), se extrae el texto con unpdf y se guarda en `sae_documento_textos`. Con ese texto la IA
// resume la actuación (sae_movements.ai_summary / ai_extracted) y se marca `docs_leidos_at`.
// Después, el chat usa el resumen guardado y lee el texto solo cuando la pregunta pide el detalle.
// No crea tareas automáticas (a diferencia de sae-analyze-movement): esto corre sobre actuaciones viejas.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { extractText, getDocumentProxy } from 'npm:unpdf@0.12.1'
import { PDFDocument } from 'https://esm.sh/pdf-lib@1.17.1'
import { analyzeMovementWithAI } from '../_shared/sae-ai-analyzer.ts'
import { MODELO } from '../_shared/modelos-ia.ts'
import type { CalendarioJudicial } from '../_shared/judicial-calendar.ts'
import { fetchOpenRouter } from '../_shared/openrouter.ts'

// deno-lint-ignore no-explicit-any
type Any = any

// Resumen y transcripción de escaneados (el modelo lee las páginas como imagen): Haiku 5.5,
// diez veces más barato que Haiku 4.5. Razonamiento al mínimo: es transcribir y resumir.
export const MODELO_PDF = MODELO.liviano
const MODELO_RESUMEN = MODELO_PDF
const MODELO_OCR = MODELO_PDF
const RAZONAMIENTO_PDF = { effort: 'low', exclude: true }
const MAX_PAGINAS_OCR = 24
// Se transcribe en tramos de pocas páginas, en paralelo: un PDF entero tarda más de lo que dura un pedido.
const PAGINAS_POR_TRAMO = 4
const MAX_TEXTO_ARCHIVO = 300_000
const EXT_AUDIO_VIDEO = ['.mp3', '.mp4', '.m4a', '.wav', '.ogg', '.opus', '.webm', '.aac', '.flac', '.mov', '.avi', '.mkv']

export interface EntornoLectura {
  admin: SupabaseClient
  authHeader: string
  supabaseUrl: string
  anonKey: string
  apiKey: string
  calendario: CalendarioJudicial
  provider: Record<string, unknown>
}

export interface ResultadoLectura {
  movement_id: string
  /** transcribiendo: hay audio/video de audiencia en proceso (1 a 3 minutos); se completa en otra pasada. */
  estado: 'leida' | 'sin_texto' | 'error' | 'transcribiendo'
  archivos: number
  resumen?: string | null
  error?: string
}

function nombreArchivo(e: Record<string, unknown>): string | null {
  for (const c of [e.nombre, e.name, e.filename, e.fileName, e.label, e.dscr]) {
    if (typeof c === 'string' && c.trim()) return c.trim()
  }
  return null
}

/** Mismos nombres que muestra el visor (frontend: extractAttachments). */
export function adjuntosDe(rawPayload: unknown): string[] {
  const rp = rawPayload as Record<string, unknown> | null
  if (!rp) return []
  const items = [
    ...(Array.isArray(rp.archivos) ? rp.archivos : []),
    ...(Array.isArray(rp.vinculos) ? rp.vinculos : []),
  ].filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
  return [...new Set(items.map(nombreArchivo).filter((x): x is string => !!x))]
}

async function bajar(env: EntornoLectura, movementId: string, fileName: string): Promise<{ bytes: Uint8Array; mime: string }> {
  const res = await fetch(`${env.supabaseUrl}/functions/v1/sae-document`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: env.authHeader, apikey: env.anonKey },
    body: JSON.stringify({ movementId, fileName }),
  })
  if (!res.ok) {
    const t = await res.text().catch(() => '')
    let msg = `SAE respondió ${res.status}`
    try { msg = JSON.parse(t).error ?? msg } catch { /* texto plano */ }
    throw new Error(msg)
  }
  return { bytes: new Uint8Array(await res.arrayBuffer()), mime: res.headers.get('Content-Type') ?? '' }
}

async function textoDePdf(bytes: Uint8Array): Promise<{ texto: string; paginas: number }> {
  const pdf = await getDocumentProxy(bytes)
  const { text, totalPages } = await extractText(pdf, { mergePages: true })
  const texto = (Array.isArray(text) ? text.join('\n') : text).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  return { texto: texto.slice(0, MAX_TEXTO_ARCHIVO), paginas: totalPages }
}

function base64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Transcribe un PDF escaneado por tramos en paralelo. */
async function transcribirPorTramos(env: EntornoLectura, bytes: Uint8Array, fileName: string): Promise<string> {
  const origen = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const total = origen.getPageCount()
  const tramos: Uint8Array[] = []
  for (let desde = 0; desde < total; desde += PAGINAS_POR_TRAMO) {
    const doc = await PDFDocument.create()
    const indices = Array.from({ length: Math.min(PAGINAS_POR_TRAMO, total - desde) }, (_, i) => desde + i)
    for (const p of await doc.copyPages(origen, indices)) doc.addPage(p)
    tramos.push(await doc.save())
  }
  const partes = await Promise.all(tramos.map((t, i) => transcribir(env, t, `${fileName} (parte ${i + 1})`)))
  return partes.join('\n\n').slice(0, MAX_TEXTO_ARCHIVO)
}

/** Transcribe un PDF escaneado (o un tramo). Devuelve el texto o lanza error. */
async function transcribir(env: EntornoLectura, bytes: Uint8Array, fileName: string): Promise<string> {
  const res = await fetchOpenRouter('expediente-lm-pdf', 'https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${env.apiKey}`,
      'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado · Expediente LM (OCR)',
    },
    body: JSON.stringify({
      model: MODELO_OCR,
      max_tokens: 8000,
      reasoning: RAZONAMIENTO_PDF,
      provider: env.provider,
      plugins: [{ id: 'file-parser', pdf: { engine: 'native' } }],
      messages: [
        {
          role: 'system',
          content: 'Transcribís documentos judiciales escaneados. Devolvé solo el texto del documento, fiel y completo, en el orden de lectura, respetando párrafos. Sin comentarios, sin resumir, sin corregir. Firmas, sellos y membretes: [firma], [sello], [membrete]. Lo ilegible: [ilegible].',
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Transcribí este documento.' },
            { type: 'file', file: { filename: fileName, file_data: `data:application/pdf;base64,${base64(bytes)}` } },
          ],
        },
      ],
    }),
  })
  if (!res.ok) throw new Error(`OCR: el modelo respondió ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`)
  const j = await res.json() as { choices?: { message?: { content?: string } }[] }
  const t = j.choices?.[0]?.message?.content?.trim() ?? ''
  if (!t) throw new Error('OCR: respuesta vacía')
  return t.slice(0, MAX_TEXTO_ARCHIVO)
}

// ── Audio y video de audiencias ────────────────────────────────────────────
// Reusa sae-transcribe-audio: baja el archivo del SAE, lo comprime en el VPS (ffmpeg → opus) y lo
// transcribe con Whisper en Groq (USD 0,04 la hora). Es asíncrono: devuelve 202 y deja el texto en
// audiencia_transcripts; la próxima pasada lo copia a sae_documento_textos y resume la actuación.

const EN_CURSO_MAX_MS = 20 * 60_000
const MAX_INTENTOS_AUDIO = 3

type Transcripcion =
  | { estado: 'listo'; fila: Record<string, unknown> }
  | { estado: 'en_curso' }
  | { estado: 'reintentar' }

async function transcripcion(env: EntornoLectura, mov: Any, fileName: string): Promise<Transcripcion> {
  const { data } = await env.admin.from('audiencia_transcripts')
    .select('status, transcript, error_message, created_at')
    .eq('movement_id', mov.id).eq('audio_filename', fileName)
    .order('created_at', { ascending: false }).limit(MAX_INTENTOS_AUDIO)
  const filas = (data ?? []) as Any[]
  const listo = filas.find((f) => f.status === 'completed' && f.transcript)
  if (listo) {
    const texto = String(listo.transcript).slice(0, MAX_TEXTO_ARCHIVO)
    return { estado: 'listo', fila: { estado: 'ok', metodo: 'audio', texto, caracteres: texto.length } }
  }
  const ultimo = filas[0]
  if (ultimo && (ultimo.status === 'pending' || ultimo.status === 'transcribing') &&
    Date.now() - new Date(ultimo.created_at).getTime() < EN_CURSO_MAX_MS) return { estado: 'en_curso' }
  const fallidos = filas.filter((f) => f.status === 'error')
  if (fallidos.length >= MAX_INTENTOS_AUDIO || /excede el límite/i.test(String(ultimo?.error_message ?? ''))) {
    return { estado: 'listo', fila: { estado: 'sin_texto', error: `No se pudo transcribir: ${String(ultimo?.error_message ?? 'error').slice(0, 300)}` } }
  }
  const res = await fetch(`${env.supabaseUrl}/functions/v1/sae-transcribe-audio`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: env.authHeader, apikey: env.anonKey },
    body: JSON.stringify({ source: 'sae_attachment', movement_id: mov.id, file_name: fileName }),
  })
  if (res.ok) return { estado: 'en_curso' }
  console.warn('[expediente-lm] transcripción', res.status, (await res.text().catch(() => '')).slice(0, 200))
  return { estado: 'reintentar' }
}

/** Lee los adjuntos de una actuación que todavía no se leyeron y resume la actuación con ese texto. */
export async function leerActuacion(env: EntornoLectura, mov: Any): Promise<ResultadoLectura> {
  const archivos = adjuntosDe(mov.raw_payload)
  if (!archivos.length) {
    await env.admin.from('sae_movements').update({ docs_leidos_at: new Date().toISOString() }).eq('id', mov.id)
    return { movement_id: mov.id, estado: 'sin_texto', archivos: 0 }
  }

  const { data: previos } = await env.admin.from('sae_documento_textos')
    .select('file_name, estado, texto').eq('movement_id', mov.id)
  const hechos = new Map(((previos ?? []) as Any[]).filter((p) => p.estado !== 'error').map((p) => [p.file_name, p]))

  let errores = 0
  let enCurso = 0
  for (const fileName of archivos) {
    if (hechos.has(fileName)) continue
    const lower = fileName.toLowerCase()
    let fila: Record<string, unknown>
    if (EXT_AUDIO_VIDEO.some((x) => lower.endsWith(x))) {
      // Audio o video de audiencia: se transcribe con el mecanismo existente (sae-transcribe-audio).
      const t = await transcripcion(env, mov, fileName)
      if (t.estado === 'en_curso') { enCurso++; continue }
      if (t.estado === 'reintentar') { errores++; continue }
      fila = t.fila
    } else {
      try {
        const { bytes, mime } = await bajar(env, mov.id, fileName)
        const esPdf = mime.includes('pdf') || lower.endsWith('.pdf') ||
          (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)
        if (!esPdf) fila = { estado: 'no_pdf' }
        else {
          const { texto, paginas } = await textoDePdf(bytes)
          // Casi sin texto por página: es un escaneo (a lo sumo trae el pie o el sello digital).
          const escaneado = texto.length < 40 || texto.length / Math.max(paginas, 1) < 150
          if (!escaneado) fila = { estado: 'ok', metodo: 'texto', texto, paginas, caracteres: texto.length }
          else if (paginas > MAX_PAGINAS_OCR) {
            fila = { estado: 'sin_texto', paginas, caracteres: texto.length, error: `Escaneado de ${paginas} páginas: supera el máximo para transcribir automáticamente (${MAX_PAGINAS_OCR}).` }
          } else {
            const ocr = await transcribirPorTramos(env, bytes, fileName)
            fila = { estado: 'ok', metodo: 'ocr', texto: ocr, paginas, caracteres: ocr.length }
          }
        }
      } catch (e) {
        errores++
        fila = { estado: 'error', error: (e instanceof Error ? e.message : String(e)).slice(0, 500) }
      }
    }
    await env.admin.from('sae_documento_textos').upsert(
      { expediente_id: mov.expediente_id, movement_id: mov.id, file_name: fileName, ...fila },
      { onConflict: 'movement_id,file_name' },
    )
    hechos.set(fileName, { file_name: fileName, ...fila })
  }

  // Audio en transcripción: el resumen se hace cuando esté todo (próxima pasada).
  if (enCurso) return { movement_id: mov.id, estado: 'transcribiendo', archivos: archivos.length }

  const textos = [...hechos.values()].filter((h: Any) => h.estado === 'ok' && h.texto)
  // Si falló la descarga, no se marca como leída: se reintenta la próxima vez.
  if (errores && !textos.length) {
    return { movement_id: mov.id, estado: 'error', archivos: archivos.length, error: 'No se pudieron bajar los archivos del SAE.' }
  }

  let resumen: string | null = mov.ai_summary ?? null
  if (textos.length) {
    const analisis = await analyzeMovementWithAI({
      titulo: mov.titulo, cuerpo: mov.cuerpo, tipo_movimiento: mov.tipo_movimiento, fecha: mov.fecha,
      apiKey: env.apiKey, model: MODELO_RESUMEN,
      documentText: textos.map((t: Any) => `── ${t.file_name} ──\n${t.texto}`).join('\n\n'),
      documentFileNames: textos.map((t: Any) => t.file_name),
      feriaPeriods: env.calendario.ferias, feriados: env.calendario.feriados,
      provider: env.provider, reasoning: RAZONAMIENTO_PDF, temperature: null,
    })
    resumen = analisis.summary
    await env.admin.from('sae_movements').update({
      ai_summary: analisis.summary, ai_extracted: analisis.extracted, ai_suggested_action: analisis.suggested_action,
      ai_model: analisis.model, ai_analyzed_at: new Date().toISOString(), ai_error: null,
      docs_leidos_at: new Date().toISOString(),
    }).eq('id', mov.id)
  } else {
    await env.admin.from('sae_movements').update({ docs_leidos_at: new Date().toISOString() }).eq('id', mov.id)
  }
  return { movement_id: mov.id, estado: textos.length ? 'leida' : 'sin_texto', archivos: archivos.length, resumen }
}

/** Texto guardado de los adjuntos de una actuación, para responder con el detalle. */
export async function textosGuardados(db: SupabaseClient, movementId: string, max = 140_000): Promise<{ archivo: string; texto: string }[]> {
  const { data } = await db.from('sae_documento_textos')
    .select('file_name, texto').eq('movement_id', movementId).eq('estado', 'ok').order('created_at')
  let resto = max
  const out: { archivo: string; texto: string }[] = []
  for (const r of (data ?? []) as Any[]) {
    if (resto <= 0) break
    const t = String(r.texto ?? '')
    out.push({ archivo: r.file_name, texto: t.length > resto ? `${t.slice(0, resto)}\n[… texto truncado …]` : t })
    resto -= t.length
  }
  return out
}
