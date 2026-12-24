// Control estético antes de publicar en el feed (07/12/2026, Marco: «encargate de que sí o sí quede estético lo que
// viene», mirando su perfil con un capítulo de portada suelta en dorado, una placa vieja con «20 min» y reels de
// estilos distintos). Puro, sin Deno (testeado en frontend/src/test/estetica-core.test.ts); la llamada a la IA está en
// estetica.ts.
//
// Dos capas:
//  - reglas fijas (no necesitan IA): un reel del feed sin la portada del estudio no sale (Instagram pondría un cuadro
//    cualquiera) y el texto no ofrece «20 min» ni «consulta gratis» (la oferta es «Primera consulta virtual sin cargo»);
//  - la IA mira la portada o la primera placa: colores fuera de los azules del estudio, sin logo, texto cortado o
//    ilegible, un cuadro sin diseño, la oferta vieja o una imagen rota. Lo grave frena la publicación.

export interface PiezaEstetica {
  instagram_formato?: string | null
  cuerpo?: string | null
  imagen_url?: string | null
  video_url?: string | null
  imagenes?: unknown
}

export interface ProblemaEstetico {
  tipo: 'portada' | 'colores' | 'logo' | 'texto' | 'oferta' | 'calidad' | 'diseno'
  detalle: string
  grave: boolean
}

export const OFERTA_VIEJA = /\b20\s*min(utos)?\b|consulta\s+(inicial\s+)?gratis|gratuita\s+de\s+20/i

const EXT_NO_JPEG = /\.(png|webp|heic|gif)(\?|$)/i

/** La imagen que se ve en la grilla: la portada del reel, la imagen de la publicación o la primera placa. */
export function imagenDeGrilla(c: PiezaEstetica): string | null {
  if (c.instagram_formato === 'historia') return null
  const placas = Array.isArray(c.imagenes) ? (c.imagenes as unknown[]).filter((u): u is string => typeof u === 'string') : []
  if (placas.length && !c.video_url) return placas[0]
  return c.imagen_url?.trim() || null
}

/** Reglas que no necesitan IA. Las historias no van a la grilla: solo se mira la oferta. */
export function reglasEsteticas(c: PiezaEstetica): ProblemaEstetico[] {
  const p: ProblemaEstetico[] = []
  const historia = c.instagram_formato === 'historia'
  if (!historia && c.video_url?.trim()) {
    const portada = c.imagen_url?.trim()
    if (!portada) {
      p.push({ tipo: 'portada', grave: true, detalle: 'El reel no tiene la portada del estudio: Instagram pondría un cuadro cualquiera en la grilla.' })
    } else if (EXT_NO_JPEG.test(portada)) {
      p.push({ tipo: 'portada', grave: true, detalle: 'La portada no es JPG: Instagram la ignora y pone un cuadro del video.' })
    }
  }
  if (OFERTA_VIEJA.test(c.cuerpo ?? '')) {
    p.push({ tipo: 'oferta', grave: true, detalle: 'El texto ofrece «20 min» o «consulta gratis»: la oferta es «Primera consulta virtual sin cargo».' })
  }
  return p
}

export const ESTETICA_SYSTEM = `Sos el director de arte del perfil de Instagram de un estudio jurídico (Marco Rossi, abogado).
Te muestran la imagen que va a quedar en la grilla del perfil (la portada de un reel o la primera placa). Decidí si
está a la altura de un perfil prolijo y uniforme.

La identidad del estudio:
- Colores: azul marino (#0A1929, #01101E), azules del logo (#1C4A86, #3F7FCB), celeste (#66ACCC), blanco y, en
  algunas placas, un fondo crema. NADA de dorado, amarillo, mostaza ni naranja en textos, títulos, cifras, cintas o
  gráficos. (La piel, el pelo, la madera, la ropa o los objetos de una foto o de una escena 3D no cuentan.)
- El logo «MR · Marco Rossi» visible (blanco o azul), chico, en una esquina o abajo.
- Un título claro, en Montserrat gruesa, que se lee entero.
- Las dos portadas de los reels, que se alternan en el perfil: una imagen arriba con un panel azul marino abajo, o azul
  marino pleno con el título arriba y el logo abajo a la izquierda. El espacio azul libre entre los dos es a propósito.

Marcá como GRAVE (frena la publicación):
- "colores": un texto, título, cifra o gráfico dorado, amarillo, mostaza o naranja.
- "diseno": un cuadro suelto de video sin título ni diseño del estudio, o una captura con textos de otra aplicación.
- "texto": un título cortado por el borde, letras encimadas o ilegibles.
- "oferta": dice «20 min», «20 minutos» o «consulta gratis».
- "calidad": imagen rota, muy pixelada, una cara deformada o un fondo negro vacío.
- "logo": no hay logo del estudio en ningún lado.
Marcá como leve (no frena) lo que se podría mejorar pero se ve bien.
No inventes problemas: si está bien, devolvé la lista vacía.

Respondé SOLO con JSON: {"problemas":[{"tipo":"colores|diseno|texto|oferta|calidad|logo","detalle":"una línea concreta","grave":true}]}`

const TIPOS = new Set(['colores', 'diseno', 'texto', 'oferta', 'calidad', 'logo'])

/** Lee la respuesta de la IA. null si no se entiende (en ese caso no se frena por la IA). */
export function leerRevisionEstetica(texto: string | null | undefined): ProblemaEstetico[] | null {
  if (!texto) return null
  const m = texto.match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const o = JSON.parse(m[0]) as { problemas?: unknown }
    if (!Array.isArray(o.problemas)) return null
    return o.problemas.flatMap((x) => {
      if (!x || typeof x !== 'object') return []
      const r = x as Record<string, unknown>
      const tipo = String(r.tipo ?? '')
      const detalle = String(r.detalle ?? '').trim().slice(0, 200)
      if (!TIPOS.has(tipo) || !detalle) return []
      return [{ tipo: tipo as ProblemaEstetico['tipo'], detalle, grave: r.grave === true }]
    })
  } catch {
    return null
  }
}

/** Mensaje para el error de publicación (se guarda en instagram_error y le llega a Marco). */
export function textoFreno(problemas: ProblemaEstetico[]): string {
  const graves = problemas.filter((p) => p.grave)
  return `No se publicó para cuidar la grilla del perfil: ${graves.map((p) => p.detalle).join(' ')} `
    + 'Corregilo en Contenidos y volvé a guardarlo para que se publique.'
}
