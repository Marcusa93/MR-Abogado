// Parte pura de los fondos de stock (sin APIs de Deno): el tipo, la clave para no repetir y el orden de los
// candidatos. La usa stock-videos.ts y la testea vitest desde frontend/src/test/propuestas-core.test.ts.

export type TipoFondo = 'video' | 'foto'

export interface FondoStock {
  /** 'estudio': banco propio (banco_medios); url y miniatura son links de Storage que hay que firmar. */
  proveedor: 'pixabay' | 'estudio'
  tipo: TipoFondo
  id: string
  url: string           // mp4 o jpg directo, el de mejor resolución disponible
  ancho: number
  alto: number
  duracion: number      // segundos (0 en las fotos)
  miniatura: string     // imagen chica y estable para mostrar en la app
  vista?: string        // imagen mediana para Telegram (en las fotos vence a las 24 h)
  etiquetas: string
  autor: string
  pagina: string        // página en Pixabay (atribución)
}

export function claveFondo(f: Pick<FondoStock, 'proveedor' | 'tipo' | 'id'>): string {
  return `${f.proveedor}:${f.tipo}:${f.id}`
}

/**
 * Etiquetas que dejan afuera un fondo: personas o caras (no publicamos gente reconocible), marcas y monedas de
 * otros países. Pixabay devuelve las etiquetas en el idioma de la búsqueda: van en los dos.
 */
const PROHIBIDAS = new Set([
  'face', 'faces', 'portrait', 'selfie', 'model', 'man', 'men', 'woman', 'women', 'girl', 'boy', 'people', 'person',
  'beard', 'actor', 'actress', 'apple', 'iphone', 'macbook', 'logo', 'brand', 'dollar', 'dollars', 'usd', 'euro', 'euros',
  'cara', 'rostro', 'retrato', 'modelo', 'hombre', 'hombres', 'mujer', 'mujeres', 'chica', 'chico', 'gente', 'persona',
  'personas', 'barba', 'actriz', 'marca', 'dolar', 'dolares',
  // Caras y expresiones que Pixabay etiqueta sin decir "hombre" o "mujer".
  'eye', 'eyes', 'guy', 'businessman', 'businesswoman', 'human', 'adult', 'child', 'kid', 'baby', 'senior', 'elderly',
  'expression', 'emotion', 'stress', 'anxiety', 'despair', 'headache', 'christmas', 'xmas', 'santa',
  'ojo', 'ojos', 'humano', 'adulto', 'nino', 'nina', 'bebe', 'anciano', 'anciana', 'empresario', 'empresaria',
  'expresion', 'emocion', 'estres', 'ansiedad', 'navidad', 'papa noel',
])

export function tieneProhibidas(c: Pick<FondoStock, 'etiquetas'>): boolean {
  return palabras(c.etiquetas).some((p) => PROHIBIDAS.has(p))
}

function palabras(s: string): string[] {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9ñ]+/).filter((p) => p.length > 2)
}

/**
 * Ordena los candidatos: primero los que no se usaron hace poco, después los que más palabras de la búsqueda
 * tienen en sus etiquetas, y respeta el orden de calidad que traen. Sin repetidos ni fondos con etiquetas
 * prohibidas (personas, marcas, monedas extranjeras).
 */
export function ordenarFondos(
  candidatos: FondoStock[], busquedas: string[], usados: Set<string> = new Set(),
  opciones: { estricto?: boolean; curados?: boolean } = {},
): FondoStock[] {
  const buscadas = new Set(busquedas.flatMap(palabras))
  const vistos = new Set<string>()
  return candidatos
    // curados (banco del estudio): ya se revisaron al entrar; las personas ahí sí van.
    .filter((c) => opciones.curados || !tieneProhibidas(c))
    .map((c, i) => {
      const etiquetas = palabras(c.etiquetas)
      const coincidencias = etiquetas.filter((e) => buscadas.has(e)).length
      return { c, i, usado: usados.has(claveFondo(c)), coincidencias }
    })
    .filter(({ c }) => {
      const k = claveFondo(c)
      if (vistos.has(k)) return false
      vistos.add(k)
      return true
    })
    // estricto (escenas): solo lo que coincide con la búsqueda. Si no, se descarta lo que no coincide en nada
    // siempre que haya al menos dos que sí.
    .filter((x, _, todos) => x.coincidencias > 0 || (!opciones.estricto && todos.filter((y) => y.coincidencias > 0).length < 2))
    .sort((a, b) => (Number(a.usado) - Number(b.usado)) || (b.coincidencias - a.coincidencias) || (a.i - b.i))
    .map(({ c }) => c)
}
