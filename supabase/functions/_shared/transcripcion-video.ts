// Audio de un video y transcripción con tiempos.
//
// extraerAudio: el compresor de audio de la VPS (vps/audio-compressor, el mismo que usa
//   contenido-desde-video) recibe el video y devuelve Opus mono 16 kHz, liviano para Whisper.
//   El video puede ir como ReadableStream: así no se carga entero en la memoria de la function.
// transcribirConTiempos: Whisper con response_format=verbose_json (segmentos con inicio y fin).
//   Groq whisper-large-v3-turbo y, si falla, OpenAI whisper-1 (igual que consulta-transcribir).
//
// Sin APIs de Deno: las claves y el registro del costo los pasa quien llama.

export interface SegmentoTranscripcion {
  inicio: number
  fin: number
  texto: string
}

export interface Transcripcion {
  texto: string
  segmentos: SegmentoTranscripcion[]
  /** Duración del audio en segundos (la del video). */
  duracion: number
  modelo: string
}

interface SegmentoWhisper {
  text?: string
  start?: number
  end?: number
  no_speech_prob?: number
  avg_logprob?: number
  compression_ratio?: number
}

// Frases que Whisper inventa sobre silencio o música
const ALUCINACIONES = [
  /subt[ií]tulos? (realizados|hechos|por)/i, /amara\.org/i, /gracias por (ver|mirar)/i,
  /suscr[ií]bete/i, /no olvides suscribirte/i, /^\s*(\.|…|gracias\.?|m[uú]sica|\[.*\])\s*$/i,
]

export function limpiarSegmentos(raw: SegmentoWhisper[]): SegmentoTranscripcion[] {
  return raw
    .filter((s) => !((s.no_speech_prob ?? 0) > 0.6 && (s.avg_logprob ?? 0) < -0.8))
    .filter((s) => (s.compression_ratio ?? 0) < 2.6)
    .map((s) => ({ inicio: Number(s.start ?? 0), fin: Number(s.end ?? 0), texto: (s.text ?? '').replace(/\s+/g, ' ').trim() }))
    .filter((s) => s.texto && Number.isFinite(s.inicio) && Number.isFinite(s.fin) && s.fin > s.inicio)
    .filter((s) => !ALUCINACIONES.some((re) => re.test(s.texto)))
    .sort((a, b) => a.inicio - b.inicio)
}

export async function extraerAudio(compresorUrl: string, token: string, video: BodyInit): Promise<ArrayBuffer> {
  const r = await fetch(`${compresorUrl.replace(/\/$/, '')}/compress`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
    body: video,
  })
  if (!r.ok) {
    const detalle = (await r.text().catch(() => '')).slice(0, 160)
    throw new Error(r.status === 413 || /demasiado grande/i.test(detalle)
      ? 'El video es demasiado grande para extraer el audio (máximo 300 MB).'
      : `No se pudo extraer el audio del video (${r.status}${detalle ? `: ${detalle}` : ''}).`)
  }
  return await r.arrayBuffer()
}

export async function transcribirConTiempos(
  audio: ArrayBuffer,
  claves: { groq?: string | null; openai?: string | null },
  registrarCosto?: (modelo: string, costoUsd: number) => void,
): Promise<Transcripcion> {
  const intentos = [
    { url: 'https://api.groq.com/openai/v1/audio/transcriptions', key: claves.groq, model: 'whisper-large-v3-turbo', usdPorSeg: 0.04 / 3600 },
    { url: 'https://api.openai.com/v1/audio/transcriptions', key: claves.openai, model: 'whisper-1', usdPorSeg: 0.0001 },
  ]
  let ultimoError = 'No hay proveedor de transcripción (GROQ_API_KEY u OPENAI_API_KEY).'
  for (const p of intentos) {
    if (!p.key) continue
    const f = new FormData()
    f.append('file', new Blob([audio], { type: 'audio/ogg' }), 'audio.ogg')
    f.append('model', p.model)
    f.append('language', 'es')
    f.append('response_format', 'verbose_json')
    f.append('temperature', '0')
    const r = await fetch(p.url, { method: 'POST', headers: { Authorization: `Bearer ${p.key}` }, body: f })
    if (!r.ok) {
      ultimoError = `Transcripción ${p.model} ${r.status}: ${(await r.text().catch(() => '')).slice(0, 160)}`
      console.warn('[transcripcion-video]', ultimoError)
      continue
    }
    const d = await r.json() as { text?: string; segments?: SegmentoWhisper[]; duration?: number }
    const segmentos = limpiarSegmentos(d.segments ?? [])
    const duracion = typeof d.duration === 'number' && d.duration > 0 ? d.duration : (segmentos[segmentos.length - 1]?.fin ?? 0)
    if (registrarCosto && duracion) registrarCosto(p.model, duracion * p.usdPorSeg)
    return { texto: (d.text ?? '').trim(), segmentos, duracion, modelo: p.model }
  }
  throw new Error(ultimoError)
}
