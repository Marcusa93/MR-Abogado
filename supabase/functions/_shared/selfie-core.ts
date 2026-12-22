// Tarjetas para grabar en selfie (22/12/2026, Marco: «algo para grabar fácil, sin trípode, sin tantas tomas, sentado o
// caminando modo selfie, reflexivo»). De los 8 guiones por tomas que llegaron entre el 01 y el 19/12/2026 no se grabó
// ninguno: pedían trípode, otra persona y hasta nueve tomas. Una tarjeta es UNA toma: la primera frase para decir tal
// cual, dos o tres ideas para contar con sus palabras y con qué cerrar. Sin APIs de Deno: se testea con vitest.

export interface EjeSelfie { id: string; nombre: string; guia: string }

/** De qué habla Marco: lo que lo distingue de otra cuenta de abogados. */
export const EJES_SELFIE: EjeSelfie[] = [
  { id: 'tribunales', nombre: 'Tribunales por dentro', guia: 'Cómo es de verdad el día a día en tribunales: la espera, los pasillos, el lenguaje, lo que la gente no ve de un juicio.' },
  { id: 'injusticia', nombre: 'Injusticias de todos los días', guia: 'Algo que la gente acepta como normal y no debería: en el trabajo, un alquiler, un banco, una compra, una familia. Con la bronca justa y qué se puede hacer.' },
  { id: 'ia', nombre: 'IA y derecho', guia: 'Lo que la inteligencia artificial cambia para un abogado o para quien tiene un juicio, dicho por alguien que la usa todos los días. Una herramienta, un error, un límite.' },
  { id: 'gobierno', nombre: 'IA en gobiernos locales', guia: 'Cómo un municipio o una provincia puede usar la tecnología para atender mejor al vecino, y qué riesgos tiene. Sin partidos ni nombres de políticos.' },
  { id: 'oficio', nombre: 'Lo que aprendí siendo abogado', guia: 'Una reflexión del oficio: escuchar a un cliente, decirle que no a un juicio, perder, llegar a un acuerdo, enseñar.' },
]

export const LUGARES_SELFIE = ['caminando', 'sentado', 'auto'] as const
export type LugarSelfie = typeof LUGARES_SELFIE[number]
const LUGAR: Record<LugarSelfie, string> = {
  caminando: 'Caminando, celular en la mano, brazo estirado.',
  sentado: 'Sentado, celular en la mano o apoyado en algo.',
  auto: 'En el auto estacionado, celular en la mano. Nunca manejando.',
}
export const comoSelfie = (lugar?: string | null) => LUGAR[(lugar ?? '') as LugarSelfie] ?? LUGAR.sentado

/** Los ejes de una semana: todos si entran; si no, rotan con el número de semana para que no falte siempre el mismo. */
export function ejesDeLaSemana(cantidad: number, semana: number): EjeSelfie[] {
  return Array.from({ length: cantidad }, (_, i) => EJES_SELFIE[(semana * cantidad + i) % EJES_SELFIE.length])
}

export const SELFIE_SYSTEM = `Preparás tarjetas para que el abogado Marco Rossi (Tucumán, Argentina) se grabe con el celular en la mano, en una sola toma de 30 a 60 segundos. Marco es litigante, docente y experto en inteligencia artificial aplicada al derecho y a gobiernos locales. Es reflexivo: piensa en voz alta, con opinión propia. No es un locutor ni un vendedor.

Cada tarjeta trae poco texto. Marco no memoriza: dice la primera frase y después habla.

- "ganchos": tres primeras frases distintas para la misma idea, de la más fuerte a la más suave: una que contradiga lo que la mayoría cree, una con una situación concreta y una con una opinión. Marco elige una y la dice tal cual. Hasta 14 palabras cada una. Cada una afirma algo, se entiende sin contexto y cumple lo que promete. Nunca una pregunta, un saludo ni «hoy les quiero hablar de».
- "ideas": dos o tres, en el orden en que se cuentan. Cada una de hasta 18 palabras, hablada, con un ejemplo de la vida real. Es una guía para que él la diga a su manera.
- "cierre": la frase para terminar, hasta 16 palabras. Una idea que dan ganas de mandarle el video a alguien. Sin pedir seguidores, likes ni consultas.
- "titulo": hasta 7 palabras, como lo diría una persona. Sin jerga: si un término es técnico, va explicado o no va.
- "lugar": "caminando", "sentado" o "auto".

Reglas:
- Una sola idea por tarjeta. Si hacen falta tres pasos o una lista, es otro formato.
- No inventes anécdotas, clientes, fallos, cifras ni experiencias de Marco. Si la tarjeta gana con una historia, pedísela entre corchetes: [contá una vez que…].
- Sin artículos de ley, montos ni plazos: los datos exactos necesitan control y acá se habla de corrido.
- No acuses ni nombres a jueces, funcionarios, políticos, colegas ni empresas. Se critica la práctica.
- No prometas resultados.
- Castellano rioplatense, con voseo. Sin signos de apertura (¿ ¡), sin emojis, sin «no es X, es Y» y sin frases de motivación.

Devolvé solo un JSON: { "tarjetas": [ { "eje": "id del eje", "titulo": "", "ganchos": ["", "", ""], "ideas": ["", ""], "cierre": "", "lugar": "" } ] }`

