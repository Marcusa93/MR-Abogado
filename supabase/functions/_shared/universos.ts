// Biblias de los universos visuales (constitución audiovisual, arts. 10 y 21 a 23: docs/contenidos/). Un universo es
// el mundo de una pieza: paleta, letra, cámara, ritmo, personajes que vuelven, sonido y lo que no entra. Las piezas de
// un mismo universo se reconocen como de la misma cuenta aunque cambie el tema. Rigen solo lo que hace el sistema; los
// videos que Marco graba van con su propia voz y cámara.
//
// Cada etapa toma solo lo suyo (no la biblia entera): el guion, `reglasGuion`; el dibujo, `continuidadImagen`; la
// fábrica, `musicaDe`. Sin APIs de Deno: lo testea vitest desde frontend/src/test/universos.test.ts.

export type IdUniverso = 'institucional' | 'explicativo' | 'escenario'

export interface Personaje {
  id: string
  /** Para el guion: quién es. */
  quien: string
  /** Para el modelo de imágenes, en inglés y siempre igual: así se parece de una escena a otra. */
  aspecto: string
}

export interface BibliaUniverso {
  nombre: string
  /** Para qué piezas es. */
  para: string
  paleta: { fondo: string; texto: string; acento: string; apoyo: string }
  letra: string
  /** Cómo se mueve la cámara y cómo se encuadra. */
  camara: string
  /** Cuánto dura cada plano y cuándo se corta. */
  ritmo: string
  personajes: Personaje[]
  /** Lugares que vuelven, en inglés para las imágenes. */
  lugares: string[]
  musica: {
    /** Etiquetas del banco de música (banco_medios tipo 'musica') que sirven, en orden de preferencia. */
    etiquetas: string[]
    /** Volumen de la música donde no habla nadie (0 a 1); bajo la voz, la fábrica la baja sola. */
    volumen: number
    animo: string
  }
  /** Lo que no entra nunca en este universo. */
  prohibido: string[]
}

const PALETA_ESTUDIO = { fondo: '#0a1929', texto: '#ffffff', acento: '#66accc', apoyo: '#f2b544' }

export const UNIVERSOS: Record<IdUniverso, BibliaUniverso> = {
  institucional: {
    nombre: 'Institucional',
    para: 'historias, publicaciones, carruseles y reels de placa con la marca del estudio',
    paleta: PALETA_ESTUDIO,
    letra: 'Montserrat: títulos en negrita, cuerpo regular; una palabra clave resaltada en el acento',
    camara: 'fija; el fondo con un acercamiento lento; nada de giros ni sacudones',
    ritmo: 'una idea por placa; cada texto queda en pantalla lo que tarda en leerse dos veces',
    personajes: [],
    lugares: ['law office desk with documents', 'courthouse facade in Tucumán, Argentina', 'city street at dusk'],
    musica: { etiquetas: ['institucional', 'piano', 'suave'], volumen: 0.22, animo: 'sobria y cálida, piano o cuerdas suaves, sin batería marcada' },
    prohibido: ['memes', 'emojis', 'tipografías de fantasía', 'colores fuera de la paleta', 'fotos de personas reconocibles'],
  },
  explicativo: {
    nombre: 'Explicativo ilustrado',
    para: 'videos por escenas dibujados que cuentan un problema legal común y qué hacer',
    paleta: PALETA_ESTUDIO,
    letra: 'subtítulos grandes de 1 a 3 palabras (Montserrat), en blanco con borde; título arriba los primeros 4 segundos',
    camara: 'acercamiento suave en cada escena; algún paneo corto si la escena lo pide; sin cortes dentro de una escena',
    ritmo: 'una escena por idea, de 4 a 8 segundos; se corta cuando cambia la idea, no antes',
    personajes: [
      {
        id: 'trabajador',
        quien: 'Martín, un trabajador de unos 35 años (empleado, operario o repartidor según el tema)',
        aspecto: 'Martín: a man in his mid-30s, short dark hair, light stubble, navy work polo shirt, friendly tired expression',
      },
      {
        id: 'jubilada',
        quien: 'Norma, una jubilada de unos 68 años',
        aspecto: 'Norma: a woman in her late 60s, short grey wavy hair, round glasses, teal cardigan over a white blouse',
      },
      {
        id: 'familia',
        quien: 'Laura, una madre de unos 40 años',
        aspecto: 'Laura: a woman around 40, shoulder-length brown hair in a low ponytail, mustard sweater, warm determined look',
      },
      {
        id: 'abogado',
        quien: 'una abogada o un abogado del estudio, siempre de espaldas o de perfil (nunca Marco ni nadie real)',
        aspecto: 'a lawyer seen from behind or in profile, navy blazer, no recognizable face',
      },
    ],
    lugares: [
      'small kitchen table with papers and a cup of mate',
      'office of a small company in Tucumán',
      'waiting room of a public office (ANSES-like, no logos)',
      'law office with bookshelves and warm desk lamp',
    ],
    musica: { etiquetas: ['explicativo', 'lofi', 'calida', 'suave'], volumen: 0.18, animo: 'cálida y en movimiento, lo-fi o pulso suave, que no tape la voz' },
    prohibido: ['texto o números dentro del dibujo', 'logos o marcas', 'personas reales o famosas', 'escenas violentas', 'caras de sufrimiento exagerado'],
  },
  escenario: {
    nombre: 'Escenario 3D',
    para: 'videos por escenas en un mundo 3D low-poly propio, renderizado entero en Blender (sin IA de imagen ni de video)',
    paleta: { fondo: '#10151c', texto: '#ffffff', acento: '#66accc', apoyo: '#f2b544' },
    letra: 'subtítulos grandes de 1 a 3 palabras (Montserrat); el título entra con la primera toma; etiquetas blancas en el espacio 3D',
    camara: 'un solo mundo continuo; un movimiento lento por toma (acercarse, pasar al costado, subir); corte seco entre tomas',
    ritmo: 'una toma por idea, lo que dura la voz; los objetos hacen lo que se dice (aparecen, se parten, la balanza se inclina)',
    personajes: [],
    lugares: [
      'calle de Tucumán con tribunales, edificios y una vereda',
      'sala de audiencias con estrado y bancos',
      'estudio jurídico con escritorio, estantes y ventana',
      'oficina de atención al público con sala de espera',
      'obra en construcción con grúa',
    ],
    musica: { etiquetas: ['escenario', 'cinematica', 'ambiente'], volumen: 0.2, animo: 'liviana y en movimiento, pulso suave, que no tape la voz' },
    prohibido: ['logos o marcas', 'nombres de empresas o personas reales', 'cifras que no diga la voz', 'violencia'],
  },
}

