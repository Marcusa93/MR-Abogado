// Guion de un video antes de producirlo (06/12/2026, pedido de Marco: aprobar el guion, o al menos su objetivo,
// antes de gastar en voz, 3D y render). Puro, sin Deno: lo testea vitest (frontend/src/test/guion-video.test.ts).
//
// Circuito (reels-fabrica 'video'): guion → auditoría → video_guiones 'esperando' → aviso a Marco con
//   Aprobar y producir (vg_ok) · Corregir (vg_cor: responde con texto o audio, la IA lo reescribe y vuelve a auditar)
//   · Editar yo (vg_yo: manda el texto para copiar; responde con el texto entero o con «viejo → nuevo») · Descartar (vg_no).
// Recién con el OK se produce (voz, director 3D, render): antes no se gasta más que el texto.

export interface EscenaGuion { locucion: string }
export interface GuionEditable {
  titulo: string
  escenas: EscenaGuion[]
  caption: string
  hashtags: string
  por_que: string
}

/** Segundos aproximados de locución (2,6 palabras por segundo, el ritmo de la voz de Marco). */
export function duracionGuion(g: GuionEditable): number {
  const palabras = g.escenas.map((e) => e.locucion.trim().split(/\s+/).filter(Boolean).length).reduce((a, b) => a + b, 0)
  return Math.round(palabras / 2.6)
}

/** Las líneas del aviso: objetivo, frase central y el guion escena por escena (lo que va a decir la voz). */
export function lineasGuion(g: GuionEditable, extra: { frase_central?: string | null; version?: number; cambios?: string | null } = {}): string[] {
  const escenas = g.escenas.map((e, i) => `${i + 1}. ${e.locucion.trim()}`).join('\n')
  return [
    extra.cambios ? `Cambios: ${extra.cambios}` : '',
    g.por_que ? `Objetivo: ${g.por_que.trim()}` : '',
    extra.frase_central ? `Frase central: ${extra.frase_central.trim()}` : '',
    `Guion (${g.escenas.length} escenas, unos ${duracionGuion(g)} s${extra.version && extra.version > 1 ? `, versión ${extra.version}` : ''}):\n${escenas}`,
    'Para cambiarlo: «Corregir» y contame qué (texto o audio), o «Editar yo» y respondé con el texto corregido o con «viejo → nuevo».',
  ].filter(Boolean)
}

/** El guion como texto plano para copiar y editar a mano (lo que manda «Editar yo»). */
export function guionComoTexto(g: GuionEditable): string {
  return [`Título: ${g.titulo}`, ...g.escenas.map((e, i) => `${i + 1}. ${e.locucion.trim()}`)].join('\n')
}

export interface EdicionManual<G extends GuionEditable = GuionEditable> { guion: G; resumen: string; noEncontrado: string[] }

/** «viejo → nuevo», «cambiá X por Y», «sacá X» (una por línea). Vacío si el texto no tiene ninguna. */
export function reemplazosDe(texto: string): { viejo: string; nuevo: string }[] {
  const out: { viejo: string; nuevo: string }[] = []
  const limpiar = (s: string) => s.trim().replace(/^[«"“']+|[»"”']+$/g, '').trim()
  for (const linea of texto.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean)) {
    let m = /^(.+?)\s*(?:→|->|=>)\s*(.*)$/.exec(linea)
    if (m) { out.push({ viejo: limpiar(m[1]), nuevo: limpiar(m[2]) }); continue }
    m = /^(?:cambi[aá]|reemplaz[aá])\s+(.+?)\s+por\s+(.+)$/i.exec(linea)
    if (m) { out.push({ viejo: limpiar(m[1]), nuevo: limpiar(m[2]) }); continue }
    m = /^(?:sac[aá]|borr[aá]|quit[aá])\s+(.+)$/i.exec(linea)
    if (m) out.push({ viejo: limpiar(m[1]), nuevo: '' })
  }
  return out.filter((r) => r.viejo.length >= 2)
}

/** El texto entero, como lo manda «Editar yo»: «Título: …» y una línea numerada por escena. */
export function versionCompleta<G extends GuionEditable>(actual: G, texto: string): G | null {
  const lineas = texto.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean)
  const escenas = lineas.map((l) => /^(\d{1,2})[.)-]\s*(.+)$/.exec(l)).filter((m): m is RegExpExecArray => !!m)
  // Tiene que traer al menos la mitad de las escenas numeradas para tomarlo como el guion entero.
  if (escenas.length < Math.max(2, Math.ceil(actual.escenas.length / 2))) return null
  const titulo = lineas.map((l) => /^t[ií]tulo:\s*(.+)$/i.exec(l)?.[1]).find(Boolean)
  // Sin el «Título:» de «Editar yo» y con otra cantidad de escenas, son indicaciones por parte: van a la IA.
  if (!titulo && escenas.length !== actual.escenas.length) return null
  const nuevas = escenas.map((m, i) => ({ ...(actual.escenas[Number(m[1]) - 1] ?? actual.escenas[i] ?? {}), locucion: m[2].trim() }) as G['escenas'][number])
  return { ...actual, titulo: titulo?.trim() || actual.titulo, escenas: nuevas }
}