export interface TarjetaSelfie { eje: string; titulo: string; ganchos: string[]; ideas: string[]; cierre: string; lugar: LugarSelfie }

const limpio = (x: unknown, max: number) => String(x ?? '').replace(/[¿¡]/g, '').replace(/\s+/g, ' ').trim().slice(0, max)

/** Control de la primera frase: por qué no sirve para abrir un video (vacío si sirve). */
export function problemasGancho(g: string): string[] {
  const out: string[] = []
  const n = g.split(/\s+/).filter(Boolean).length
  if (n < 4) out.push('muy corta')
  if (n > 16) out.push('muy larga')
  if (/\?/.test(g)) out.push('es una pregunta')
  if (/^(hola|buenas|buen día|soy |hoy |en este video|te cuento|les cuento|sab[ée]s|sab[ií]as)/i.test(g.trim())) out.push('arranca con una fórmula')
  if (/\[|\]/.test(g)) out.push('tiene un hueco para completar')
  return out
}

/** Lee lo que devolvió la IA. Una tarjeta sin un gancho que pase el control o con menos de dos ideas no sirve para grabar. */
export function leerTarjetas(crudo: unknown, max: number): TarjetaSelfie[] {
  const lista = (crudo as { tarjetas?: unknown } | null)?.tarjetas
  if (!Array.isArray(lista)) return []
  return lista.map((t) => {
    const x = (t ?? {}) as Record<string, unknown>
    const lugar = String(x.lugar ?? '') as LugarSelfie
    return {
      eje: EJES_SELFIE.some((e) => e.id === x.eje) ? String(x.eje) : 'oficio',
      titulo: limpio(x.titulo, 90),
      ganchos: (Array.isArray(x.ganchos) ? x.ganchos : []).map((g) => limpio(g, 160)).filter((g) => g && !problemasGancho(g).length).slice(0, 3),
      ideas: (Array.isArray(x.ideas) ? x.ideas : []).map((i) => limpio(i, 220)).filter(Boolean).slice(0, 3),
      cierre: limpio(x.cierre, 180),
      lugar: LUGARES_SELFIE.includes(lugar) ? lugar : 'sentado' as LugarSelfie,
    }
  }).filter((t) => t.titulo && t.ganchos.length && t.ideas.length >= 2).slice(0, max)
}

/** Lo que ve la IA: los ejes de la semana, qué pasa en el estudio, lo que anduvo y lo que no hay que repetir. */
export function pedidoSelfie(o: { ejes: EjeSelfie[]; temas: string[]; mejores: string[]; repetidos: string[] }): string {
  return [
    `Escribí ${o.ejes.length} tarjetas, una por cada eje y en este orden:\n${o.ejes.map((e, i) => `${i + 1}. ${e.id} (${e.nombre}): ${e.guia}`).join('\n')}`,
    o.temas.length ? `Por lo que más consultan en el estudio (sirve para que los ejemplos sean reales): ${o.temas.join(', ')}.` : '',
    o.mejores.length ? `Lo que mejor anduvo en su Instagram: ${o.mejores.map((m) => `«${m}»`).join(', ')}.` : '',
    o.repetidos.length ? `Ya se hizo, no lo repitas: ${o.repetidos.map((m) => `«${m}»`).join(', ')}.` : '',
    'Variá el lugar entre las tarjetas.',
  ].filter(Boolean).join('\n\n')
}