export const IDS_UNIVERSOS = Object.keys(UNIVERSOS) as IdUniverso[]

export function esUniverso(v: unknown): v is IdUniverso {
  return typeof v === 'string' && (IDS_UNIVERSOS as string[]).includes(v)
}

/** El universo que corresponde: el pedido, si es uno; si no, el video por escenas es explicativo y lo demás institucional. */
export function universoDe(tipo: 'escenas' | 'pieza', pedido?: unknown): IdUniverso {
  if (esUniverso(pedido)) return pedido
  return tipo === 'escenas' ? 'explicativo' : 'institucional'
}

/** Para el guionista: cómo se ve y suena el universo, y los personajes que puede usar. Corto a propósito. */
export function reglasGuion(id: IdUniverso): string {
  const u = UNIVERSOS[id]
  return [
    `Universo «${u.nombre}» (${u.para}).`,
    `Cámara: ${u.camara}. Ritmo: ${u.ritmo}.`,
    u.personajes.length
      ? `Personajes que vuelven (usá uno solo por video, el que corresponda al tema, y en "prompt_imagen" copiá su descripción tal cual para que se vea igual en todas las escenas):\n${u.personajes.map((p) => `- ${p.quien} → "${p.aspecto}"`).join('\n')}`
      : 'Sin personajes en primer plano.',
    `Lugares que vuelven (preferilos, en inglés en "prompt_imagen"): ${u.lugares.join('; ')}.`,
    `No entra: ${u.prohibido.join(', ')}.`,
  ].join('\n')
}

/**
 * Lo que se le suma a cada pedido de imagen del universo para que las escenas se parezcan entre sí: la paleta y, si
 * la escena nombra a un personaje por su nombre, su descripción fija (por si el guionista no la copió).
 */
export function continuidadImagen(id: IdUniverso, prompt: string): string {
  const u = UNIVERSOS[id]
  const faltan = u.personajes.filter((p) => {
    const nombre = p.aspecto.split(':')[0]
    return nombre && !nombre.includes(' ') && new RegExp(`\\b${nombre}\\b`, 'i').test(prompt) && !prompt.includes(p.aspecto)
  })
  const extra = faltan.map((p) => p.aspecto).join('; ')
  return [prompt.trim(), extra, `consistent color palette ${u.paleta.fondo}, ${u.paleta.acento} and ${u.paleta.apoyo}`]
    .filter(Boolean).join('. ')
}

/** Qué música busca la fábrica en el banco y a qué volumen. */
export function musicaDe(id: IdUniverso): BibliaUniverso['musica'] {
  return UNIVERSOS[id].musica
}

export interface PistaBanco {
  id: string
  ruta: string
  etiquetas: string[]
  usos: number
  ultimo_uso: string | null
}

/**
 * Orden de las pistas del banco para un universo: primero las etiquetadas con el universo, después las que comparten
 * más etiquetas de su música; a igualdad, la menos usada y la usada hace más tiempo (que no suene siempre la misma).
 * Una pista que no comparte ninguna etiqueta no entra.
 */
export function ordenarPistas(pistas: PistaBanco[], id: IdUniverso): PistaBanco[] {
  const buscadas = musicaDe(id).etiquetas
  const puntaje = (p: PistaBanco) => {
    const et = p.etiquetas.map((e) => e.toLowerCase())
    return (et.includes(id) ? 10 : 0) + buscadas.filter((b) => et.includes(b)).length
  }
  return pistas.filter((p) => puntaje(p) > 0).sort((a, b) =>
    puntaje(b) - puntaje(a) || a.usos - b.usos || (a.ultimo_uso ?? '').localeCompare(b.ultimo_uso ?? ''))
}