/**
 * Corrección a mano, sin IA (como en LinkedIn): el texto entero o los reemplazos. Null si el mensaje no es una edición
 * (entonces es un pedido para la IA).
 */
/**
 * Marcas de que el mensaje son indicaciones y no el texto final: «queda igual», «como estaba», «el inicial», «blabla»,
 * «…», «etc.». Marco corrige así (06/12/2026): numera las partes y dice qué cambia y qué queda.
 */
export function esIndicacion(texto: string): boolean {
  return /\bbla\s*bla|\bqueda(?:n)?\s+(?:igual|como|lo mismo)|\bigual\s+(?:que|a)\b|\bcomo\s+(?:estaba|antes|est[aá])\b|\b(?:el|la|lo)\s+(?:inicial|original|anterior)\b|\bsin cambios\b|\b[ií]dem\b|\betc\b|…|\.\.\./i.test(texto)
}

export function editarAMano<G extends GuionEditable>(actual: G, texto: string): EdicionManual<G> | null {
  if (esIndicacion(texto)) return null
  const completa = versionCompleta(actual, texto)
  if (completa) return { guion: completa, resumen: 'Guion reemplazado por tu versión', noEncontrado: [] }
  const reemplazos = reemplazosDe(texto)
  if (!reemplazos.length) return null
  const g: G = { ...actual, escenas: actual.escenas.map((e) => ({ ...e })) }
  const noEncontrado: string[] = []
  let hechos = 0
  for (const { viejo, nuevo } of reemplazos) {
    const re = new RegExp(viejo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    let hubo = false
    const cambiar = (s: string) => {
      if (!re.test(s)) return s
      hubo = true
      re.lastIndex = 0
      return s.replace(re, nuevo).replace(/\s{2,}/g, ' ').replace(/\s+([,.;:])/g, '$1').trim()
    }
    for (const e of g.escenas) e.locucion = cambiar(e.locucion)
    g.titulo = cambiar(g.titulo)
    g.caption = cambiar(g.caption)
    if (hubo) hechos++
    else noEncontrado.push(viejo)
  }
  if (!hechos) return { guion: actual, resumen: '', noEncontrado }
  g.escenas = g.escenas.filter((e) => e.locucion.trim().length > 0)
  return { guion: g, resumen: `${hechos} ${hechos === 1 ? 'cambio aplicado' : 'cambios aplicados'}`, noEncontrado }
}

/** El pedido para la IA cuando Marco pide un cambio (se suma al mensaje del guionista). */
export function pedidoDeCambio(actual: GuionEditable, cambio: string): string {
  return [
    'Este es el guion actual del video, escena por escena:',
    `Título: ${actual.titulo}\n${actual.escenas.map((e, i) => `${i + 1}. ${e.locucion.trim()}`).join('\n')}`,
    `Texto de la publicación: ${actual.caption}`,
    `Marco Rossi (el abogado del estudio) pide estos cambios:\n${cambio.trim()}`,
    [
      'Cómo leerlos: si numera, cada número es una parte del guion en el orden en que él lo cuenta (puede juntar o',
      'separar escenas). «Queda igual», «como estaba», «el inicial» o «igual que la propuesta» quieren decir que esa',
      'parte conserva el texto actual. «Blabla», «…» o «etc.» quieren decir que el resto de esa frase sigue como estaba.',
      'Lo que él escribe es la idea: redactalo como locución completa, para leer en voz alta, con su sentido jurídico',
      'exacto. Nunca copies «blabla», «queda igual» ni marcas parecidas. Conservá lo que no pidió cambiar y devolvé el',
      'guion completo con el mismo formato JSON de siempre (también el texto de la publicación, si los cambios lo tocan).',
    ].join(' '),
  ].join('\n\n')
}

export interface CorreccionGuardada { texto: string; manual: boolean; at: string }

/**
 * Lo que Marco corrigió en guiones anteriores, como criterio para el guionista (06/12/2026: «hasta que el sistema
 * vaya aprendiendo más derecho»). Las más nuevas primero, sin repetidas, hasta `max` caracteres. Vacío si no hay.
 */
export function criterioDeCorrecciones(filas: { titulo: string; correcciones: CorreccionGuardada[] }[], max = 2500): string {
  const items = filas.flatMap((f) => (f.correcciones ?? []).map((c) => ({ ...c, titulo: f.titulo })))
    .filter((c) => c.texto?.trim().length >= 3)
    .sort((a, b) => b.at.localeCompare(a.at))
  const vistos = new Set<string>()
  const lineas: string[] = []
  let largo = 0
  for (const c of items) {
    const texto = c.texto.trim().replace(/\s+/g, ' ').slice(0, 400)
    const clave = texto.toLowerCase()
    if (vistos.has(clave)) continue
    vistos.add(clave)
    const linea = `- En «${c.titulo}»${c.manual ? ' (lo cambió a mano)' : ''}: ${texto}`
    if (largo + linea.length > max) break
    lineas.push(linea)
    largo += linea.length
  }
  if (!lineas.length) return ''
  return [
    'Criterio del estudio: estas son correcciones que Marco Rossi (el abogado) hizo a guiones anteriores. Aplicá lo que',
    'corresponda a este guion (la vía jurídica que agrega, el tono, lo que saca), sin copiar textos de otros casos:',
    ...lineas,
  ].join('\n')
}
